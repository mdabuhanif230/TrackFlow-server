import { User } from '../models/User.model.js';
import { Company } from '../models/Company.model.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { ROLES } from '../constants/roles.js';

export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new AppError('Authentication required', 401, [], 'UNAUTHORIZED');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AppError('Authentication required', 401, [], 'UNAUTHORIZED');
  }

  const decoded = verifyAccessToken(token);
  const user = await User.findById(decoded.sub);

  if (!user) {
    throw new AppError('User account no longer exists', 401, [], 'UNAUTHORIZED');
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
  } else if (user.role !== ROLES.SUPER_ADMIN && user.role !== ROLES.NORMAL_CUSTOMER) {
    throw new AppError('User is not associated with an active company', 403, [], 'TENANT_REQUIRED');
  }

  req.user = user;
  req.company = company;
  next();
});
