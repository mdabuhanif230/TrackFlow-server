import { ROLES } from './roles.js';

export const SHIPMENT_STATUSES = Object.freeze([
  'Pending',
  'Confirmed',
  'Picked Up',
  'At Warehouse',
  'Processing',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Failed',
  'Returned',
  'Cancelled',
]);

export const TERMINAL_SHIPMENT_STATUSES = Object.freeze(['Delivered', 'Returned', 'Cancelled']);

export const SHIPMENT_TRANSITIONS = Object.freeze({
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Picked Up', 'Out for Delivery', 'Cancelled'],
  'Picked Up': ['At Warehouse', 'In Transit', 'Out for Delivery', 'Returned'],
  'At Warehouse': ['Processing', 'In Transit', 'Returned'],
  Processing: ['In Transit', 'Out for Delivery', 'Returned'],
  'In Transit': ['At Warehouse', 'Out for Delivery', 'Failed', 'Returned'],
  'Out for Delivery': ['Delivered', 'Failed'],
  Failed: ['Out for Delivery', 'Returned'],
  Delivered: [],
  Returned: [],
  Cancelled: [],
});

export const TRANSITION_ALLOWED_ROLES = Object.freeze({
  Confirmed: [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
  'Picked Up': [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.DELIVERY_AGENT],
  'At Warehouse': [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.WAREHOUSE_MANAGER],
  Processing: [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.WAREHOUSE_MANAGER],
  'In Transit': [
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER,
    ROLES.DELIVERY_AGENT,
  ],
  'Out for Delivery': [
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.DELIVERY_AGENT,
  ],
  Delivered: [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.DELIVERY_AGENT],
  Failed: [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.DELIVERY_AGENT],
  Returned: [
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER,
  ],
  Cancelled: [
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.BUSINESS_CUSTOMER,
  ],
});

export function isValidStatusTransition(currentStatus, nextStatus) {
  const allowed = SHIPMENT_TRANSITIONS[currentStatus] || [];
  return allowed.includes(nextStatus);
}

export function canRoleTransitionTo(role, nextStatus) {
  const allowedRoles = TRANSITION_ALLOWED_ROLES[nextStatus] || [];
  return allowedRoles.includes(role);
}
