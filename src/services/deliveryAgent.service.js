import crypto from 'crypto';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { User } from '../models/User.model.js';
import { Branch } from '../models/Branch.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ACTIVE_TRIP_STATUSES, DeliveryTrip } from '../models/DeliveryTrip.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';
import { assertUsageLimit } from './subscription.service.js';
import { emitToCompany } from './realtime.service.js';

async function generateEmployeeCode(companyId) {
  for (let i = 0; i < 10; i += 1) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const candidate = `AGT-${suffix}`;
    if (!(await DeliveryAgent.exists({ companyId, employeeCode: candidate }))) {
      return candidate;
    }
  }
  return `AGT-${Date.now().toString(36).toUpperCase()}`;
}

async function validateAgentRefs(companyId, { userId, branchId, vehicleId }) {
  if (userId) {
    const user = await User.findOne({ _id: userId, companyId, isActive: true });
    if (!user) {
      throw new AppError('User account not found or inactive in this company', 404, [], 'INVALID_USER');
    }
  }

  if (branchId) {
    const branch = await Branch.findOne({ _id: branchId, companyId });
    if (!branch) {
      throw new AppError('Branch not found in this company', 404, [], 'INVALID_BRANCH');
    }
  }

  if (vehicleId) {
    const vehicle = await Vehicle.findOne({ _id: vehicleId, companyId });
    if (!vehicle) {
      throw new AppError('Vehicle not found in this company', 404, [], 'INVALID_VEHICLE');
    }
    if (!vehicle.isActive || vehicle.status === 'maintenance' || vehicle.status === 'inactive') {
      throw new AppError('Vehicle is unavailable for assignment', 409, [], 'VEHICLE_UNAVAILABLE');
    }
  }
}

