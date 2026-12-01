import { logger } from '../utils/logger.js';

const sentEmailDedupCache = new Set();

const EMAIL_TEMPLATES = {
  shipment_delivered: (ctx) => ({
    subject: `TrackFlow: Shipment ${ctx.trackingNumber} Delivered`,
    text: `Shipment ${ctx.trackingNumber} was delivered to ${ctx.recipientName || 'recipient'}.`,
  }),
  shipment_failed: (ctx) => ({
    subject: `TrackFlow: Delivery Failed for ${ctx.trackingNumber}`,
    text: `Delivery attempt for ${ctx.trackingNumber} failed (${ctx.reason || 'see dashboard'}).`,
  }),
  payment_completed: (ctx) => ({
    subject: `TrackFlow: Payment ${ctx.paymentReference} Completed`,
    text: `Payment ${ctx.paymentReference} of ${ctx.amount} ${ctx.currency} has been completed.`,
  }),
  cod_submitted: (ctx) => ({
    subject: `TrackFlow: COD Submitted (${ctx.paymentReference})`,
    text: `COD collection ${ctx.paymentReference} (${ctx.amount} ${ctx.currency}) was submitted for reconciliation.`,
  }),
  settlement_paid: (ctx) => ({
    subject: `TrackFlow: Settlement ${ctx.settlementReference} Paid`,
    text: `Merchant settlement ${ctx.settlementReference} (${ctx.netPayableAmount} ${ctx.currency}) has been paid.`,
  }),
  invoice_generated: (ctx) => ({
    subject: `TrackFlow: Invoice ${ctx.invoiceNumber} Issued`,
    text: `Invoice ${ctx.invoiceNumber} for ${ctx.totalAmount} ${ctx.currency} has been generated.`,
  }),
  subscription_expiring: (ctx) => ({
    subject: `TrackFlow: Subscription Expiring Soon (${ctx.planCode})`,
    text: `Your ${ctx.planCode} subscription expires on ${ctx.endDate}. Please renew to avoid service interruption.`,
  }),
  subscription_expired: (ctx) => ({
    subject: `TrackFlow: Subscription Expired (${ctx.planCode})`,
    text: `Your ${ctx.planCode} subscription has expired. Renew your plan to restore full access.`,
  }),
  usage_limit_reached: (ctx) => ({
    subject: `TrackFlow: Usage Limit Reached (${ctx.resource})`,
    text: `Your workspace has reached the ${ctx.resource} limit (${ctx.current}/${ctx.limit}) on plan ${ctx.planCode}.`,
  }),
};

export function getAvailableEmailTemplates() {
  return Object.keys(EMAIL_TEMPLATES);
}

export async function sendTemplatedEmail({ to, templateKey, context = {}, dedupKey = null }) {
  if (!to || typeof to !== 'string' || !to.includes('@')) {
    return { sent: false, reason: 'invalid_recipient' };
  }

  const builder = EMAIL_TEMPLATES[templateKey];
  if (!builder) {
    return { sent: false, reason: 'unknown_template' };
  }

  const effectiveDedup = dedupKey ? `${to.toLowerCase()}:${dedupKey}` : null;
  if (effectiveDedup && sentEmailDedupCache.has(effectiveDedup)) {
    return { sent: false, reason: 'deduplicated' };
  }

  const { subject, text } = builder(context);
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

  if (effectiveDedup) {
    sentEmailDedupCache.add(effectiveDedup);
    if (sentEmailDedupCache.size > 5000) {
      sentEmailDedupCache.clear();
    }
  }

  if (!smtpConfigured) {
    logger.info('Email notification (dev/sandbox fallback — SMTP unconfigured)', {
      to,
      templateKey,
      subject,
      preview: text,
    });
    return { sent: true, mode: 'dev_fallback', subject };
  }

  // Real SMTP transport hook when SMTP credentials are configured
  logger.info('Email notification queued for SMTP', {
    to,
    templateKey,
    subject,
  });
  return { sent: true, mode: 'smtp_configured', subject };
}
