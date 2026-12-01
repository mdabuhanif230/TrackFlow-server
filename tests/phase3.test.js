import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.model.js';
import { ROLES } from '../src/constants/roles.js';

let mongoServer;
let app;

async function registerCompanyAdmin({ name, email, companyName, phone = '+8801711000001' }) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    password: 'Password123',
    phone,
    accountType: ROLES.COMPANY_ADMIN,
    companyName,
  });
  assert.equal(res.status, 201, `Expected 201 for ${email}, got ${res.status}: ${JSON.stringify(res.body)}`);
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
    company: res.body.data.company,
  };
}

describe('TrackFlow Phase 3 — Core Business Modules & Tenant Isolation', () => {
  let tenantA;
  let tenantB;
  let superAdminToken;

  let branchAId;
  let warehouseAId;
  let customerAId;
  let agentUserAId;
  let agentAId;
  let vehicleAId;
  let maintenanceVehicleAId;
  let shipmentAId;
  let shipmentATracking;

  before(async () => {
    process.env.NODE_ENV = 'test';
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());
    app = createApp();

    tenantA = await registerCompanyAdmin({
      name: 'Alice Admin',
      email: 'alice@tenant-a.com',
      companyName: 'Alpha Logistics',
      phone: '+8801711000011',
    });

    tenantB = await registerCompanyAdmin({
      name: 'Bob Admin',
      email: 'bob@tenant-b.com',
      companyName: 'Beta Couriers',
      phone: '+8801711000022',
    });

    const superUser = await User.create({
      name: 'Platform Super Admin',
      email: 'super@trackflow.io',
      password: 'Password123',
      role: ROLES.SUPER_ADMIN,
      companyId: null,
      isEmailVerified: true,
    });
    assert.ok(superUser._id);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'super@trackflow.io',
      password: 'Password123',
    });
    assert.equal(loginRes.status, 200);
    superAdminToken = loginRes.body.data.accessToken;
  });

  after(async () => {
    await disconnectDB();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('Module 1: Super Admin creates & manages companies while Company Admin updates only own company', async () => {
    const createRes = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Gamma Express',
        email: 'ops@gamma.com',
        phone: '+8801711000033',
        currency: 'USD',
        timezone: 'UTC',
      });
    assert.equal(createRes.status, 201);
    const gammaId = createRes.body.data.company._id;

    const statusRes = await request(app)
      .patch(`/api/v1/companies/${gammaId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ subscriptionStatus: 'active', isActive: true });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.company.subscriptionStatus, 'active');

    const updateOwnRes = await request(app)
      .patch('/api/v1/companies/current')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        currency: 'BDT',
        timezone: 'Asia/Dhaka',
        address: { city: 'Dhaka', country: 'Bangladesh' },
        settings: { defaultBaseFee: 70, defaultPerKgFee: 25 },
      });
    assert.equal(updateOwnRes.status, 200);
    assert.equal(updateOwnRes.body.data.company.settings.defaultBaseFee, 70);

    // Tenant A cannot inspect Tenant B's company
    const crossCompanyRes = await request(app)
      .get(`/api/v1/companies/${tenantB.company._id}`)
      .set('Authorization', `Bearer ${tenantA.token}`);
    assert.equal(crossCompanyRes.status, 404);
  });

  it('Module 2: Branch CRUD, user assignment, status toggle, and cross-tenant isolation', async () => {
    const managerRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        name: 'Dhaka Branch Mgr',
        email: 'bm-dhaka@tenant-a.com',
        password: 'Password123',
        phone: '+8801711000044',
        role: ROLES.BRANCH_MANAGER,
      });
    assert.equal(managerRes.status, 201);
    const managerId = managerRes.body.data.user._id;

    const createRes = await request(app)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        name: 'Dhaka Central Hub',
        code: 'DHK-HQ',
        type: 'hq',
        phone: '+8801711000055',
        managerId,
        address: { city: 'Dhaka', area: 'Tejgaon', country: 'Bangladesh' },
      });
    assert.equal(createRes.status, 201);
    branchAId = createRes.body.data.branch._id;

    const listRes = await request(app)
      .get('/api/v1/branches?search=DHK')
      .set('Authorization', `Bearer ${tenantA.token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.branches.length, 1);

    // Cross-tenant read blocked
    const crossRead = await request(app)
      .get(`/api/v1/branches/${branchAId}`)
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(crossRead.status, 404);

    // Deactivate & reactivate
    const toggleRes = await request(app)
      .patch(`/api/v1/branches/${branchAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ isActive: false });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.body.data.branch.isActive, false);

    await request(app)
      .patch(`/api/v1/branches/${branchAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ isActive: true });
  });

  it('Module 3: Customer CRUD, unique customerCode per company, search, and tenant isolation', async () => {
    const createRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        customerType: 'business',
        name: 'Tariq Mahmud',
        businessName: 'UrbanMart BD',
        email: 'orders@urbanmart.bd',
        phone: '+8801711000066',
        customerCode: 'URB-001',
        defaultAddress: { city: 'Dhaka', area: 'Banani', street: 'Road 11' },
      });
    assert.equal(createRes.status, 201);
    customerAId = createRes.body.data.customer._id;

    // Duplicate customerCode in same company rejected
    const dupRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        customerType: 'individual',
        name: 'Duplicate Code',
        phone: '+8801711000067',
        customerCode: 'URB-001',
      });
    assert.equal(dupRes.status, 409);

    // Same customerCode allowed in Tenant B
    const tenantBRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tenantB.token}`)
      .send({
        customerType: 'individual',
        name: 'Beta Customer',
        phone: '+8801711000068',
        customerCode: 'URB-001',
      });
    assert.equal(tenantBRes.status, 201);

    // Search by code
    const searchRes = await request(app)
      .get('/api/v1/customers?search=URB-001')
      .set('Authorization', `Bearer ${tenantA.token}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.customers.length, 1);

    // Cross-tenant read blocked
    const crossRes = await request(app)
      .get(`/api/v1/customers/${customerAId}`)
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(crossRes.status, 404);
  });

  it('Module 5, 6, 7: Warehouse, Delivery Agent, and Vehicle management + tenant isolation', async () => {
    const whRes = await request(app)
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        name: 'Dhaka North Fulfillment',
        code: 'WH-DHK-01',
        branchId: branchAId,
        totalCapacityUnits: 5000,
        usedCapacityUnits: 500,
        address: { city: 'Dhaka', area: 'Uttara' },
      });
    assert.equal(whRes.status, 201);
    warehouseAId = whRes.body.data.warehouse._id;

    const agentUserRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        name: 'Rafiq Rider',
        email: 'rafiq@tenant-a.com',
        password: 'Password123',
        phone: '+8801711000077',
        role: ROLES.DELIVERY_AGENT,
      });
    assert.equal(agentUserRes.status, 201);
    agentUserAId = agentUserRes.body.data.user._id;

    const agentRes = await request(app)
      .post('/api/v1/delivery-agents')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        userId: agentUserAId,
        branchId: branchAId,
        employeeCode: 'AGT-101',
        licenseNumber: 'DL-998877',
      });
    assert.equal(agentRes.status, 201);
    agentAId = agentRes.body.data.agent._id;

    const vehRes = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        branchId: branchAId,
        registrationNumber: 'DHK-METRO-11-2233',
        type: 'van',
        makeModel: 'Toyota HiAce',
        capacityKg: 1200,
        assignedDriverId: agentAId,
      });
    assert.equal(vehRes.status, 201);
    vehicleAId = vehRes.body.data.vehicle._id;

    const maintVehRes = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        branchId: branchAId,
        registrationNumber: 'DHK-METRO-99-0000',
        type: 'truck',
        capacityKg: 3000,
        status: 'maintenance',
      });
    assert.equal(maintVehRes.status, 201);
    maintenanceVehicleAId = maintVehRes.body.data.vehicle._id;

    const maintLogRes = await request(app)
      .post(`/api/v1/vehicles/${maintenanceVehicleAId}/maintenance`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ description: 'Brake pad replacement', cost: 4500 });
    assert.equal(maintLogRes.status, 201);
    assert.equal(maintLogRes.body.data.vehicle.maintenanceRecords.length, 1);

    // Cross-tenant checks
    const crossWh = await request(app)
      .get(`/api/v1/warehouses/${warehouseAId}`)
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(crossWh.status, 404);

    const crossVeh = await request(app)
      .get(`/api/v1/vehicles/${vehicleAId}`)
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(crossVeh.status, 404);
  });

  it('Module 4: Shipment lifecycle, state machine, vehicle check, public tracking privacy & tenant isolation', async () => {
    const createRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({
        customerId: customerAId,
        originBranchId: branchAId,
        currentWarehouseId: warehouseAId,
        sender: {
          name: 'UrbanMart BD',
          phone: '+8801711000066',
          email: 'sender-private@urbanmart.bd',
          address: { street: 'House 10, Road 11', city: 'Dhaka', area: 'Banani' },
        },
        recipient: {
          name: 'Nusrat Jahan',
          phone: '+8801811223344',
          email: 'nusrat-private@example.com',
          address: { street: 'Flat 4B, Agrabad', city: 'Chattogram', area: 'Agrabad' },
        },
        parcel: {
          description: 'Wireless Headphones',
          weightKg: 2,
          declaredValue: 3500,
        },
        serviceType: 'express',
        paymentMode: 'cod',
        pricing: { codAmount: 3500 },
      });
    assert.equal(createRes.status, 201);
    shipmentAId = createRes.body.data.shipment._id;
    shipmentATracking = createRes.body.data.shipment.trackingNumber;
    assert.equal(createRes.body.data.shipment.status, 'Pending');
    assert.equal(createRes.body.data.events.length, 1);

    // Reject assigning maintenance vehicle
    const badAssignRes = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/assign`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ assignedVehicleId: maintenanceVehicleAId });
    assert.equal(badAssignRes.status, 409);

    // Assign valid agent & vehicle
    const goodAssignRes = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/assign`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ assignedAgentId: agentAId, assignedVehicleId: vehicleAId });
    assert.equal(goodAssignRes.status, 200);

    // Reject invalid status transition (Pending -> Delivered)
    const invalidTransition = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ status: 'Delivered' });
    assert.equal(invalidTransition.status, 400);

    // Valid transitions: Pending -> Confirmed -> Out for Delivery -> Delivered
    const confirmRes = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ status: 'Confirmed', locationLabel: 'Dhaka Central Hub' });
    assert.equal(confirmRes.status, 200);

    const outRes = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ status: 'Out for Delivery', locationLabel: 'Chattogram Agrabad Hub' });
    assert.equal(outRes.status, 200);

    const deliveredRes = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ status: 'Delivered', locationLabel: 'Agrabad, Chattogram' });
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.body.data.events.length, 4);

    // Prevent modifying delivered shipment
    const modifyDelivered = await request(app)
      .patch(`/api/v1/shipments/${shipmentAId}/status`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ status: 'Returned' });
    assert.equal(modifyDelivered.status, 409);

    // Prevent deleting branch with linked shipments/warehouses
    const deleteBranchRes = await request(app)
      .delete(`/api/v1/branches/${branchAId}`)
      .set('Authorization', `Bearer ${tenantA.token}`);
    assert.equal(deleteBranchRes.status, 409);

    // Cross-tenant shipment read blocked
    const crossShip = await request(app)
      .get(`/api/v1/shipments/${shipmentAId}`)
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(crossShip.status, 404);

    // Public tracking endpoint returns sanitized payload without PII
    const trackRes = await request(app).get(`/api/v1/tracking/${shipmentATracking}`);
    assert.equal(trackRes.status, 200);
    const tracking = trackRes.body.data.tracking;
    assert.equal(tracking.trackingNumber, shipmentATracking);
    assert.equal(tracking.status, 'Delivered');
    assert.equal(tracking.destinationCity, 'Chattogram');
    const serialized = JSON.stringify(tracking);
    assert.ok(!serialized.includes('+8801811223344'), 'Must not leak recipient phone');
    assert.ok(!serialized.includes('nusrat-private@example.com'), 'Must not leak recipient email');
    assert.ok(!serialized.includes('Flat 4B'), 'Must not leak street address');
    assert.ok(!serialized.includes('3500'), 'Must not leak COD/declared value');
  });

  it('Dashboard Overview: returns tenant-scoped operational counts', async () => {
    const overviewA = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${tenantA.token}`);
    assert.equal(overviewA.status, 200);
    assert.equal(overviewA.body.data.stats.totalShipments, 1);
    assert.equal(overviewA.body.data.stats.deliveredShipments, 1);
    assert.equal(overviewA.body.data.stats.totalBranches, 1);
    assert.equal(overviewA.body.data.stats.totalWarehouses, 1);

    const overviewB = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${tenantB.token}`);
    assert.equal(overviewB.status, 200);
    assert.equal(overviewB.body.data.stats.totalShipments, 0);
  });
});
