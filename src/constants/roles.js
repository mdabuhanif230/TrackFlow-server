export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  COMPANY_ADMIN: 'company_admin',
  BRANCH_MANAGER: 'branch_manager',
  WAREHOUSE_MANAGER: 'warehouse_manager',
  DELIVERY_AGENT: 'delivery_agent',
  BUSINESS_CUSTOMER: 'business_customer',
  NORMAL_CUSTOMER: 'normal_customer',
});

export const ALL_ROLES = Object.freeze(Object.values(ROLES));

export const SELF_REGISTER_ROLES = Object.freeze([
  ROLES.COMPANY_ADMIN,
  ROLES.BUSINESS_CUSTOMER,
  ROLES.NORMAL_CUSTOMER,
]);

export const TENANT_STAFF_ROLES = Object.freeze([
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.WAREHOUSE_MANAGER,
  ROLES.DELIVERY_AGENT,
]);
