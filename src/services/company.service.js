import crypto from 'crypto';
import { Company } from '../models/Company.model.js';
import { AppError } from '../utils/AppError.js';
import { assertTenantAccess } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';

function slugifyName(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function generateUniqueSlug(baseName) {
  const base = slugifyName(baseName) || 'company';
  let candidate = base;
  let counter = 0;
  while (await Company.exists({ slug: candidate })) {
    counter += 1;
    candidate = `${base}-${counter}`;
  }
  return candidate;
}

async function generateUniqueCode(baseName) {
  const letters = baseName.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'TF';
  for (let i = 0; i < 10; i += 1) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase().slice(0, 3);
    const candidate = `${letters}${suffix}`.slice(0, 8);
    if (!(await Company.exists({ code: candidate }))) {
      return candidate;
    }
  }
  return `TF${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

export async function createCompany(payload, req) {
  const slug = payload.slug || (await generateUniqueSlug(payload.name));
  const code = payload.code || (await generateUniqueCode(payload.name));

  const existing = await Company.findOne({ $or: [{ slug }, { code }] });
  if (existing) {
    throw new AppError('Company slug or code already exists', 409, [], 'DUPLICATE_COMPANY');
  }

  const company = await Company.create({
    ...payload,
    slug,
    code,
    ownerUserId: req.user?._id || null,
  });

  await recordActivity({
    companyId: company._id,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'company.create',
    resourceType: 'Company',
    resourceId: company._id,
    req,
    metadata: { name: company.name, slug: company.slug, code: company.code },
  });

  return company.toJSON();
}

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

  const { address, settings, ...rest } = updates;
  Object.assign(company, rest);

  if (address) {
    company.address = { ...(company.address?.toObject?.() || company.address || {}), ...address };
  }
  if (settings) {
    company.settings = { ...(company.settings?.toObject?.() || company.settings || {}), ...settings };
  }

  await company.save();

  await recordActivity({
    companyId: company._id,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'company.update',
    resourceType: 'Company',
    resourceId: company._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return company.toJSON();
}

export async function updateCompanyStatus(companyId, statusUpdates, req) {
  const company = await Company.findById(companyId);
  if (!company) {
    throw new AppError('Company not found', 404, [], 'NOT_FOUND');
  }

  const previous = {
    subscriptionStatus: company.subscriptionStatus,
    isActive: company.isActive,
  };

  if (statusUpdates.subscriptionStatus !== undefined) {
    company.subscriptionStatus = statusUpdates.subscriptionStatus;
  }
  if (statusUpdates.isActive !== undefined) {
    company.isActive = statusUpdates.isActive;
  }

  await company.save();

  await recordActivity({
    companyId: company._id,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'company.status_update',
    resourceType: 'Company',
    resourceId: company._id,
    req,
    metadata: {
      previous,
      next: {
        subscriptionStatus: company.subscriptionStatus,
        isActive: company.isActive,
      },
    },
  });

  return company.toJSON();
}

export async function listAllCompanies(query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'subscriptionStatus'],
    'createdAt'
  );

  const filter = {};
  if (query.subscriptionStatus) {
    filter.subscriptionStatus = query.subscriptionStatus;
  }
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { name: searchRegex },
      { slug: searchRegex },
      { code: searchRegex },
      { email: searchRegex },
    ];
  }

  const [companies, total] = await Promise.all([
    Company.find(filter).sort(sort).skip(skip).limit(limit),
    Company.countDocuments(filter),
  ]);

  return {
    companies: companies.map((c) => c.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}
