import { Invoice } from '../models/Invoice.model.js';
import { Customer } from '../models/Customer.model.js';
import { Company } from '../models/Company.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { generateFinanceReference, roundMoney } from '../utils/money.js';
import { assertTenantAccess, buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';
import { notifyCompanyRoles } from './notification.service.js';

async function assertInvoiceScope(invoice, req) {
  assertTenantAccess(invoice.companyId, req);

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: invoice.companyId,
      userId: req.user._id,
    }).distinct('_id');
    const custId = invoice.customerId?._id || invoice.customerId;
    if (!custId || !ownCustomerIds.map(String).includes(String(custId))) {
      throw new AppError('Invoice not found', 404, [], 'NOT_FOUND');
    }
  }
}

export async function listInvoices(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'dueDate', 'totalAmount'], 'createdAt');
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
    filter.$or = [{ invoiceNumber: searchRegex }, { notes: searchRegex }];
  }

  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .populate('customerId', 'name businessName customerCode phone email')
      .populate('createdByUserId', 'name role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Invoice.countDocuments(filter),
  ]);

  return {
    invoices: invoices.map((inv) => inv.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getInvoiceById(invoiceId, req) {
  const invoice = await Invoice.findById(invoiceId)
    .populate('customerId', 'name businessName customerCode phone email defaultAddress')
    .populate('companyId', 'name email phone address currency')
    .populate('shipmentIds', 'trackingNumber status pricing')
    .populate('createdByUserId', 'name role');

  if (!invoice) {
    throw new AppError('Invoice not found', 404, [], 'NOT_FOUND');
  }
  await assertInvoiceScope(invoice, req);
  return { invoice: invoice.toJSON() };
}

export async function createInvoice(payload, req) {
  const companyId = req.tenantId;
  const customer = await Customer.findOne({ _id: payload.customerId, companyId });
  if (!customer) {
    throw new AppError('Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
  }

  if (payload.shipmentIds && payload.shipmentIds.length > 0) {
    const count = await Shipment.countDocuments({
      _id: { $in: payload.shipmentIds },
      companyId,
    });
    if (count !== payload.shipmentIds.length) {
      throw new AppError('One or more shipments were not found in this company', 404, [], 'INVALID_SHIPMENT');
    }
  }

  const company = await Company.findById(companyId).select('currency');
  const currency = company?.currency || 'BDT';

  const lineItems = payload.lineItems.map((item) => {
    const qty = Number(item.quantity);
    const unitPrice = roundMoney(item.unitPrice);
    return {
      description: item.description,
      quantity: qty,
      unitPrice,
      lineTotal: roundMoney(qty * unitPrice),
    };
  });

  const subtotal = roundMoney(lineItems.reduce((sum, li) => sum + li.lineTotal, 0));
  const discount = roundMoney(Math.min(subtotal, Number(payload.discount || 0)));
  const taxableBase = roundMoney(Math.max(0, subtotal - discount));
  const taxRatePercent = Number(payload.taxRatePercent || 0);
  const taxAmount = roundMoney((taxableBase * taxRatePercent) / 100);
  const totalAmount = roundMoney(taxableBase + taxAmount);

  const invoiceNumber = generateFinanceReference('INV');

  const invoice = await Invoice.create({
    invoiceNumber,
    companyId,
    customerId: customer._id,
    shipmentIds: payload.shipmentIds || [],
    lineItems,
    subtotal,
    discount,
    taxRatePercent,
    taxAmount,
    totalAmount,
    paidAmount: 0,
    outstandingBalance: totalAmount,
    currency,
    issueDate: new Date(),
    dueDate: new Date(payload.dueDate),
    status: 'Issued',
    isFinalized: true,
    notes: payload.notes || '',
    createdByUserId: req.user._id,
  });

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'invoice.create',
    resourceType: 'Invoice',
    resourceId: invoice._id,
    req,
    metadata: { invoiceNumber, totalAmount, currency },
  });

  await notifyCompanyRoles({
    companyId,
    roles: [ROLES.COMPANY_ADMIN],
    excludeUserId: req.user._id,
    type: 'invoice_generated',
    title: `Invoice generated: ${invoiceNumber}`,
    message: `Invoice ${invoiceNumber} for ${customer.name} (${totalAmount} ${currency}) issued.`,
    severity: 'info',
    resourceType: 'Invoice',
    resourceId: invoice._id,
    dedupKey: `invoice_generated:${invoice._id}`,
  });

  return getInvoiceById(invoice._id, req);
}

export async function recordInvoicePayment(invoiceId, payload, req) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) {
    throw new AppError('Invoice not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(invoice.companyId, req);

  if (['Paid', 'Cancelled'].includes(invoice.status)) {
    throw new AppError(
      `Cannot record payment on a '${invoice.status}' invoice`,
      409,
      [],
      'INVOICE_CLOSED'
    );
  }

  const payAmount = roundMoney(payload.amount);
  if (payAmount > roundMoney(invoice.outstandingBalance)) {
    throw new AppError(
      `Payment (${payAmount}) exceeds outstanding balance (${invoice.outstandingBalance})`,
      409,
      [],
      'OVERPAYMENT_NOT_ALLOWED'
    );
  }

  invoice.paidAmount = roundMoney(invoice.paidAmount + payAmount);
  invoice.outstandingBalance = roundMoney(Math.max(0, invoice.totalAmount - invoice.paidAmount));
  invoice.status = invoice.outstandingBalance <= 0 ? 'Paid' : 'Partially Paid';
  await invoice.save();

  await recordActivity({
    companyId: invoice.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'invoice.payment',
    resourceType: 'Invoice',
    resourceId: invoice._id,
    req,
    metadata: {
      invoiceNumber: invoice.invoiceNumber,
      payAmount,
      outstandingBalance: invoice.outstandingBalance,
      status: invoice.status,
    },
  });

  return getInvoiceById(invoice._id, req);
}

export async function cancelInvoice(invoiceId, req) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) {
    throw new AppError('Invoice not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(invoice.companyId, req);

  if (['Paid', 'Partially Paid', 'Cancelled'].includes(invoice.status)) {
    throw new AppError(
      `Cannot cancel an invoice in '${invoice.status}' status`,
      409,
      [],
      'INVOICE_CANNOT_CANCEL'
    );
  }

  invoice.status = 'Cancelled';
  invoice.outstandingBalance = 0;
  await invoice.save();

  return getInvoiceById(invoice._id, req);
}
