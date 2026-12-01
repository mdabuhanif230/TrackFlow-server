import { Payment } from '../models/Payment.model.js';
import { RefundDispute } from '../models/RefundDispute.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { Customer } from '../models/Customer.model.js';
import { Company } from '../models/Company.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { generateFinanceReference, roundMoney } from '../utils/money.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { notifyCompanyRoles } from './notification.service.js';
import {
  initiateProviderPayment,
  sanitizeProviderPayload,
  verifyWebhookCallback,
} from './providers/paymentProvider.js';

async function resolveAgentForUser(companyId, userId) {
  return DeliveryAgent.findOne({ companyId, userId });
}

async function assertPaymentScope(payment, req) {
  assertTenantAccess(payment.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER && payment.branchId) {
    assertBranchAccess(payment.branchId._id || payment.branchId, req);
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(payment.companyId, req.user._id);
    const colAgentId = payment.cod?.collectedByAgentId?._id || payment.cod?.collectedByAgentId;
    if (!agent || !colAgentId || String(colAgentId) !== String(agent._id)) {
      throw new AppError('Access denied for this payment', 403, [], 'AGENT_SCOPE_DENIED');
    }
  } else if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: payment.companyId,
      userId: req.user._id,
    }).distinct('_id');
    const custId = payment.customerId?._id || payment.customerId;
    if (!custId || !ownCustomerIds.map(String).includes(String(custId))) {
      throw new AppError('Payment not found', 404, [], 'NOT_FOUND');
    }
  }
}

