import { Settlement } from '../models/Settlement.model.js';
import { Payment } from '../models/Payment.model.js';
import { Customer } from '../models/Customer.model.js';
import { Company } from '../models/Company.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { generateFinanceReference, roundMoney } from '../utils/money.js';
import { assertTenantAccess, buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { notifyCompanyRoles } from './notification.service.js';

async function assertSettlementScope(settlement, req) {
  assertTenantAccess(settlement.companyId, req);

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: settlement.companyId,
      userId: req.user._id,
    }).distinct('_id');
    const custId = settlement.customerId?._id || settlement.customerId;
    if (!custId || !ownCustomerIds.map(String).includes(String(custId))) {
      throw new AppError('Settlement not found', 404, [], 'NOT_FOUND');
    }
  }
}

export async function getMerchantBalance(customerId, req) {
  const companyId = req.tenantId;
  const customer = await Customer.findOne({ _id: customerId, companyId });
  if (!customer) {
    throw new AppError('Merchant/Customer not found in this company', 404, [], 'NOT_FOUND');
  }

  if (
    req.user.role === ROLES.BUSINESS_CUSTOMER &&
    String(customer.userId) !== String(req.user._id)
  ) {
    throw new AppError('Merchant/Customer not found', 404, [], 'NOT_FOUND');
  }

  const company = await Company.findById(companyId).select('currency');
  const currency = company?.currency || 'BDT';

  const eligiblePayments = await Payment.find({
    companyId,
    customerId: customer._id,
    'cod.isCod': true,
    'cod.codStatus': 'Reconciled',
    'cod.settledInSettlementId': null,
  })
    .populate('shipmentId', 'trackingNumber pricing')
    .sort({ createdAt: 1 });

  let collectedCodAmount = 0;
  let deliveryCharges = 0;
  for (const p of eligiblePayments) {
    collectedCodAmount = roundMoney(collectedCodAmount + Number(p.amount || 0));
    const pr = p.shipmentId?.pricing;
    if (pr) {
      const fee = Math.max(
        0,
        Number(pr.deliveryFee || 0) + Number(pr.codFee || 0) - Number(pr.discount || 0)
      );
      deliveryCharges = roundMoney(deliveryCharges + fee);
    }
  }

  return {
    customer: {
      _id: customer._id,
      name: customer.name,
      businessName: customer.businessName,
      customerCode: customer.customerCode,
    },
    currency,
    eligiblePaymentCount: eligiblePayments.length,
    eligiblePayments: eligiblePayments.map((p) => p.toJSON()),
    collectedCodAmount,
    deliveryCharges,
    estimatedNetPayable: roundMoney(collectedCodAmount - deliveryCharges),
  };
}

