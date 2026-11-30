import { Router } from 'express';
import {
  changePassword,
  forgotPassword,
  getMe,
  login,
  logout,
  refresh,
  register,
  resetPassword,
  verifyEmail,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  loginLimiter,
  passwordResetLimiter,
  refreshLimiter,
  registerLimiter,
} from '../middleware/rateLimit.middleware.js';
import {
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  verifyEmailBodySchema,
} from '../validators/auth.validator.js';

const router = Router();

router.post('/register', registerLimiter, validate({ body: registerBodySchema }), register);
router.post('/login', loginLimiter, validate({ body: loginBodySchema }), login);
router.post('/logout', authenticate, logout);
router.post('/refresh', refreshLimiter, refresh);
router.post(
  '/forgot-password',
  passwordResetLimiter,
  validate({ body: forgotPasswordBodySchema }),
  forgotPassword
);
router.post(
  '/reset-password',
  passwordResetLimiter,
  validate({ body: resetPasswordBodySchema }),
  resetPassword
);
router.post('/verify-email', validate({ body: verifyEmailBodySchema }), verifyEmail);
router.get('/me', authenticate, getMe);
router.patch(
  '/change-password',
  authenticate,
  validate({ body: changePasswordBodySchema }),
  changePassword
);

export default router;
