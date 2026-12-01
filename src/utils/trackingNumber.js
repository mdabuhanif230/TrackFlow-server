import crypto from 'crypto';
import { Shipment } from '../models/Shipment.model.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomToken(length = 6) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export async function generateUniqueTrackingNumber(prefix = 'TF') {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const cleanPrefix = String(prefix || 'TF')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'TF';

  for (let attempt = 0; attempt < 15; attempt += 1) {
    const candidate = `${cleanPrefix}-${yy}${mm}${dd}-${randomToken(6)}`;
    const exists = await Shipment.exists({ trackingNumber: candidate });
    if (!exists) {
      return candidate;
    }
  }

  return `${cleanPrefix}-${yy}${mm}${dd}-${Date.now().toString(36).toUpperCase()}`;
}