export async function listPayments(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'amount'], 'createdAt');
  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(req.tenantId, req.user._id);
    filter['cod.collectedByAgentId'] = agent?._id || null;
  } else if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    filter.customerId = { $in: ownCustomerIds };
  }

  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
  if (query.codStatus) filter['cod.codStatus'] = query.codStatus;
  if (query.isCod === 'true') filter['cod.isCod'] = true;
  if (query.isCod === 'false') filter['cod.isCod'] = false;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.shipmentId) filter.shipmentId = query.shipmentId;

  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) filter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.createdAt.$lte = new Date(query.dateTo);
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { paymentReference: searchRegex },
      { transactionReference: searchRegex },
      { 'cod.collectionReference': searchRegex },
      { notes: searchRegex },
    ];
  }

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate('shipmentId', 'trackingNumber status pricing.codAmount paymentStatus')
      .populate('customerId', 'name businessName customerCode')
      .populate('branchId', 'name code')
      .populate({
        path: 'cod.collectedByAgentId',
        select: 'employeeCode userId',
        populate: { path: 'userId', select: 'name' },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);

  return {
    payments: payments.map((p) => p.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getPaymentById(paymentId, req) {
  const payment = await Payment.findById(paymentId)
    .populate('shipmentId', 'trackingNumber status pricing paymentMode paymentStatus')
    .populate('customerId', 'name businessName customerCode phone email')
    .populate('branchId', 'name code')
    .populate({
      path: 'cod.collectedByAgentId',
      select: 'employeeCode userId',
      populate: { path: 'userId', select: 'name' },
    })
    .populate('createdByUserId', 'name role')
    .populate('history.actorUserId', 'name role');

  if (!payment) {
    throw new AppError('Payment not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  const refundsDisputes = await RefundDispute.find({
    companyId: payment.companyId,
    paymentId: payment._id,
  })
    .populate('requestedByUserId', 'name role')
    .populate('reviewedByUserId', 'name role')
    .sort({ createdAt: -1 });

  return {
    payment: payment.toJSON(),
    refundsDisputes: refundsDisputes.map((r) => r.toJSON()),
  };
}

export async function createPayment(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  if (payload.idempotencyKey) {
    const existing = await Payment.findOne({
      companyId,
      idempotencyKey: payload.idempotencyKey,
    });
    if (existing) {
      return getPaymentById(existing._id, req);
    }
  }

  const company = await Company.findById(companyId).select('currency');
  const currency = company?.currency || 'BDT';

  let branchId = payload.branchId || null;
  let customerId = payload.customerId || null;
  if (payload.shipmentId) {
    const shipment = await Shipment.findOne({ _id: payload.shipmentId, companyId });
    if (!shipment) {
      throw new AppError('Shipment not found in this company', 404, [], 'INVALID_SHIPMENT');
    }
    branchId = branchId || shipment.originBranchId;
    customerId = customerId || shipment.customerId;
  }

  if (customerId) {
    const customer = await Customer.findOne({ _id: customerId, companyId });
    if (!customer) {
      throw new AppError('Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
    }
  }

  const paymentReference = generateFinanceReference('PAY');
  const amount = roundMoney(payload.amount);
  const isCod = payload.paymentMethod === 'Cash on Delivery';

  let providerInit = null;
  if (payload.paymentMethod === 'Online Payment') {
    providerInit = initiateProviderPayment({
      provider: payload.provider || 'sandbox',
      paymentReference,
      amount,
      currency,
    });
  }

  const payment = await Payment.create({
    paymentReference,
    companyId,
    shipmentId: payload.shipmentId || null,
    customerId,
    branchId,
    amount,
    currency,
    paymentMethod: payload.paymentMethod,
    paymentStatus: 'Pending',
    transactionReference: payload.transactionReference || providerInit?.gatewayReference || '',
    idempotencyKey: payload.idempotencyKey || undefined,
    provider: payload.provider || 'internal',
    providerResponse: providerInit,
    cod: {
      isCod,
      codStatus: 'Pending Collection',
    },
    notes: payload.notes || '',
    createdByUserId: req.user._id,
    history: [
      {
        action: 'payment.created',
        previousStatus: '',
        newStatus: 'Pending',
        actorUserId: req.user._id,
        notes: payload.notes || 'Payment record created',
      },
    ],
  });

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'payment.create',
    resourceType: 'Payment',
    resourceId: payment._id,
    req,
    metadata: { paymentReference, amount, currency, paymentMethod: payload.paymentMethod },
  });

  return getPaymentById(payment._id, req);
}

export async function updatePaymentStatus(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError('Payment not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  if (payment.isFinalized || ['Completed', 'Refunded', 'Cancelled'].includes(payment.paymentStatus)) {
    throw new AppError(
      `Payment is already finalized in '${payment.paymentStatus}' state and cannot be edited`,
      409,
      [],
      'PAYMENT_FINALIZED'
    );
  }

  const prevStatus = payment.paymentStatus;
  const nextStatus = payload.paymentStatus;

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    payment.paymentStatus = nextStatus;
    if (payload.transactionReference) {
      payment.transactionReference = payload.transactionReference;
    }
    if (nextStatus === 'Completed') {
      payment.paidAt = new Date();
      payment.isFinalized = true;
    } else if (nextStatus === 'Cancelled') {
      payment.isFinalized = true;
    }

    payment.history.unshift({
      action: 'payment.status_updated',
      previousStatus: prevStatus,
      newStatus: nextStatus,
      actorUserId: req.user._id,
      notes: payload.notes || '',
    });

    await payment.save(opts);

    await recordActivity(
      {
        companyId: payment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'payment.status_update',
        resourceType: 'Payment',
        resourceId: payment._id,
        req,
        metadata: { paymentReference: payment.paymentReference, prevStatus, nextStatus },
      },
      session
    );
  });

  if (nextStatus === 'Completed' || nextStatus === 'Failed') {
    await notifyCompanyRoles({
      companyId: payment.companyId,
      roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
      branchId: payment.branchId,
      excludeUserId: req.user._id,
      type: nextStatus === 'Completed' ? 'payment_completed' : 'payment_failed',
      title: `Payment ${nextStatus}: ${payment.paymentReference}`,
      message: `Payment ${payment.paymentReference} (${payment.amount} ${payment.currency}) marked ${nextStatus}.`,
      severity: nextStatus === 'Completed' ? 'success' : 'warning',
      resourceType: 'Payment',
      resourceId: payment._id,
      dedupKey: `payment_status:${payment._id}:${nextStatus}`,
    });
  }

  return getPaymentById(payment._id, req);
}

