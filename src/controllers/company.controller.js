import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  getCompanyById,
  listAllCompanies,
  updateCompanyById,
} from '../services/company.service.js';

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

export const listCompanies = asyncHandler(async (_req, res) => {
  const companies = await listAllCompanies();
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Companies retrieved',
    data: { companies },
  });
});
