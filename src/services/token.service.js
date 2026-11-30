import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/jwt.js';
import { User } from '../models/User.model.js';
import { Company } from '../models/Company.model.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

const MAX_ACTIVE_SESSIONS = 5;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function issueSessionTokens(user, meta = {}) {
  const accessToken = signAccessToken({
    sub: String(user._id),
    role: user.role,
    companyId: user.companyId ? String(user.companyId) : null,
  });

  const refreshToken = signRefreshToken({
    sub: String(user._id),
  });

  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  const userWithTokens = await User.findById(user._id).select('+refreshTokens +refreshTokenHash');
  const existingSessions = (userWithTokens?.refreshTokens || []).filter(
    (s) => s.expiresAt > new Date()
  );

  const updatedSessions = [
    ...existingSessions,
    {
      tokenHash,
      userAgent: meta.userAgent || 'unknown',
      ipAddress: meta.ipAddress || 'unknown',
      expiresAt,
      createdAt: new Date(),
    },
  ].slice(-MAX_ACTIVE_SESSIONS);

  await User.findByIdAndUpdate(user._id, {
    refreshTokenHash: tokenHash,
    refreshTokens: updatedSessions,
  });

  return { accessToken, refreshToken };
}

export async function rotateSessionTokens(rawRefreshToken, meta = {}) {
  if (!rawRefreshToken) {
    throw new AppError('Refresh token is missing', 401, [], 'REFRESH_TOKEN_MISSING');
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, [], 'REFRESH_TOKEN_INVALID');
  }

  const user = await User.findById(decoded.sub).select('+refreshTokens +refreshTokenHash');
  if (!user) {
    throw new AppError('User account not found', 401, [], 'UNAUTHORIZED');
  }

  if (!user.isActive) {
    throw new AppError('User account is suspended or inactive', 403, [], 'ACCOUNT_INACTIVE');
  }

  if (user.companyId) {
    const company = await Company.findById(user.companyId);
    if (!company || !company.isActive || company.subscriptionStatus === 'suspended') {
      throw new AppError('Company workspace is suspended or inactive', 403, [], 'TENANT_INACTIVE');
    }
  }

  const presentedHash = hashToken(rawRefreshToken);
  const now = new Date();
  const validSessionIndex = (user.refreshTokens || []).findIndex(
    (session) => session.tokenHash === presentedHash && session.expiresAt > now
  );

  // Reuse / revocation detection: valid JWT signature, but hash is not in active sessions
  if (validSessionIndex === -1) {
    user.refreshTokenHash = null;
    user.refreshTokens = [];
    await user.save();

    logger.warn('Refresh token reuse detected; all sessions revoked', {
      userId: String(user._id),
      ipAddress: meta.ipAddress,
    });

    throw new AppError(
      'Refresh token reuse detected. All sessions have been revoked.',
      401,
      [],
      'REFRESH_TOKEN_REUSE'
    );
  }

  // Rotate: remove used token and issue a fresh pair
  const remainingSessions = user.refreshTokens.filter(
    (session, idx) => idx !== validSessionIndex && session.expiresAt > now
  );

  const newAccessToken = signAccessToken({
    sub: String(user._id),
    role: user.role,
    companyId: user.companyId ? String(user.companyId) : null,
  });

  const newRefreshToken = signRefreshToken({
    sub: String(user._id),
  });

  const newHash = hashToken(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  user.refreshTokenHash = newHash;
  user.refreshTokens = [
    ...remainingSessions,
    {
      tokenHash: newHash,
      userAgent: meta.userAgent || 'unknown',
      ipAddress: meta.ipAddress || 'unknown',
      expiresAt: newExpiresAt,
      createdAt: new Date(),
    },
  ].slice(-MAX_ACTIVE_SESSIONS);

  await user.save();

  return {
    user,
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
}

export async function revokeSessionToken(userId, rawRefreshToken) {
  if (!userId) return;
  const user = await User.findById(userId).select('+refreshTokens +refreshTokenHash');
  if (!user) return;

  if (!rawRefreshToken) {
    user.refreshTokenHash = null;
    user.refreshTokens = [];
    await user.save();
    return;
  }

  const presentedHash = hashToken(rawRefreshToken);
  user.refreshTokens = (user.refreshTokens || []).filter((s) => s.tokenHash !== presentedHash);
  if (user.refreshTokenHash === presentedHash) {
    user.refreshTokenHash = user.refreshTokens[user.refreshTokens.length - 1]?.tokenHash || null;
  }
  await user.save();
}