export async function handleProviderWebhook(provider, payload, signature) {
  const verification = verifyWebhookCallback({
    provider,
    rawPayload: payload,
    signature,
  });

  const payment = await Payment.findOne({
    paymentReference: payload.paymentReference.toUpperCase(),
  });
  if (!payment) {
    throw new AppError('Payment reference not found', 404, [], 'PAYMENT_NOT_FOUND');
  }

  // Idempotent: if already finalized with same status, return cleanly without double-applying
  if (payment.isFinalized) {
    return {
      idempotentReplay: true,
      payment: payment.toJSON(),
      verification,
    };
  }

  if (roundMoney(payload.amount) !== roundMoney(payment.amount)) {
    throw new AppError(
      'Callback amount does not match payment record',
      409,
      [],
      'AMOUNT_MISMATCH'
    );
  }

  const prevStatus = payment.paymentStatus;
  payment.paymentStatus = payload.status;
  payment.transactionReference = payload.transactionReference;
  payment.provider = provider;
  payment.providerResponse = {
    verification,
    data: sanitizeProviderPayload(payload.raw || {}),
  };
  if (payload.status === 'Completed') {
    payment.paidAt = new Date();
    payment.isFinalized = true;
  }
  payment.history.unshift({
    action: `webhook.${provider}`,
    previousStatus: prevStatus,
    newStatus: payload.status,
    actorUserId: payment.createdByUserId,
    notes: `Verified callback (${verification.mode})`,
  });

  await payment.save();
  return {
    idempotentReplay: false,
    payment: payment.toJSON(),
    verification,
  };
}

// === COD WORKFLOW ===

export async function getCodOverview(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'amount'], 'createdAt');
  const filter = { ...buildTenantFilter(req), 'cod.isCod': true };

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(req.tenantId, req.user._id);
    filter['cod.collectedByAgentId'] = agent?._id || null;
  } else if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    filter.customerId = { $in: ownCustomerIds };
  }

  if (query.codStatus) filter['cod.codStatus'] = query.codStatus;

  const [records, total, allCod] = await Promise.all([
    Payment.find(filter)
      .populate('shipmentId', 'trackingNumber status pricing.codAmount recipient.name')
      .populate('customerId', 'name businessName customerCode')
      .populate({
        path: 'cod.collectedByAgentId',
        select: 'employeeCode userId',
        populate: { path: 'userId', select: 'name' },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
    Payment.find(filter).select('amount cod.codStatus cod.settledInSettlementId'),
  ]);

  const summary = {
    pendingCollection: 0,
    collected: 0,
    submitted: 0,
    reconciled: 0,
    disputed: 0,
    unsettledReconciled: 0,
  };
  for (const row of allCod) {
    const amt = Number(row.amount || 0);
    const st = row.cod?.codStatus;
    if (st === 'Pending Collection') summary.pendingCollection = roundMoney(summary.pendingCollection + amt);
    if (st === 'Collected') summary.collected = roundMoney(summary.collected + amt);
    if (st === 'Submitted') summary.submitted = roundMoney(summary.submitted + amt);
    if (st === 'Reconciled') {
      summary.reconciled = roundMoney(summary.reconciled + amt);
      if (!row.cod?.settledInSettlementId) {
        summary.unsettledReconciled = roundMoney(summary.unsettledReconciled + amt);
      }
    }
    if (st === 'Disputed') summary.disputed = roundMoney(summary.disputed + amt);
  }

  return {
    records: records.map((r) => r.toJSON()),
    summary,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function collectCod(payload, req) {
  const companyId = req.tenantId;
  const shipment = await Shipment.findOne({ _id: payload.shipmentId, companyId });
  if (!shipment) {
    throw new AppError('Shipment not found in this company', 404, [], 'NOT_FOUND');
  }

  if (shipment.paymentMode !== 'cod' || Number(shipment.pricing?.codAmount || 0) <= 0) {
    throw new AppError(
      'Shipment is not a Cash on Delivery shipment with a positive COD amount',
      400,
      [],
      'NOT_COD_SHIPMENT'
    );
  }

  let agentId = shipment.assignedAgentId;
  if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(companyId, req.user._id);
    if (!agent || String(shipment.assignedAgentId) !== String(agent._id)) {
      throw new AppError('Only the assigned delivery agent can collect COD for this shipment', 403, [], 'AGENT_SCOPE_DENIED');
    }
    agentId = agent._id;
  } else if (!agentId) {
    throw new AppError('Shipment must have an assigned delivery agent before COD collection', 409, [], 'AGENT_REQUIRED');
  }

  const existingCod = await Payment.findOne({
    companyId,
    shipmentId: shipment._id,
    'cod.isCod': true,
    'cod.codStatus': { $in: ['Collected', 'Submitted', 'Reconciled'] },
  });
  if (existingCod) {
    throw new AppError(
      'COD has already been collected for this shipment',
      409,
      [],
      'DUPLICATE_COD_COLLECTION'
    );
  }

  const codAmount = roundMoney(shipment.pricing.codAmount);
  const currency = shipment.pricing?.currency || 'BDT';
  const collectionRef = payload.collectionReference || generateFinanceReference('COD');

  const paymentId = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const [payment] = await Payment.create(
      [
        {
          paymentReference: generateFinanceReference('PAY'),
          companyId,
          shipmentId: shipment._id,
          customerId: shipment.customerId,
          branchId: shipment.originBranchId || shipment.destinationBranchId || null,
          amount: codAmount,
          currency,
          paymentMethod: 'Cash on Delivery',
          paymentStatus: 'Processing',
          transactionReference: collectionRef,
          provider: 'internal',
          cod: {
            isCod: true,
            codStatus: 'Collected',
            collectedByAgentId: agentId,
            collectedAt: new Date(),
            collectionReference: collectionRef,
          },
          notes: payload.notes || `COD collected for ${shipment.trackingNumber}`,
          createdByUserId: req.user._id,
          history: [
            {
              action: 'cod.collected',
              previousStatus: 'Pending Collection',
              newStatus: 'Collected',
              actorUserId: req.user._id,
              notes: payload.notes || `Collected ${codAmount} ${currency}`,
            },
          ],
        },
      ],
      opts
    );

    shipment.paymentStatus = 'collected';
    await shipment.save(opts);

    await DeliveryAgent.updateOne(
      { _id: agentId },
      { $inc: { 'metrics.codCashInHand': codAmount } },
      opts
    );

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'cod.collect',
        resourceType: 'Payment',
        resourceId: payment._id,
        req,
        metadata: { trackingNumber: shipment.trackingNumber, codAmount, collectionRef },
      },
      session
    );

    return payment._id;
  });

  await notifyCompanyRoles({
    companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: shipment.originBranchId,
    excludeUserId: req.user._id,
    type: 'cod_collected',
    title: `COD collected: ${shipment.trackingNumber}`,
    message: `${codAmount} ${currency} collected for shipment ${shipment.trackingNumber}.`,
    severity: 'info',
    resourceType: 'Payment',
    resourceId: paymentId,
    dedupKey: `cod_collected:${paymentId}`,
  });

  return getPaymentById(paymentId, req);
}

