import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createCompany as createCompanyRecord,
  getCompanyById,
  listAllCompanies,
  updateCompanyById,
  updateCompanyStatus as updateCompanyStatusRecord,
} from '../services/company.service.js';

export const createCompany = asyncHandler(async (req, res) => {
  const company = await createCompanyRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Company created successfully',
    data: { company },
  });
});

export const getCurrentCompany = asyncHandler(async (req, res) => {
  const company = await getCompanyById(req.tenantId, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company profile retrieved',
    data: { company },
  });
});

export const updateCurrentCompany = asyncHandler(async (req, res) => {
  const company = await updateCompanyById(req.tenantId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company profile updated',
    data: { company },
  });
});

export const getCompany = asyncHandler(async (req, res) => {
  const company = await getCompanyById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company details retrieved',
    data: { company },
  });
});

export const updateCompany = asyncHandler(async (req, res) => {
  const company = await updateCompanyById(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company updated successfully',
    data: { company },
  });
});

export const updateCompanyStatus = asyncHandler(async (req, res) => {
  const company = await updateCompanyStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company status updated successfully',
    data: { company },
  });
});

export const listCompanies = asyncHandler(async (req, res) => {
  const { companies, meta } = await listAllCompanies(req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Companies retrieved',
    data: { companies },
    meta,
  });
});
