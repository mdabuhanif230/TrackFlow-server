import { Company } from '../models/Company.model.js';
import { AppError } from '../utils/AppError.js';
import { assertTenantAccess } from '../middleware/tenant.middleware.js';

export async function getCompanyById(companyId, req) {
  const company = await Company.findById(companyId);
  if (!company) {
    throw new AppError('Company not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(company._id, req);
  return company.toJSON();
}

export async function updateCompanyById(companyId, updates, req) {
  const company = await Company.findById(companyId);
  if (!company) {
    throw new AppError('Company not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(company._id, req);

  Object.assign(company, updates);
  await company.save();
  return company.toJSON();
}

export async function listAllCompanies() {
  const companies = await Company.find().sort({ createdAt: -1 }).limit(100);
  return companies.map((c) => c.toJSON());
}