export async function submitCod(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment || !payment.cod?.isCod) {
    throw new AppError('COD payment record not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  if (payment.cod.codStatus !== 'Collected') {
    throw new AppError(
      `Cannot submit COD from '${payment.cod.codStatus}' state`,
      409,
      [],
      'INVALID_COD_TRANSITION'
    );
  }

  payment.cod.codStatus = 'Submitted';
  payment.cod.submittedAt = new Date();
  payment.history.unshift({
    action: 'cod.submitted',
    previousStatus: 'Collected',
    newStatus: 'Submitted',
    actorUserId: req.user._id,
    notes: payload.notes || 'Cash submitted to branch/office',
  });
  await payment.save();

  await notifyCompanyRoles({
    companyId: payment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: payment.branchId,
    excludeUserId: req.user._id,
    type: 'cod_submitted',
    title: `COD submitted: ${payment.paymentReference}`,
    message: `${payment.amount} ${payment.currency} submitted for reconciliation.`,
    severity: 'info',
    resourceType: 'Payment',
    resourceId: payment._id,
    dedupKey: `cod_submitted:${payment._id}`,
  });

  return getPaymentById(payment._id, req);
}

export async function reconcileCod(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment || !payment.cod?.isCod) {
    throw new AppError('COD payment record not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  if (!['Collected', 'Submitted'].includes(payment.cod.codStatus)) {
    throw new AppError(
      `Cannot reconcile COD from '${payment.cod.codStatus}' state`,
      409,
      [],
      'INVALID_COD_TRANSITION'
    );
  }

  const prevCodStatus = payment.cod.codStatus;
  const now = new Date();

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    payment.cod.codStatus = 'Reconciled';
    payment.cod.receivedByUserId = payment.cod.receivedByUserId || req.user._id;
    payment.cod.reconciledByUserId = req.user._id;
    payment.cod.reconciledAt = now;
    payment.paymentStatus = 'Completed';
    payment.paidAt = now;
    payment.isFinalized = true;
    payment.history.unshift({
      action: 'cod.reconciled',
      previousStatus: prevCodStatus,
      newStatus: 'Reconciled',
      actorUserId: req.user._id,
      notes: payload.notes || 'COD cash reconciled',
    });

    await payment.save(opts);

    if (payment.shipmentId) {
      await Shipment.updateOne(
        { _id: payment.shipmentId },
        { $set: { paymentStatus: 'reconciled' } },
        opts
      );
    }

    if (payment.cod.collectedByAgentId) {
      await DeliveryAgent.updateOne(
        {
          _id: payment.cod.collectedByAgentId,
          'metrics.codCashInHand': { $gte: payment.amount },
        },
        { $inc: { 'metrics.codCashInHand': -payment.amount } },
        opts
      );
    }

    await recordActivity(
      {
        companyId: payment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'cod.reconcile',
        resourceType: 'Payment',
        resourceId: payment._id,
        req,
        metadata: { paymentReference: payment.paymentReference, amount: payment.amount },
      },
      session
    );
  });

  await notifyCompanyRoles({
    companyId: payment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: payment.branchId,
    excludeUserId: req.user._id,
    type: 'cod_reconciled',
    title: `COD reconciled: ${payment.paymentReference}`,
    message: `${payment.amount} ${payment.currency} reconciled and ready for merchant settlement.`,
    severity: 'success',
    resourceType: 'Payment',
    resourceId: payment._id,
    dedupKey: `cod_reconciled:${payment._id}`,
  });

  return getPaymentById(payment._id, req);
}

