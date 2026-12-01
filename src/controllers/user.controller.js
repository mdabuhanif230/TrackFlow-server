import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createCompanyUser,
  getUserById,
  listUsers as listUserRecords,
  updateUserById,
  updateUserStatus as updateUserStatusRecord,
} from '../services/user.service.js';

export const listUsers = asyncHandler(async (req, res) => {
  const { users, meta } = await listUserRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Users retrieved successfully',
    data: { users },
    meta,
  });
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await getUserById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'User retrieved successfully',
    data: { user },
  });
});

export const createUser = asyncHandler(async (req, res) => {
  const user = await createCompanyUser(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'User created successfully',
    data: { user },
  });
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await updateUserById(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'User updated successfully',
    data: { user },
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await updateUserStatusRecord(req.params.id, req.body.isActive, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'User status updated successfully',
    data: { user },
  });
});