export async function listDeliveryAgents(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'employeeCode', 'availabilityStatus'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    filter.userId = req.user._id;
  }

  if (query.availabilityStatus) filter.availabilityStatus = query.availabilityStatus;
  if (query.branchId) filter.branchId = query.branchId;
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    const matchingUsers = await User.find({
      companyId: req.tenantId || { $ne: null },
      $or: [{ name: searchRegex }, { email: searchRegex }, { phone: searchRegex }],
    }).distinct('_id');

    filter.$or = [
      { employeeCode: searchRegex },
      { phone: searchRegex },
      { licenseNumber: searchRegex },
      { userId: { $in: matchingUsers } },
    ];
  }

  const [agents, total] = await Promise.all([
    DeliveryAgent.find(filter)
      .populate('userId', 'name email phone role isActive')
      .populate('branchId', 'name code')
      .populate('vehicleId', 'registrationNumber type makeModel status')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    DeliveryAgent.countDocuments(filter),
  ]);

  return {
    agents: agents.map((a) => a.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getDeliveryAgentById(agentId, req) {
  const agent = await DeliveryAgent.findById(agentId)
    .populate('userId', 'name email phone role isActive')
    .populate('branchId', 'name code')
    .populate('vehicleId', 'registrationNumber type makeModel status');

  if (!agent) {
    throw new AppError('Delivery agent not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(agent.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(agent.branchId._id || agent.branchId, req);
  } else if (
    req.user.role === ROLES.DELIVERY_AGENT &&
    String(agent.userId._id || agent.userId) !== String(req.user._id)
  ) {
    throw new AppError('Access denied for this agent profile', 403, [], 'FORBIDDEN');
  }

  const [assignedShipments, tripHistory] = await Promise.all([
    Shipment.find({
      companyId: agent.companyId,
      assignedAgentId: agent._id,
    })
      .select(
        'trackingNumber status serviceType recipient.name recipient.address.city parcel.weightKg pricing.codAmount deliveryAttemptCount failureReason deliveredAt createdAt'
      )
      .sort({ createdAt: -1 })
      .limit(40),
    DeliveryTrip.find({
      companyId: agent.companyId,
      deliveryAgentId: agent._id,
    })
      .select('tripReference status totalWeightKg shipmentIds startedAt completedAt createdAt')
      .sort({ createdAt: -1 })
      .limit(20),
  ]);

  const shipmentJson = assignedShipments.map((s) => s.toJSON());
  const activeTasks = shipmentJson.filter(
    (s) => !['Delivered', 'Returned', 'Cancelled', 'Failed'].includes(s.status)
  );
  const completedTasks = shipmentJson.filter((s) => s.status === 'Delivered');
  const failedTasks = shipmentJson.filter((s) => s.status === 'Failed' || s.status === 'Returned');

  const totalDeliveries = Number(agent.metrics?.totalDeliveries || 0);
  const successfulDeliveries = Number(agent.metrics?.successfulDeliveries || 0);
  const failedDeliveries = Number(agent.metrics?.failedDeliveries || 0);
  const successRate =
    totalDeliveries > 0 ? Math.round((successfulDeliveries / totalDeliveries) * 100) : 0;

  return {
    agent: agent.toJSON(),
    assignedShipments: shipmentJson,
    activeTasks,
    completedTasks,
    failedTasks,
    tripHistory: tripHistory.map((t) => t.toJSON()),
    performance: {
      totalDeliveries,
      successfulDeliveries,
      failedDeliveries,
      successRate,
      codCashInHand: Number(agent.metrics?.codCashInHand || 0),
    },
  };
}

export async function createDeliveryAgent(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  await assertUsageLimit(companyId, 'deliveryAgents');

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(payload.branchId, req);
  }

  await validateAgentRefs(companyId, payload);

  const duplicateUser = await DeliveryAgent.exists({ companyId, userId: payload.userId });
  if (duplicateUser) {
    throw new AppError(
      'This user already has a delivery agent profile in this company',
      409,
      [],
      'DUPLICATE_AGENT_USER'
    );
  }

  const employeeCode = payload.employeeCode
    ? payload.employeeCode.toUpperCase()
    : await generateEmployeeCode(companyId);

  const duplicateCode = await DeliveryAgent.exists({ companyId, employeeCode });
  if (duplicateCode) {
    throw new AppError('Employee code already exists in this company', 409, [], 'DUPLICATE_EMPLOYEE_CODE');
  }

  const user = await User.findById(payload.userId).select('phone');

  const agent = await DeliveryAgent.create({
    ...payload,
    companyId,
    employeeCode,
    phone: payload.phone || user?.phone || '',
  });

  if (payload.vehicleId) {
    await Vehicle.updateOne(
      { _id: payload.vehicleId, companyId },
      { $set: { assignedDriverId: agent._id } }
    );
  }

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'delivery_agent.create',
    resourceType: 'DeliveryAgent',
    resourceId: agent._id,
    req,
    metadata: { employeeCode: agent.employeeCode, branchId: agent.branchId },
  });

  return getDeliveryAgentById(agent._id, req);
}

