import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  assignBranchUsers as assignBranchUsersRecord,
  createBranch as createBranchRecord,
  deleteBranch as deleteBranchRecord,
  getBranchById,
  listBranches as listBranchesRecords,
  updateBranch as updateBranchRecord,
  updateBranchStatus as updateBranchStatusRecord,
} from '../services/branch.service.js';

export const listBranches = asyncHandler(async (req, res) => {
  const { branches, meta } = await listBranchesRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branches retrieved successfully',
    data: { branches },
    meta,
  });
});

export const getBranch = asyncHandler(async (req, res) => {
  const branch = await getBranchById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branch retrieved successfully',
    data: { branch },
  });
});

export const createBranch = asyncHandler(async (req, res) => {
  const branch = await createBranchRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Branch created successfully',
    data: { branch },
  });
});

export const updateBranch = asyncHandler(async (req, res) => {
  const branch = await updateBranchRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branch updated successfully',
    data: { branch },
  });
});

export const updateBranchStatus = asyncHandler(async (req, res) => {
  const branch = await updateBranchStatusRecord(req.params.id, req.body.isActive, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branch status updated successfully',
    data: { branch },
  });
});

export const assignBranchUsers = asyncHandler(async (req, res) => {
  const branch = await assignBranchUsersRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branch assignments updated successfully',
    data: { branch },
  });
});

export const deleteBranch = asyncHandler(async (req, res) => {
  const result = await deleteBranchRecord(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Branch deleted successfully',
    data: result,
  });
});