export async function disputeCod(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment || !payment.cod?.isCod) {
    throw new AppError('COD payment record not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  if (payment.cod.codStatus === 'Reconciled') {
    throw new AppError('Cannot dispute an already reconciled COD record', 409, [], 'COD_RECONCILED');
  }

  const prevStatus = payment.cod.codStatus;
  payment.cod.codStatus = 'Disputed';
  payment.cod.disputeReason = payload.reason;
  payment.history.unshift({
    action: 'cod.disputed',
    previousStatus: prevStatus,
    newStatus: 'Disputed',
    actorUserId: req.user._id,
    notes: payload.reason,
  });
  await payment.save();

  return getPaymentById(payment._id, req);
}

// === REFUNDS & DISPUTES ===

export async function listRefundsDisputes(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt'], 'createdAt');
  const filter = buildTenantFilter(req);
  if (query.recordType) filter.recordType = query.recordType;
  if (query.status) filter.status = query.status;

  const [records, total] = await Promise.all([
    RefundDispute.find(filter)
      .populate('paymentId', 'paymentReference amount currency paymentMethod paymentStatus')
      .populate('customerId', 'name businessName customerCode')
      .populate('requestedByUserId', 'name role')
      .populate('reviewedByUserId', 'name role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    RefundDispute.countDocuments(filter),
  ]);

  return {
    records: records.map((r) => r.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function requestRefund(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError('Payment not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  if (!['Completed', 'Refunded'].includes(payment.paymentStatus)) {
    throw new AppError(
      'Refunds can only be requested for Completed payments',
      409,
      [],
      'PAYMENT_NOT_REFUNDABLE'
    );
  }

  const refundableBalance = roundMoney(payment.amount - Number(payment.refundedAmount || 0));
  const requestedAmount = roundMoney(payload.amount);
  if (requestedAmount > refundableBalance) {
    throw new AppError(
      `Refund amount (${requestedAmount}) exceeds refundable balance (${refundableBalance})`,
      409,
      [],
      'REFUND_LIMIT_EXCEEDED'
    );
  }

  const pendingRefund = await RefundDispute.exists({
    companyId: payment.companyId,
    paymentId: payment._id,
    recordType: 'refund',
    status: { $in: ['Pending', 'Under Review'] },
  });
  if (pendingRefund) {
    throw new AppError(
      'A pending refund request already exists for this payment',
      409,
      [],
      'DUPLICATE_REFUND_REQUEST'
    );
  }

  const record = await RefundDispute.create({
    reference: generateFinanceReference('RFD'),
    companyId: payment.companyId,
    paymentId: payment._id,
    shipmentId: payment.shipmentId,
    customerId: payment.customerId,
    recordType: 'refund',
    amount: requestedAmount,
    currency: payment.currency,
    reason: payload.reason,
    notes: payload.notes || '',
    status: 'Pending',
    providerRefundStatus:
      payment.provider === 'internal' || payment.provider === 'sandbox'
        ? 'sandbox_only'
        : 'pending_external',
    requestedByUserId: req.user._id,
  });

  return { refundDispute: record.toJSON() };
}

export async function createPaymentDispute(paymentId, payload, req) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError('Payment not found', 404, [], 'NOT_FOUND');
  }
  await assertPaymentScope(payment, req);

  const record = await RefundDispute.create({
    reference: generateFinanceReference('DSP'),
    companyId: payment.companyId,
    paymentId: payment._id,
    shipmentId: payment.shipmentId,
    customerId: payment.customerId,
    recordType: 'dispute',
    amount: payment.amount,
    currency: payment.currency,
    reason: payload.reason,
    notes: payload.notes || '',
    status: 'Pending',
    providerRefundStatus: 'not_applicable',
    requestedByUserId: req.user._id,
  });

  return { refundDispute: record.toJSON() };
}

export async function reviewRefundDispute(refundId, payload, req) {
  const record = await RefundDispute.findById(refundId);
  if (!record) {
    throw new AppError('Refund or dispute record not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(record.companyId, req);

  if (['Approved', 'Rejected', 'Resolved'].includes(record.status)) {
    throw new AppError(
      `Record is already finalized in '${record.status}' state`,
      409,
      [],
      'ALREADY_FINALIZED'
    );
  }

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    record.status = payload.status;
    record.reviewedByUserId = req.user._id;
    record.reviewedAt = new Date();
    record.resolutionNotes = payload.resolutionNotes || '';

    if (record.recordType === 'refund' && payload.status === 'Approved') {
      const payment = await Payment.findById(record.paymentId, null, opts);
      if (!payment) {
        throw new AppError('Associated payment not found', 404, [], 'NOT_FOUND');
      }
      const refundableBalance = roundMoney(payment.amount - Number(payment.refundedAmount || 0));
      if (record.amount > refundableBalance) {
        throw new AppError(
          'Refund exceeds remaining refundable balance',
          409,
          [],
          'REFUND_LIMIT_EXCEEDED'
        );
      }

      payment.refundedAmount = roundMoney(Number(payment.refundedAmount || 0) + record.amount);
      if (payment.refundedAmount >= payment.amount) {
        payment.paymentStatus = 'Refunded';
      }
      payment.history.unshift({
        action: 'payment.refunded',
        previousStatus: payment.paymentStatus,
        newStatus: payment.paymentStatus,
        actorUserId: req.user._id,
        notes: `Approved refund ${record.reference} (${record.amount} ${record.currency})`,
      });
      await payment.save(opts);

      if (payload.externalRefundConfirmed) {
        record.providerRefundStatus = 'confirmed';
      }
    }

    await record.save(opts);

    await recordActivity(
      {
        companyId: record.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: `finance.${record.recordType}_${payload.status.toLowerCase()}`,
        resourceType: 'RefundDispute',
        resourceId: record._id,
        req,
        metadata: { reference: record.reference, status: payload.status },
      },
      session
    );
  });

  await notifyCompanyRoles({
    companyId: record.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    excludeUserId: req.user._id,
    type: 'refund_updated',
    title: `${record.recordType === 'refund' ? 'Refund' : 'Dispute'} ${payload.status}: ${record.reference}`,
    message: `${record.reference} (${record.amount} ${record.currency}) marked ${payload.status}.`,
    severity: payload.status === 'Rejected' ? 'warning' : 'info',
    resourceType: 'Refund',
    resourceId: record._id,
    dedupKey: `refund_review:${record._id}:${payload.status}`,
  });

  return { refundDispute: record.toJSON() };
}
