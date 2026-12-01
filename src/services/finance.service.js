import mongoose from 'mongoose';
import { Payment } from '../models/Payment.model.js';
import { Settlement } from '../models/Settlement.model.js';
import { Invoice } from '../models/Invoice.model.js';
import { RefundDispute } from '../models/RefundDispute.model.js';
import { Customer } from '../models/Customer.model.js';
import { Company } from '../models/Company.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { roundMoney } from '../utils/money.js';
import { buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

async function buildScopedFilter(req, baseFilter = {}) {
  const filter = { ...buildTenantFilter(req), ...baseFilter };
  if (filter.companyId && typeof filter.companyId === 'string') {
    filter.companyId = new mongoose.Types.ObjectId(filter.companyId);
  }

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    filter.customerId = { $in: ownCustomerIds };
  }
  return filter;
}

export async function getFinancialDashboard(req) {
  const company = req.tenantId
    ? await Company.findById(req.tenantId).select('currency timezone')
    : null;
  const currency = company?.currency || 'BDT';
  const timezone = company?.timezone || 'Asia/Dhaka';

  const baseFilter = await buildScopedFilter(req);

  const [
    payments,
    pendingCodShipments,
    settlements,
    invoices,
    refunds,
    dailyAgg,
    monthlyAgg,
    methodAgg,
  ] = await Promise.all([
    Payment.find(baseFilter).select('amount refundedAmount paymentStatus paymentMethod cod createdAt'),
    Shipment.find({
      ...baseFilter,
      paymentMode: 'cod',
      paymentStatus: 'pending',
      status: { $nin: ['Cancelled', 'Returned'] },
    }).select('pricing.codAmount'),
    Settlement.find(baseFilter).select('netPayableAmount status'),
    Invoice.find(baseFilter).select('totalAmount paidAmount outstandingBalance status'),
    RefundDispute.find({ ...baseFilter, recordType: 'refund', status: 'Approved' }).select('amount'),
    Payment.aggregate([
      {
        $match: {
          ...baseFilter,
          createdAt: { $gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone } },
          totalAmount: { $sum: '$amount' },
          codAmount: {
            $sum: { $cond: [{ $eq: ['$cod.isCod', true] }, '$amount', 0] },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      {
        $match: {
          ...baseFilter,
          paymentStatus: 'Completed',
          createdAt: { $gte: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000) },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone } },
          revenue: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: '$paymentMethod',
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  let totalCollectedCod = 0;
  let submittedCod = 0;
  let reconciledCod = 0;
  let merchantPayableBalance = 0;
  let totalPaymentsAmount = 0;
  let successfulPayments = 0;
  let failedPayments = 0;

  for (const p of payments) {
    const amt = Number(p.amount || 0);
    totalPaymentsAmount = roundMoney(totalPaymentsAmount + amt);
    if (p.paymentStatus === 'Completed') successfulPayments += 1;
    if (p.paymentStatus === 'Failed') failedPayments += 1;

    if (p.cod?.isCod) {
      if (p.cod.codStatus === 'Collected') totalCollectedCod = roundMoney(totalCollectedCod + amt);
      if (p.cod.codStatus === 'Submitted') submittedCod = roundMoney(submittedCod + amt);
      if (p.cod.codStatus === 'Reconciled') {
        reconciledCod = roundMoney(reconciledCod + amt);
        if (!p.cod.settledInSettlementId) {
          merchantPayableBalance = roundMoney(merchantPayableBalance + amt);
        }
      }
    }
  }

  const pendingCod = roundMoney(
    pendingCodShipments.reduce((sum, s) => sum + Number(s.pricing?.codAmount || 0), 0)
  );

  const outstandingBalances = roundMoney(
    invoices
      .filter((inv) => !['Paid', 'Cancelled'].includes(inv.status))
      .reduce((sum, inv) => sum + Number(inv.outstandingBalance || 0), 0)
  );

  const totalSettlements = roundMoney(
    settlements
      .filter((s) => s.status !== 'Cancelled')
      .reduce((sum, s) => sum + Number(s.netPayableAmount || 0), 0)
  );
  const pendingSettlements = settlements.filter((s) =>
    ['Draft', 'Pending Review', 'Approved'].includes(s.status)
  ).length;

  const totalRefunds = roundMoney(refunds.reduce((sum, r) => sum + Number(r.amount || 0), 0));

  return {
    currency,
    timezone,
    kpis: {
      totalCollectedCod,
      pendingCod,
      submittedCod,
      reconciledCod,
      totalPayments: payments.length,
      totalPaymentsAmount,
      successfulPayments,
      failedPayments,
      outstandingBalances,
      merchantPayableBalance,
      totalSettlements,
      pendingSettlements,
      totalRefunds,
    },
    charts: {
      dailyCollectionTrend: dailyAgg.map((d) => ({
        date: d._id,
        totalAmount: roundMoney(d.totalAmount),
        codAmount: roundMoney(d.codAmount),
        count: d.count,
      })),
      monthlyRevenueTrend: monthlyAgg.map((m) => ({
        month: m._id,
        revenue: roundMoney(m.revenue),
        count: m.count,
      })),
      paymentMethodDistribution: methodAgg.map((m) => ({
        method: m._id || 'Other',
        amount: roundMoney(m.amount),
        count: m.count,
      })),
    },
  };
}

function escapeCsvCell(val) {
  const str = String(val ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function toCsvString(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return lines.join('\r\n');
}

export async function getFinancialReport(req, query = {}) {
  const reportType = query.reportType || 'payments';
  const { page, limit, skip } = parsePagination(query, ['createdAt'], 'createdAt');
  const exportCsv = query.format === 'csv';

  const baseFilter = await buildScopedFilter(req);
  if (query.customerId) baseFilter.customerId = query.customerId;
  if (query.dateFrom || query.dateTo) {
    baseFilter.createdAt = {};
    if (query.dateFrom) baseFilter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo) baseFilter.createdAt.$lte = new Date(query.dateTo);
  }

  let rows = [];
  let total = 0;
  let headers = [];

  if (reportType === 'payments' || reportType === 'cod') {
    const filter = { ...baseFilter };
    if (reportType === 'cod') filter['cod.isCod'] = true;
    if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
    if (query.status) {
      if (reportType === 'cod') filter['cod.codStatus'] = query.status;
      else filter.paymentStatus = query.status;
    }

    const q = Payment.find(filter)
      .populate('customerId', 'name customerCode')
      .populate('shipmentId', 'trackingNumber')
      .sort({ createdAt: -1 });
    if (!exportCsv) q.skip(skip).limit(limit);

    const [docs, count] = await Promise.all([q, Payment.countDocuments(filter)]);
    total = count;
    headers = [
      'Reference',
      'Shipment',
      'Customer',
      'Method',
      'Status',
      'CODStatus',
      'Amount',
      'Currency',
      'CreatedAt',
    ];
    rows = docs.map((d) => ({
      Reference: d.paymentReference,
      Shipment: d.shipmentId?.trackingNumber || '',
      Customer: d.customerId?.name || '',
      Method: d.paymentMethod,
      Status: d.paymentStatus,
      CODStatus: d.cod?.isCod ? d.cod.codStatus : '',
      Amount: d.amount,
      Currency: d.currency,
      CreatedAt: d.createdAt?.toISOString() || '',
    }));
  } else if (reportType === 'settlements') {
    const filter = { ...baseFilter };
    if (query.status) filter.status = query.status;
    const q = Settlement.find(filter)
      .populate('customerId', 'name customerCode')
      .sort({ createdAt: -1 });
    if (!exportCsv) q.skip(skip).limit(limit);

    const [docs, count] = await Promise.all([q, Settlement.countDocuments(filter)]);
    total = count;
    headers = [
      'Reference',
      'Merchant',
      'Status',
      'CollectedCOD',
      'DeliveryCharges',
      'OtherFees',
      'Adjustments',
      'NetPayable',
      'Currency',
      'CreatedAt',
    ];
    rows = docs.map((d) => ({
      Reference: d.settlementReference,
      Merchant: d.customerId?.name || '',
      Status: d.status,
      CollectedCOD: d.collectedCodAmount,
      DeliveryCharges: d.deliveryCharges,
      OtherFees: d.otherFees,
      Adjustments: d.previousAdjustments,
      NetPayable: d.netPayableAmount,
      Currency: d.currency,
      CreatedAt: d.createdAt?.toISOString() || '',
    }));
  } else if (reportType === 'invoices' || reportType === 'outstanding') {
    const filter = { ...baseFilter };
    if (reportType === 'outstanding') {
      filter.status = { $in: ['Issued', 'Partially Paid', 'Overdue'] };
      filter.outstandingBalance = { $gt: 0 };
    } else if (query.status) {
      filter.status = query.status;
    }

    const q = Invoice.find(filter)
      .populate('customerId', 'name customerCode')
      .sort({ createdAt: -1 });
    if (!exportCsv) q.skip(skip).limit(limit);

    const [docs, count] = await Promise.all([q, Invoice.countDocuments(filter)]);
    total = count;
    headers = [
      'InvoiceNumber',
      'Customer',
      'Status',
      'Subtotal',
      'TaxAmount',
      'TotalAmount',
      'PaidAmount',
      'OutstandingBalance',
      'Currency',
      'DueDate',
    ];
    rows = docs.map((d) => ({
      InvoiceNumber: d.invoiceNumber,
      Customer: d.customerId?.name || '',
      Status: d.status,
      Subtotal: d.subtotal,
      TaxAmount: d.taxAmount,
      TotalAmount: d.totalAmount,
      PaidAmount: d.paidAmount,
      OutstandingBalance: d.outstandingBalance,
      Currency: d.currency,
      DueDate: d.dueDate?.toISOString() || '',
    }));
  } else if (reportType === 'refunds') {
    const filter = { ...baseFilter };
    if (query.status) filter.status = query.status;
    const q = RefundDispute.find(filter)
      .populate('customerId', 'name customerCode')
      .sort({ createdAt: -1 });
    if (!exportCsv) q.skip(skip).limit(limit);

    const [docs, count] = await Promise.all([q, RefundDispute.countDocuments(filter)]);
    total = count;
    headers = ['Reference', 'Type', 'Customer', 'Status', 'Amount', 'Currency', 'Reason', 'CreatedAt'];
    rows = docs.map((d) => ({
      Reference: d.reference,
      Type: d.recordType,
      Customer: d.customerId?.name || '',
      Status: d.status,
      Amount: d.amount,
      Currency: d.currency,
      Reason: d.reason,
      CreatedAt: d.createdAt?.toISOString() || '',
    }));
  }

  if (exportCsv) {
    return {
      isCsv: true,
      filename: `trackflow-${reportType}-report.csv`,
      csv: toCsvString(headers, rows),
    };
  }

  return {
    isCsv: false,
    reportType,
    headers,
    rows,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}
