import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { getRefreshCookieOptions, REFRESH_COOKIE_NAME } from '../utils/jwt.js';
import {
  changeUserPassword,
  getCurrentUserProfile,
  loginUser,
  logoutUser,
  refreshUserSession,
  registerUser,
  requestPasswordReset,
  resetUserPassword,
  verifyUserEmail,
} from '../services/auth.service.js';

function getRequestMeta(req) {
  return {
    userAgent: req.get('user-agent') || 'unknown',
    ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
  };
}

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.body, getRequestMeta(req));

  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Account registered successfully',
    data: {
      user: result.user,
      company: result.company,
      accessToken: result.accessToken,
      ...(result.devVerificationToken
        ? { devVerificationToken: result.devVerificationToken }
        : {}),
    },
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser(req.body, getRequestMeta(req));

  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Login successful',
    data: {
      user: result.user,
      company: result.company,
      accessToken: result.accessToken,
    },
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const result = await refreshUserSession(rawRefreshToken, getRequestMeta(req));

  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Access token refreshed',
    data: {
      user: result.user,
      company: result.company,
      accessToken: result.accessToken,
    },
  });
});

export const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  await logoutUser(req.user._id, rawRefreshToken);

  const clearCookieOptions = getRefreshCookieOptions();
  delete clearCookieOptions.maxAge;
  res.clearCookie(REFRESH_COOKIE_NAME, clearCookieOptions);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Logged out successfully',
    data: {},
  });
});

export const getMe = asyncHandler(async (req, res) => {
  const profile = await getCurrentUserProfile(req.user._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Current user profile retrieved',
    data: profile,
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await requestPasswordReset(req.body.email);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'If an account with that email exists, password reset instructions have been issued.',
    data: result,
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  await resetUserPassword(req.body);

  const clearCookieOptions = getRefreshCookieOptions();
  delete clearCookieOptions.maxAge;
  res.clearCookie(REFRESH_COOKIE_NAME, clearCookieOptions);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Password has been reset successfully. Please sign in again.',
    data: {},
  });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await verifyUserEmail(req.body.token);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Email verified successfully',
    data: result,
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  await changeUserPassword(req.user._id, req.body);

  const clearCookieOptions = getRefreshCookieOptions();
  delete clearCookieOptions.maxAge;
  res.clearCookie(REFRESH_COOKIE_NAME, clearCookieOptions);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Password changed successfully. Please sign in again.',
    data: {},
  });
});