export async function listSettlements(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'netPayableAmount'], 'createdAt');
  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    filter.customerId = { $in: ownCustomerIds };
  }

  if (query.status) filter.status = query.status;
  if (query.customerId) filter.customerId = query.customerId;

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ settlementReference: searchRegex }, { payoutReference: searchRegex }];
  }

  const [settlements, total] = await Promise.all([
    Settlement.find(filter)
      .populate('customerId', 'name businessName customerCode')
      .populate('createdByUserId', 'name role')
      .populate('approvedByUserId', 'name role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Settlement.countDocuments(filter),
  ]);

  return {
    settlements: settlements.map((s) => s.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getSettlementById(settlementId, req) {
  const settlement = await Settlement.findById(settlementId)
    .populate('customerId', 'name businessName customerCode phone email defaultAddress')
    .populate('companyId', 'name email phone address currency')
    .populate({
      path: 'paymentIds',
      select: 'paymentReference amount currency shipmentId cod createdAt',
      populate: { path: 'shipmentId', select: 'trackingNumber pricing' },
    })
    .populate('createdByUserId', 'name role')
    .populate('approvedByUserId', 'name role')
    .populate('paidByUserId', 'name role');

  if (!settlement) {
    throw new AppError('Settlement not found', 404, [], 'NOT_FOUND');
  }
  await assertSettlementScope(settlement, req);
  return { settlement: settlement.toJSON() };
}

export async function createSettlement(payload, req) {
  const companyId = req.tenantId;
  const customer = await Customer.findOne({ _id: payload.customerId, companyId });
  if (!customer) {
    throw new AppError('Merchant/Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
  }

  const uniquePaymentIds = [...new Set(payload.paymentIds.map(String))];
  const payments = await Payment.find({
    _id: { $in: uniquePaymentIds },
    companyId,
    customerId: customer._id,
    'cod.isCod': true,
    'cod.codStatus': 'Reconciled',
    'cod.settledInSettlementId': null,
  }).populate('shipmentId', 'pricing');

  if (payments.length !== uniquePaymentIds.length) {
    throw new AppError(
      'One or more COD payments are ineligible or already settled',
      409,
      [],
      'INELIGIBLE_OR_DUPLICATE_SETTLEMENT'
    );
  }

  const company = await Company.findById(companyId).select('currency');
  const currency = company?.currency || 'BDT';

  let collectedCodAmount = 0;
  let deliveryCharges = 0;
  for (const p of payments) {
    collectedCodAmount = roundMoney(collectedCodAmount + Number(p.amount || 0));
    const pr = p.shipmentId?.pricing;
    if (pr) {
      const fee = Math.max(
        0,
        Number(pr.deliveryFee || 0) + Number(pr.codFee || 0) - Number(pr.discount || 0)
      );
      deliveryCharges = roundMoney(deliveryCharges + fee);
    }
  }

  const otherFees = roundMoney(payload.otherFees || 0);
  const previousAdjustments = roundMoney(payload.previousAdjustments || 0);
  const netPayableAmount = roundMoney(
    collectedCodAmount - deliveryCharges - otherFees - previousAdjustments
  );
  const settlementReference = generateFinanceReference('STL');

  const settlementId = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const [settlement] = await Settlement.create(
      [
        {
          settlementReference,
          companyId,
          customerId: customer._id,
          currency,
          paymentIds: payments.map((p) => p._id),
          collectedCodAmount,
          deliveryCharges,
          otherFees,
          previousAdjustments,
          netPayableAmount,
          status: 'Pending Review',
          notes: payload.notes || '',
          createdByUserId: req.user._id,
        },
      ],
      opts
    );

    const lockResult = await Payment.updateMany(
      {
        _id: { $in: payments.map((p) => p._id) },
        companyId,
        'cod.settledInSettlementId': null,
      },
      { $set: { 'cod.settledInSettlementId': settlement._id } },
      opts
    );

    if ((lockResult.modifiedCount ?? lockResult.nModified) !== payments.length) {
      throw new AppError(
        'Concurrent settlement conflict detected on one or more COD payments',
        409,
        [],
        'SETTLEMENT_CONFLICT'
      );
    }

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'settlement.create',
        resourceType: 'Settlement',
        resourceId: settlement._id,
        req,
        metadata: {
          settlementReference,
          collectedCodAmount,
          deliveryCharges,
          netPayableAmount,
        },
      },
      session
    );

    return settlement._id;
  });

  await notifyCompanyRoles({
    companyId,
    roles: [ROLES.COMPANY_ADMIN],
    excludeUserId: req.user._id,
    type: 'settlement_created',
    title: `Settlement created: ${settlementReference}`,
    message: `Settlement ${settlementReference} for ${customer.name} (${netPayableAmount} ${currency}) is pending review.`,
    severity: 'info',
    resourceType: 'Settlement',
    resourceId: settlementId,
    dedupKey: `settlement_created:${settlementId}`,
  });

  return getSettlementById(settlementId, req);
}