export async function updateDeliveryAgent(agentId, updates, req) {
  const agent = await DeliveryAgent.findById(agentId);
  if (!agent) {
    throw new AppError('Delivery agent not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(agent.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(agent.branchId, req);
    if (updates.branchId) assertBranchAccess(updates.branchId, req);
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    if (String(agent.userId) !== String(req.user._id)) {
      throw new AppError('Access denied for this agent profile', 403, [], 'FORBIDDEN');
    }
    const allowedSelfFields = new Set(['availabilityStatus', 'locationSharingEnabled', 'phone']);
    for (const key of Object.keys(updates)) {
      if (!allowedSelfFields.has(key)) {
        throw new AppError(`Agents cannot update '${key}'`, 403, [], 'FORBIDDEN');
      }
    }
  }

  await validateAgentRefs(agent.companyId, updates);

  if (
    (updates.vehicleId !== undefined && String(updates.vehicleId || '') !== String(agent.vehicleId || '')) ||
    (updates.branchId !== undefined && String(updates.branchId) !== String(agent.branchId))
  ) {
    const activeTrip = await DeliveryTrip.exists({
      companyId: agent.companyId,
      deliveryAgentId: agent._id,
      status: { $in: ACTIVE_TRIP_STATUSES },
    });
    if (activeTrip) {
      throw new AppError(
        'Cannot reassign vehicle or branch while agent has an active delivery trip',
        409,
        [],
        'AGENT_CONFLICT'
      );
    }
  }

  const prevVehicleId = agent.vehicleId ? String(agent.vehicleId) : null;
  const prevBranchId = agent.branchId ? String(agent.branchId) : null;
  const prevAvailability = agent.availabilityStatus;

  Object.assign(agent, updates);

  if (
    (updates.vehicleId !== undefined && String(updates.vehicleId || '') !== prevVehicleId) ||
    (updates.branchId !== undefined && String(updates.branchId) !== prevBranchId)
  ) {
    agent.assignmentHistory.unshift({
      vehicleId: agent.vehicleId || null,
      branchId: agent.branchId || null,
      assignedAt: new Date(),
      assignedBy: req.user._id,
      notes: 'Agent assignment updated',
    });
  }

  await agent.save();

  if (agent.availabilityStatus !== prevAvailability) {
    const availPayload = {
      agentId: String(agent._id),
      userId: String(agent.userId),
      previousStatus: prevAvailability,
      availabilityStatus: agent.availabilityStatus,
      updatedAt: new Date().toISOString(),
    };
    emitToCompany(agent.companyId, 'agent:availability_updated', availPayload);
    emitToCompany(agent.companyId, 'delivery:agent_updated', availPayload);
  }

  if (updates.vehicleId !== undefined) {
    await Vehicle.updateMany(
      { companyId: agent.companyId, assignedDriverId: agent._id, _id: { $ne: updates.vehicleId } },
      { $set: { assignedDriverId: null } }
    );
    if (updates.vehicleId) {
      await Vehicle.updateOne(
        { _id: updates.vehicleId, companyId: agent.companyId },
        { $set: { assignedDriverId: agent._id } }
      );
    }
  }

  await recordActivity({
    companyId: agent.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'delivery_agent.update',
    resourceType: 'DeliveryAgent',
    resourceId: agent._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getDeliveryAgentById(agent._id, req);
}

export async function updateDeliveryAgentStatus(agentId, payload, req) {
  const agent = await DeliveryAgent.findById(agentId);
  if (!agent) {
    throw new AppError('Delivery agent not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(agent.companyId, req);

  const prevAvailability = agent.availabilityStatus;

  if (payload.isActive !== undefined) agent.isActive = payload.isActive;
  if (payload.availabilityStatus !== undefined) {
    if (['off_duty', 'suspended'].includes(payload.availabilityStatus)) {
      const activeTrip = await DeliveryTrip.exists({
        companyId: agent.companyId,
        deliveryAgentId: agent._id,
        status: { $in: ['Started', 'In Progress'] },
      });
      if (activeTrip) {
        throw new AppError(
          'Cannot set agent off_duty or suspended while on an active trip',
          409,
          [],
          'AGENT_ON_ACTIVE_TRIP'
        );
      }
    }
    agent.availabilityStatus = payload.availabilityStatus;
  }
  await agent.save();

  const availPayload = {
    agentId: String(agent._id),
    userId: String(agent.userId),
    previousStatus: prevAvailability,
    availabilityStatus: agent.availabilityStatus,
    isActive: agent.isActive,
    updatedAt: new Date().toISOString(),
  };
  emitToCompany(agent.companyId, 'agent:availability_updated', availPayload);
  emitToCompany(agent.companyId, 'delivery:agent_updated', availPayload);

  await recordActivity({
    companyId: agent.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'delivery_agent.status_update',
    resourceType: 'DeliveryAgent',
    resourceId: agent._id,
    req,
    metadata: payload,
  });

  return getDeliveryAgentById(agent._id, req);
}
