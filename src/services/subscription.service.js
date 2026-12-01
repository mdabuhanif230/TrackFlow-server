import { SubscriptionPlan } from '../models/SubscriptionPlan.model.js';
import { Subscription } from '../models/Subscription.model.js';
import { Company } from '../models/Company.model.js';
import { User } from '../models/User.model.js';
import { Branch } from '../models/Branch.model.js';
import { Warehouse } from '../models/Warehouse.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { Customer } from '../models/Customer.model.js';
import { Invoice } from '../models/Invoice.model.js';
import { Payment } from '../models/Payment.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { generateFinanceReference, roundMoney } from '../utils/money.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { notifyCompanyRoles } from './notification.service.js';
import { sendTemplatedEmail } from './email.service.js';
import { getCachedValue, invalidateCachePrefix, setCachedValue } from '../utils/cache.js';
import { env } from '../config/env.js';

const DEFAULT_PLANS = [
  {
    code: 'FREE',
    name: 'Free',
    description: 'Starter sandbox tier with limited users, shipments, and basic tracking.',
    currency: 'BDT',
    monthlyPrice: 0,
    yearlyPrice: 0,
    trialDays: 14,
    gracePeriodDays: 3,
    limits: {
      maxUsers: 5,
      maxBranches: 2,
      maxWarehouses: 2,
      maxMonthlyShipments: 100,
      maxDeliveryAgents: 5,
      maxVehicles: 5,
    },
    features: {
      inventoryManagement: false,
      fleetManagement: false,
      financialReports: false,
      advancedAnalytics: false,
      customConfig: false,
      prioritySupport: false,
    },
    isActive: true,
    isDefault: false,
    isConfigurablePlaceholder: true,
    sortOrder: 1,
  },
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'Growing courier teams with customer management and standard reports.',
    currency: 'BDT',
    monthlyPrice: 2500,
    yearlyPrice: 25000,
    trialDays: 14,
    gracePeriodDays: 7,
    limits: {
      maxUsers: 25,
      maxBranches: 10,
      maxWarehouses: 10,
      maxMonthlyShipments: 1000,
      maxDeliveryAgents: 25,
      maxVehicles: 25,
    },
    features: {
      inventoryManagement: true,
      fleetManagement: true,
      financialReports: false,
      advancedAnalytics: false,
      customConfig: false,
      prioritySupport: false,
    },
    isActive: true,
    isDefault: true,
    isConfigurablePlaceholder: true,
    sortOrder: 2,
  },
  {
    code: 'PROFESSIONAL',
    name: 'Professional',
    description: 'Full warehouse inventory, fleet operations, and financial reporting.',
    currency: 'BDT',
    monthlyPrice: 7500,
    yearlyPrice: 75000,
    trialDays: 14,
    gracePeriodDays: 7,
    limits: {
      maxUsers: 100,
      maxBranches: 30,
      maxWarehouses: 30,
      maxMonthlyShipments: 10000,
      maxDeliveryAgents: 100,
      maxVehicles: 100,
    },
    features: {
      inventoryManagement: true,
      fleetManagement: true,
      financialReports: true,
      advancedAnalytics: true,
      customConfig: false,
      prioritySupport: false,
    },
    isActive: true,
    isDefault: false,
    isConfigurablePlaceholder: true,
    sortOrder: 3,
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'Custom usage limits, advanced analytics, and priority support.',
    currency: 'BDT',
    monthlyPrice: 20000,
    yearlyPrice: 200000,
    trialDays: 30,
    gracePeriodDays: 14,
    limits: {
      maxUsers: -1,
      maxBranches: -1,
      maxWarehouses: -1,
      maxMonthlyShipments: -1,
      maxDeliveryAgents: -1,
      maxVehicles: -1,
    },
    features: {
      inventoryManagement: true,
      fleetManagement: true,
      financialReports: true,
      advancedAnalytics: true,
      customConfig: true,
      prioritySupport: true,
    },
    isActive: true,
    isDefault: false,
    isConfigurablePlaceholder: true,
    sortOrder: 4,
  },
];

function mapSubStatusToCompanyStatus(subStatus) {
  if (subStatus === 'Trial') return 'trial';
  if (subStatus === 'Active') return 'active';
  if (subStatus === 'Past Due') return 'past_due';
  return 'suspended';
}

