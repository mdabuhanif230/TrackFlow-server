import crypto from 'node:crypto';

export function roundMoney(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function generateFinanceReference(prefix = 'FIN') {
  const now = new Date();
  const yymmdd = [
    String(now.getUTCFullYear()).slice(-2),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0'),
  ].join('');
  return `${prefix}-${yymmdd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}