export async function addSettlementAdjustment(settlementId, payload, req) {
  const settlement = await Settlement.findById(settlementId);
  if (!settlement) {
    throw new AppError('Settlement not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(settlement.companyId, req);

  if (settlement.isFinalized || ['Approved', 'Paid', 'Cancelled'].includes(settlement.status)) {
    throw new AppError(
      `Cannot adjust settlement in '${settlement.status}' state`,
      409,
      [],
      'SETTLEMENT_FINALIZED'
    );
  }

  const adjAmount = roundMoney(payload.amount);
  settlement.adjustments.push({
    description: payload.description,
    amount: adjAmount,
    recordedByUserId: req.user._id,
  });
  settlement.previousAdjustments = roundMoney(settlement.previousAdjustments + adjAmount);
  settlement.netPayableAmount = roundMoney(
    settlement.collectedCodAmount -
      settlement.deliveryCharges -
      settlement.otherFees -
      settlement.previousAdjustments
  );
  await settlement.save();

  return getSettlementById(settlement._id, req);
}

export async function approveSettlement(settlementId, req) {
  const settlement = await Settlement.findById(settlementId);
  if (!settlement) {
    throw new AppError('Settlement not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(settlement.companyId, req);

  if (!['Draft', 'Pending Review'].includes(settlement.status)) {
    throw new AppError(
      `Cannot approve settlement from '${settlement.status}' state`,
      409,
      [],
      'INVALID_SETTLEMENT_TRANSITION'
    );
  }

  settlement.status = 'Approved';
  settlement.reviewedByUserId = req.user._id;
  settlement.reviewedAt = new Date();
  settlement.approvedByUserId = req.user._id;
  settlement.approvedAt = new Date();
  await settlement.save();

  await notifyCompanyRoles({
    companyId: settlement.companyId,
    roles: [ROLES.COMPANY_ADMIN],
    excludeUserId: req.user._id,
    type: 'settlement_approved',
    title: `Settlement approved: ${settlement.settlementReference}`,
    message: `Settlement ${settlement.settlementReference} (${settlement.netPayableAmount} ${settlement.currency}) approved for payout.`,
    severity: 'success',
    resourceType: 'Settlement',
    resourceId: settlement._id,
    dedupKey: `settlement_approved:${settlement._id}`,
  });

  return getSettlementById(settlement._id, req);
}

export async function markSettlementPaid(settlementId, payload, req) {
  const settlement = await Settlement.findById(settlementId);
  if (!settlement) {
    throw new AppError('Settlement not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(settlement.companyId, req);

  if (settlement.status !== 'Approved') {
    throw new AppError(
      'Settlement must be Approved before marking as Paid',
      409,
      [],
      'INVALID_SETTLEMENT_TRANSITION'
    );
  }

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    settlement.status = 'Paid';
    settlement.isFinalized = true;
    settlement.paidByUserId = req.user._id;
    settlement.paidAt = new Date();
    settlement.payoutReference =
      payload.payoutReference || generateFinanceReference('OUT');
    if (payload.notes) settlement.notes = payload.notes;
    await settlement.save(opts);

    const payments = await Payment.find(
      { _id: { $in: settlement.paymentIds }, companyId: settlement.companyId },
      'shipmentId',
      opts
    );
    const shipmentIds = payments.map((p) => p.shipmentId).filter(Boolean);
    if (shipmentIds.length > 0) {
      await Shipment.updateMany(
        { _id: { $in: shipmentIds }, companyId: settlement.companyId },
        { $set: { paymentStatus: 'settled' } },
        opts
      );
    }

    await recordActivity(
      {
        companyId: settlement.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'settlement.pay',
        resourceType: 'Settlement',
        resourceId: settlement._id,
        req,
        metadata: {
          settlementReference: settlement.settlementReference,
          payoutReference: settlement.payoutReference,
          netPayableAmount: settlement.netPayableAmount,
        },
      },
      session
    );
  });

  await notifyCompanyRoles({
    companyId: settlement.companyId,
    roles: [ROLES.COMPANY_ADMIN],
    excludeUserId: req.user._id,
    type: 'settlement_paid',
    title: `Settlement paid: ${settlement.settlementReference}`,
    message: `Payout of ${settlement.netPayableAmount} ${settlement.currency} completed.`,
    severity: 'success',
    resourceType: 'Settlement',
    resourceId: settlement._id,
    dedupKey: `settlement_paid:${settlement._id}`,
  });

  return getSettlementById(settlement._id, req);
}