function addPeriod(startDate, billingCycle) {
  const end = new Date(startDate);
  if (billingCycle === 'yearly') {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return end;
}

export async function ensureDefaultPlans() {
  const count = await SubscriptionPlan.countDocuments();
  if (count === 0) {
    await SubscriptionPlan.insertMany(DEFAULT_PLANS);
  }
}

export async function listPlans(req, includeInactive = false) {
  const showAll = Boolean(includeInactive && req?.user?.role === ROLES.SUPER_ADMIN);
  const cacheKey = 'plans:active';
  if (!showAll && !env.isTest) {
    const cached = getCachedValue(cacheKey);
    if (cached) return { plans: cached };
  }

  await ensureDefaultPlans();
  const filter = showAll ? {} : { isActive: true };
  const plans = await SubscriptionPlan.find(filter)
    .sort({ sortOrder: 1, monthlyPrice: 1 })
    .lean();

  if (!showAll && !env.isTest) {
    setCachedValue(cacheKey, plans, 60 * 1000);
  }
  return { plans };
}

export async function createPlan(payload, req) {
  await ensureDefaultPlans();
  const code = payload.code.toUpperCase();
  const exists = await SubscriptionPlan.exists({ code });
  if (exists) {
    throw new AppError(`Plan '${code}' already exists`, 409, [], 'DUPLICATE_PLAN');
  }

  const plan = await SubscriptionPlan.create({
    ...payload,
    code,
    isConfigurablePlaceholder: false,
  });
  invalidateCachePrefix('plans:');

  await recordActivity({
    companyId: null,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'subscription_plan.create',
    resourceType: 'SubscriptionPlan',
    resourceId: plan._id,
    req,
    metadata: { code: plan.code, name: plan.name },
  });

  return { plan: plan.toJSON() };
}

export async function updatePlan(planId, updates, req) {
  const plan = await SubscriptionPlan.findById(planId);
  if (!plan) {
    throw new AppError('Subscription plan not found', 404, [], 'NOT_FOUND');
  }

  if (updates.limits) {
    plan.limits = { ...(plan.limits?.toObject?.() || plan.limits), ...updates.limits };
    delete updates.limits;
  }
  if (updates.features) {
    plan.features = { ...(plan.features?.toObject?.() || plan.features), ...updates.features };
    delete updates.features;
  }
  Object.assign(plan, updates);
  await plan.save();
  invalidateCachePrefix('plans:');

  await recordActivity({
    companyId: null,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'subscription_plan.update',
    resourceType: 'SubscriptionPlan',
    resourceId: plan._id,
    req,
    metadata: { code: plan.code },
  });

  return { plan: plan.toJSON() };
}

async function ensureCompanySubscription(companyId) {
  await ensureDefaultPlans();
  let sub = await Subscription.findOne({ companyId }).populate('planId');
  if (sub) return sub;

  const defaultPlan =
    (await SubscriptionPlan.findOne({ isDefault: true, isActive: true })) ||
    (await SubscriptionPlan.findOne({ isActive: true }).sort({ sortOrder: 1 }));

  const now = new Date();
  const trialDays = Number(defaultPlan?.trialDays ?? 14);
  const trialEnds = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

  sub = await Subscription.create({
    companyId,
    planId: defaultPlan._id,
    planCode: defaultPlan.code,
    status: 'Trial',
    billingCycle: 'monthly',
    startDate: now,
    endDate: trialEnds,
    trialEndsAt: trialEnds,
    renewalDate: trialEnds,
    history: [
      {
        action: 'subscription.trial_initialized',
        newPlanCode: defaultPlan.code,
        newStatus: 'Trial',
        billingCycle: 'monthly',
        notes: 'Default trial subscription initialized',
      },
    ],
  });

  return Subscription.findById(sub._id).populate('planId');
}

function computeEffectiveLimits(plan, overrides = {}) {
  const base = plan?.limits || {};
  const keys = [
    'maxUsers',
    'maxBranches',
    'maxWarehouses',
    'maxMonthlyShipments',
    'maxDeliveryAgents',
    'maxVehicles',
  ];
  const effective = {};
  for (const k of keys) {
    const ov = overrides?.[k];
    effective[k] = ov !== null && ov !== undefined ? Number(ov) : Number(base[k] ?? 0);
  }
  return effective;
}

export async function getCompanySubscriptionAndUsage(companyId) {
  const sub = await ensureCompanySubscription(companyId);
  const plan = sub.planId;
  const effectiveLimits = computeEffectiveLimits(plan, sub.customLimitOverrides);

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [
    usersCount,
    branchesCount,
    warehousesCount,
    monthlyShipmentsCount,
    deliveryAgentsCount,
    vehiclesCount,
  ] = await Promise.all([
    User.countDocuments({ companyId, isActive: true }),
    Branch.countDocuments({ companyId, isActive: true }),
    Warehouse.countDocuments({ companyId }),
    Shipment.countDocuments({ companyId, createdAt: { $gte: monthStart } }),
    DeliveryAgent.countDocuments({ companyId, isActive: true }),
    Vehicle.countDocuments({ companyId, isActive: true }),
  ]);

  const buildMetric = (current, limit) => {
    const unlimited = limit === -1;
    const remaining = unlimited ? null : Math.max(0, limit - current);
    const percentage = unlimited || limit <= 0 ? 0 : Math.min(100, Math.round((current / limit) * 100));
    return {
      current,
      limit,
      unlimited,
      remaining,
      percentage,
      approachingLimit: !unlimited && limit > 0 && percentage >= 80 && current < limit,
      limitReached: !unlimited && current >= limit,
    };
  };

  return {
    subscription: sub.toJSON(),
    plan: plan?.toJSON ? plan.toJSON() : plan,
    effectiveLimits,
    usage: {
      users: buildMetric(usersCount, effectiveLimits.maxUsers),
      branches: buildMetric(branchesCount, effectiveLimits.maxBranches),
      warehouses: buildMetric(warehousesCount, effectiveLimits.maxWarehouses),
      monthlyShipments: buildMetric(monthlyShipmentsCount, effectiveLimits.maxMonthlyShipments),
      deliveryAgents: buildMetric(deliveryAgentsCount, effectiveLimits.maxDeliveryAgents),
      vehicles: buildMetric(vehiclesCount, effectiveLimits.maxVehicles),
    },
  };
}

/**
 * Enforces subscription status and plan usage limits on resource creation.
 */
export async function assertUsageLimit(companyId, resourceKey) {
  if (!companyId) return;
  const { subscription, plan, usage } = await getCompanySubscriptionAndUsage(companyId);

  if (['Cancelled', 'Expired', 'Suspended'].includes(subscription.status)) {
    throw new AppError(
      `Subscription is '${subscription.status}'. Please renew your plan to create new resources.`,
      403,
      [],
      'SUBSCRIPTION_INACTIVE'
    );
  }

  const metric = usage[resourceKey];
  if (!metric) return;

  if (metric.limitReached) {
    const company = await Company.findById(companyId).select('email');
    await notifyCompanyRoles({
      companyId,
      roles: [ROLES.COMPANY_ADMIN],
      type: 'usage_limit',
      title: `Usage limit reached: ${resourceKey}`,
      message: `Your ${plan?.name || subscription.planCode} plan limit for ${resourceKey} (${metric.current}/${metric.limit}) has been reached.`,
      severity: 'warning',
      resourceType: 'Subscription',
      resourceId: subscription._id,
      dedupKey: `usage_limit:${subscription._id}:${resourceKey}:${metric.limit}`,
    });

    if (company?.email) {
      await sendTemplatedEmail({
        to: company.email,
        templateKey: 'usage_limit_reached',
        context: {
          resource: resourceKey,
          current: metric.current,
          limit: metric.limit,
          planCode: subscription.planCode,
        },
        dedupKey: `limit:${subscription._id}:${resourceKey}:${metric.limit}`,
      });
    }

    throw new AppError(
      `Plan usage limit reached for ${resourceKey} (${metric.current}/${metric.limit}). Upgrade your subscription to add more.`,
      403,
      [],
      'USAGE_LIMIT_REACHED'
    );
  }

  if (metric.approachingLimit) {
    await notifyCompanyRoles({
      companyId,
      roles: [ROLES.COMPANY_ADMIN],
      type: 'usage_limit',
      title: `Approaching ${resourceKey} limit`,
      message: `You are using ${metric.current} of ${metric.limit} ${resourceKey} (${metric.percentage}%).`,
      severity: 'info',
      resourceType: 'Subscription',
      resourceId: subscription._id,
      dedupKey: `usage_warn:${subscription._id}:${resourceKey}:${metric.current}`,
    });
  }
}

async function createSubscriptionBillingRecord({
  companyId,
  plan,
  billingCycle,
  periodStart,
  periodEnd,
  actorUserId,
  session,
}) {
  const price = roundMoney(
    billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice
  );
  if (price <= 0) return null;

  const opts = session ? { session } : {};
  let billingCustomer = await Customer.findOne({ companyId, customerCode: 'SAAS-BILLING' }, null, opts);
  if (!billingCustomer) {
    const company = await Company.findById(companyId, 'name email phone', opts);
    const [createdCust] = await Customer.create(
      [
        {
          companyId,
          customerCode: 'SAAS-BILLING',
          customerType: 'business',
          name: company?.name || 'Company Billing Account',
          businessName: company?.name || 'Company Billing Account',
          email: company?.email || '',
          phone: company?.phone || '+8801700000000',
        },
      ],
      opts
    );
    billingCustomer = createdCust;
  }

  const currency = plan.currency || 'BDT';
  const [invoice] = await Invoice.create(
    [
      {
        invoiceNumber: generateFinanceReference('SUB-INV'),
        companyId,
        customerId: billingCustomer._id,
        lineItems: [
          {
            description: `TrackFlow ${plan.name} Plan (${billingCycle})`,
            quantity: 1,
            unitPrice: price,
            lineTotal: price,
          },
        ],
        subtotal: price,
        discount: 0,
        taxRatePercent: 0,
        taxAmount: 0,
        totalAmount: price,
        paidAmount: 0,
        outstandingBalance: price,
        currency,
        issueDate: periodStart,
        dueDate: new Date(periodStart.getTime() + 7 * 24 * 60 * 60 * 1000),
        status: 'Issued',
        isFinalized: true,
        notes: 'Sandbox subscription billing (no external live charge)',
        createdByUserId: actorUserId,
      },
    ],
    opts
  );

  const [payment] = await Payment.create(
    [
      {
        paymentReference: generateFinanceReference('SUB-PAY'),
        companyId,
        customerId: billingCustomer._id,
        amount: price,
        currency,
        paymentMethod: 'Online Payment',
        paymentStatus: 'Pending',
        provider: 'sandbox',
        notes: `Subscription invoice ${invoice.invoiceNumber} (sandbox billing)`,
        createdByUserId: actorUserId,
        history: [
          {
            action: 'subscription_billing.created',
            previousStatus: '',
            newStatus: 'Pending',
            actorUserId,
            notes: `Generated for ${plan.code} (${billingCycle})`,
          },
        ],
      },
    ],
    opts
  );

  return {
    invoiceId: invoice._id,
    paymentId: payment._id,
    amount: price,
    currency,
    billingCycle,
    periodStart,
    periodEnd,
    status: 'Issued',
    billingMode: 'sandbox_billing',
  };
}

export async function applySubscriptionChange(companyId, payload, req, isSuperAdminAction = false) {
  await ensureDefaultPlans();
  const plan = await SubscriptionPlan.findOne({
    code: payload.planCode.toUpperCase(),
    isActive: true,
  });
  if (!plan) {
    throw new AppError(`Subscription plan '${payload.planCode}' not found or inactive`, 404, [], 'PLAN_NOT_FOUND');
  }

  const sub = await ensureCompanySubscription(companyId);
  const prevPlanCode = sub.planCode;
  const prevStatus = sub.status;
  const billingCycle = payload.billingCycle || sub.billingCycle || 'monthly';
  const now = new Date();
  const nextEnd = addPeriod(now, billingCycle);
  const nextStatus =
    isSuperAdminAction && payload.status
      ? payload.status
      : plan.monthlyPrice === 0 && plan.yearlyPrice === 0
        ? 'Active'
        : 'Active';

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};

    sub.planId = plan._id;
    sub.planCode = plan.code;
    sub.status = nextStatus;
    sub.billingCycle = billingCycle;
    sub.startDate = now;
    sub.endDate = nextEnd;
    sub.renewalDate = nextEnd;
    sub.cancelledAt = null;
    if (isSuperAdminAction && payload.customLimitOverrides) {
      sub.customLimitOverrides = {
        ...(sub.customLimitOverrides?.toObject?.() || sub.customLimitOverrides),
        ...payload.customLimitOverrides,
      };
    }

    const billingRec = await createSubscriptionBillingRecord({
      companyId,
      plan,
      billingCycle,
      periodStart: now,
      periodEnd: nextEnd,
      actorUserId: req.user._id,
      session,
    });
    if (billingRec) {
      sub.billingRecords.unshift(billingRec);
    }

    sub.history.unshift({
      action:
        prevPlanCode === plan.code ? 'subscription.renewed' : 'subscription.plan_changed',
      previousPlanCode: prevPlanCode,
      newPlanCode: plan.code,
      previousStatus: prevStatus,
      newStatus: nextStatus,
      billingCycle,
      actorUserId: req.user._id,
      notes: payload.notes || `Updated to ${plan.name} (${billingCycle})`,
    });

    await sub.save(opts);

    await Company.updateOne(
      { _id: companyId },
      { $set: { subscriptionStatus: mapSubStatusToCompanyStatus(nextStatus) } },
      opts
    );

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'subscription.change',
        resourceType: 'Subscription',
        resourceId: sub._id,
        req,
        metadata: {
          previousPlanCode: prevPlanCode,
          newPlanCode: plan.code,
          billingCycle,
          status: nextStatus,
        },
      },
      session
    );
  });

  await notifyCompanyRoles({
    companyId,
    roles: [ROLES.COMPANY_ADMIN],
    type: 'subscription_updated',
    title: `Subscription updated: ${plan.name}`,
    message: `Workspace subscription changed from ${prevPlanCode} to ${plan.code} (${billingCycle}).`,
    severity: 'success',
    resourceType: 'Subscription',
    resourceId: sub._id,
    dedupKey: `sub_change:${sub._id}:${Date.now()}`,
  });

  return getCompanySubscriptionAndUsage(companyId);
}

