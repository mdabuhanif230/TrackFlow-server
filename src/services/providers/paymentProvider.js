import crypto from 'node:crypto';
import { AppError } from '../../utils/AppError.js';

const PROVIDER_ENV_KEYS = {
  sslcommerz: ['SSLCOMMERZ_STORE_ID', 'SSLCOMMERZ_STORE_PASSWORD'],
  bkash: ['BKASH_APP_KEY', 'BKASH_APP_SECRET'],
  nagad: ['NAGAD_MERCHANT_ID', 'NAGAD_PRIVATE_KEY'],
  stripe: ['STRIPE_SECRET_KEY'],
};

export function getProviderConfigurationStatus() {
  const result = {};
  for (const [provider, keys] of Object.entries(PROVIDER_ENV_KEYS)) {
    const configured = keys.every((k) => Boolean(process.env[k] && String(process.env[k]).trim()));
    result[provider] = {
      configured,
      mode: configured ? 'live_configured' : 'sandbox_fallback',
    };
  }
  result.sandbox = { configured: true, mode: 'sandbox_fallback' };
  result.internal = { configured: true, mode: 'internal' };
  return result;
}

export function sanitizeProviderPayload(raw = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const blockedKeys = new Set([
    'cardNumber',
    'card_number',
    'pan',
    'cvv',
    'cvc',
    'securityCode',
    'expiry',
    'pin',
    'secret',
  ]);
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (blockedKeys.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export function initiateProviderPayment({ provider = 'sandbox', paymentReference, amount, currency }) {
  const statusMap = getProviderConfigurationStatus();
  const info = statusMap[provider] || statusMap.sandbox;

  if (!info.configured) {
    return {
      provider,
      mode: 'sandbox_fallback',
      externalProcessed: false,
      gatewayReference: `SBX-${paymentReference}`,
      message: `${provider} credentials not configured; initialized in sandbox mode (no real external charge).`,
      amount,
      currency,
    };
  }

  return {
    provider,
    mode: 'live_configured',
    externalProcessed: false,
    gatewayReference: `GW-${paymentReference}`,
    message: `Initialized with ${provider} backend credentials.`,
    amount,
    currency,
  };
}

export function verifyWebhookCallback({ provider, rawPayload, signature }) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (secret && String(secret).trim()) {
    if (!signature) {
      throw new AppError('Missing payment callback signature', 401, [], 'INVALID_WEBHOOK_SIGNATURE');
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(JSON.stringify(rawPayload))
      .digest('hex');

    const sigBuf = Buffer.from(String(signature));
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new AppError('Invalid payment callback signature', 401, [], 'INVALID_WEBHOOK_SIGNATURE');
    }
    return { verified: true, mode: 'hmac_verified', provider };
  }

  // Sandbox/dev verification when no webhook secret is configured
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(
      'PAYMENT_WEBHOOK_SECRET must be configured in production',
      503,
      [],
      'WEBHOOK_SECRET_MISSING'
    );
  }

  return {
    verified: true,
    mode: 'sandbox_unconfigured_secret',
    provider,
  };
}
