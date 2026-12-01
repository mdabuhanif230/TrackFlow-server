import { User } from '../models/User.model.js';
import { Company } from '../models/Company.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { generateOpaqueToken, hashToken } from '../utils/jwt.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';
import {
  issueSessionTokens,
  revokeSessionToken,
  rotateSessionTokens,
} from './token.service.js';

function toSlug(name) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function generateUniqueCompanySlug(name) {
  const base = toSlug(name) || 'company';
  let candidate = base;
  let suffix = 1;
  while (await Company.exists({ slug: candidate })) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export async function registerUser(payload, meta = {}) {
  const existingUser = await User.findOne({ email: payload.email });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409, [], 'EMAIL_EXISTS');
  }

  let company = null;

  if (payload.accountType === ROLES.COMPANY_ADMIN) {
    const slug = await generateUniqueCompanySlug(payload.companyName);
    const code = payload.companyCode
      ? payload.companyCode.toUpperCase()
      : `${slug.replace(/-/g, '').slice(0, 4).toUpperCase()}${Math.floor(10 + Math.random() * 90)}`;

    if (await Company.exists({ code })) {
      throw new AppError('Company tracking prefix code is already in use', 409, [], 'CODE_EXISTS');
    }

    company = await Company.create({
      name: payload.companyName,
      slug,
      code,
      email: payload.email,
      phone: payload.phone || 'N/A',
      subscriptionStatus: 'trial',
      isActive: true,
    });
  }

  const rawVerificationToken = generateOpaqueToken(32);
  const emailVerificationTokenHash = hashToken(rawVerificationToken);
  const emailVerificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const user = await User.create({
    name: payload.name,
    email: payload.email,
    phone: payload.phone || '',
    password: payload.password,
    role: payload.accountType,
    companyId: company ? company._id : null,
    isEmailVerified: false,
    isActive: true,
    lastLogin: new Date(),
    emailVerificationTokenHash,
    emailVerificationExpiresAt,
  });

  if (company) {
    company.ownerUserId = user._id;
    await company.save();
  }

  const { accessToken, refreshToken } = await issueSessionTokens(user, meta);

  logger.info('User registered', {
    userId: String(user._id),
    role: user.role,
    companyId: company ? String(company._id) : null,
  });

  return {
    user: user.toSafeObject(),
    company: company ? company.toJSON() : null,
    accessToken,
    refreshToken,
    ...(env.isProd ? {} : { devVerificationToken: rawVerificationToken }),
  };
}

export async function loginUser({ email, password }, meta = {}) {
  const user = await User.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');
  if (!user) {
    throw new AppError('Invalid email or password', 401, [], 'INVALID_CREDENTIALS');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    logger.warn('Blocked login attempt for locked account', {
      userId: String(user._id),
      ipAddress: meta.ipAddress,
    });
    throw new AppError(
      'Account temporarily locked due to too many failed login attempts. Please try again later.',
      423,
      [],
      'ACCOUNT_LOCKED'
    );
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    const attempts = (user.failedLoginAttempts || 0) + 1;
    const update = { failedLoginAttempts: attempts };
    if (attempts >= env.MAX_LOGIN_ATTEMPTS) {
      update.lockUntil = new Date(Date.now() + env.LOGIN_LOCKOUT_MINUTES * 60 * 1000);
      logger.warn('Account temporarily locked after repeated failed logins', {
        userId: String(user._id),
        ipAddress: meta.ipAddress,
        attempts,
      });
    } else {
      logger.warn('Failed login attempt', {
        userId: String(user._id),
        ipAddress: meta.ipAddress,
        attempts,
      });
    }
    await User.findByIdAndUpdate(user._id, update);
    throw new AppError('Invalid email or password', 401, [], 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AppError('User account is suspended or inactive', 403, [], 'ACCOUNT_INACTIVE');
  }

  let company = null;
  if (user.companyId) {
    company = await Company.findById(user.companyId);
    if (!company || !company.isActive || company.subscriptionStatus === 'suspended') {
      throw new AppError('Company workspace is suspended or inactive', 403, [], 'TENANT_INACTIVE');
    }
  }

  user.lastLogin = new Date();
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  const { accessToken, refreshToken } = await issueSessionTokens(user, meta);

  return {
    user: user.toSafeObject(),
    company: company ? company.toJSON() : null,
    accessToken,
    refreshToken,
  };
}

export async function refreshUserSession(rawRefreshToken, meta = {}) {
  const { user, accessToken, refreshToken } = await rotateSessionTokens(rawRefreshToken, meta);
  const company = user.companyId ? await Company.findById(user.companyId) : null;

  return {
    user: user.toSafeObject(),
    company: company ? company.toJSON() : null,
    accessToken,
    refreshToken,
  };
}

export async function logoutUser(userId, rawRefreshToken) {
  await revokeSessionToken(userId, rawRefreshToken);
}

export async function getCurrentUserProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, [], 'NOT_FOUND');
  }
  const company = user.companyId ? await Company.findById(user.companyId) : null;
  return {
    user: user.toSafeObject(),
    company: company ? company.toJSON() : null,
  };
}

export async function requestPasswordReset(email) {
  const user = await User.findOne({ email });
  if (!user) {
    // Prevent email enumeration
    return { sent: true };
  }

  const rawResetToken = generateOpaqueToken(32);
  user.passwordResetTokenHash = hashToken(rawResetToken);
  user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();

  logger.info('Password reset token issued', { userId: String(user._id) });

  return {
    sent: true,
    ...(env.isProd ? {} : { devResetToken: rawResetToken }),
  };
}

export async function resetUserPassword({ token, password }) {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+password +refreshTokens +refreshTokenHash');

  if (!user) {
    throw new AppError('Invalid or expired password reset token', 400, [], 'INVALID_RESET_TOKEN');
  }

  user.password = password;
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  // Revoke all existing sessions on password reset
  user.refreshTokenHash = null;
  user.refreshTokens = [];
  await user.save();

  logger.info('Password reset completed', { userId: String(user._id) });
  return { reset: true };
}

export async function verifyUserEmail(token) {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    emailVerificationTokenHash: tokenHash,
    emailVerificationExpiresAt: { $gt: new Date() },
  });

  if (!user) {
    throw new AppError(
      'Invalid or expired email verification token',
      400,
      [],
      'INVALID_VERIFICATION_TOKEN'
    );
  }

  user.isEmailVerified = true;
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await user.save();

  return { user: user.toSafeObject() };
}

export async function changeUserPassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+password +refreshTokens +refreshTokenHash');
  if (!user) {
    throw new AppError('User not found', 404, [], 'NOT_FOUND');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 401, [], 'INVALID_PASSWORD');
  }

  user.password = newPassword;
  // Invalidate old refresh sessions after password change
  user.refreshTokenHash = null;
  user.refreshTokens = [];
  await user.save();

  logger.info('User password changed', { userId: String(user._id) });
  return { changed: true };
}