export async function cancelCompanySubscription(companyId, reason, req) {
  const sub = await ensureCompanySubscription(companyId);
  if (sub.status === 'Cancelled') {
    throw new AppError('Subscription is already cancelled', 409, [], 'ALREADY_CANCELLED');
  }

  const prevStatus = sub.status;
  sub.status = 'Cancelled';
  sub.cancelledAt = new Date();
  sub.cancelReason = reason || 'Cancelled by administrator';
  sub.history.unshift({
    action: 'subscription.cancelled',
    previousPlanCode: sub.planCode,
    newPlanCode: sub.planCode,
    previousStatus: prevStatus,
    newStatus: 'Cancelled',
    billingCycle: sub.billingCycle,
    actorUserId: req.user._id,
    notes: sub.cancelReason,
  });
  await sub.save();

  await Company.updateOne(
    { _id: companyId },
    { $set: { subscriptionStatus: 'suspended' } }
  );

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'subscription.cancel',
    resourceType: 'Subscription',
    resourceId: sub._id,
    req,
    metadata: { reason: sub.cancelReason },
  });

  return getCompanySubscriptionAndUsage(companyId);
}

export async function getAdminSubscriptionOverview() {
  await ensureDefaultPlans();
  const [totalCompanies, subscriptions, plans] = await Promise.all([
    Company.countDocuments(),
    Subscription.find()
      .populate('companyId', 'name code email subscriptionStatus isActive')
      .populate('planId', 'name code monthlyPrice yearlyPrice currency')
      .sort({ updatedAt: -1 }),
    SubscriptionPlan.find().sort({ sortOrder: 1 }),
  ]);

  const counts = {
    totalCompanies,
    activeCount: 0,
    trialCount: 0,
    pastDueCount: 0,
    cancelledCount: 0,
    expiredCount: 0,
    suspendedCount: 0,
  };
  let mrr = 0;
  const planMap = new Map();

  for (const sub of subscriptions) {
    if (sub.status === 'Active') counts.activeCount += 1;
    if (sub.status === 'Trial') counts.trialCount += 1;
    if (sub.status === 'Past Due') counts.pastDueCount += 1;
    if (sub.status === 'Cancelled') counts.cancelledCount += 1;
    if (sub.status === 'Expired') counts.expiredCount += 1;
    if (sub.status === 'Suspended') counts.suspendedCount += 1;

    if (sub.status === 'Active' && sub.planId) {
      const monthlyEq =
        sub.billingCycle === 'yearly'
          ? roundMoney(Number(sub.planId.yearlyPrice || 0) / 12)
          : roundMoney(Number(sub.planId.monthlyPrice || 0));
      mrr = roundMoney(mrr + monthlyEq);
    }

    const code = sub.planCode || 'UNKNOWN';
    planMap.set(code, (planMap.get(code) || 0) + 1);
  }

  return {
    overview: {
      ...counts,
      mrr,
      currency: 'BDT',
      planDistribution: Array.from(planMap.entries()).map(([planCode, count]) => ({
        planCode,
        count,
      })),
    },
    plans: plans.map((p) => p.toJSON()),
    subscriptions: subscriptions.map((s) => s.toJSON()),
  };
}
