import { z } from 'zod';
import { SELF_REGISTER_ROLES } from '../constants/roles.js';

const strongPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

export const registerBodySchema = z
  .object({
    accountType: z.enum(SELF_REGISTER_ROLES).default('normal_customer'),
    name: z.string().trim().min(2, 'Full name is required').max(100),
    email: z.string().trim().email('Enter a valid email address').toLowerCase(),
    phone: z
      .string()
      .trim()
      .min(8, 'Enter a valid phone number')
      .max(20)
      .optional()
      .or(z.literal('')),
    companyName: z.string().trim().max(120).optional(),
    companyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,8}$/, 'Company code must be 3–8 uppercase letters or numbers')
      .optional()
      .or(z.literal('')),
    password: strongPassword,
    confirmPassword: z.string().optional(),
  })
  .strict()
  .refine(
    (data) => (data.confirmPassword !== undefined ? data.password === data.confirmPassword : true),
    {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }
  )
  .refine(
    (data) => {
      if (data.accountType === 'company_admin') {
        return Boolean(data.companyName && data.companyName.length >= 2);
      }
      return true;
    },
    {
      message: 'Company name is required for logistics company onboarding',
      path: ['companyName'],
    }
  );

export const loginBodySchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address').toLowerCase(),
    password: z.string().min(1, 'Password is required'),
  })
  .strict();

export const forgotPasswordBodySchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  })
  .strict();

export const resetPasswordBodySchema = z
  .object({
    token: z.string().trim().min(10, 'Valid reset token is required'),
    password: strongPassword,
    confirmPassword: z.string().optional(),
  })
  .strict()
  .refine(
    (data) => (data.confirmPassword !== undefined ? data.password === data.confirmPassword : true),
    {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }
  );

export const verifyEmailBodySchema = z
  .object({
    token: z.string().trim().min(10, 'Valid verification token is required'),
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: strongPassword,
    confirmNewPassword: z.string().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.confirmNewPassword !== undefined ? data.newPassword === data.confirmNewPassword : true,
    {
      message: 'New passwords do not match',
      path: ['confirmNewPassword'],
    }
  );
