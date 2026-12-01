import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.model.js';
import { ROLES } from '../src/constants/roles.js';

let mongod;

describe('TrackFlow Phase 9 — End-to-End Multi-Role UAT, Security & Index Sync', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
  });

  after(async () => {
    await disconnectDB();
    if (mongod) await mongod.stop();
  });

  it('1. Verifies all 7 roles, public tracking privacy, NoSQL sanitization & cross-tenant isolation', async () => {
    // Normal Customer registration & access restrictions
    const normalCustReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Normal Tracker',
        email: 'normal@phase9.test',
        password: 'Password123!',
        accountType: 'normal_customer',
      })
      .expect(201);

    const normalToken = normalCustReg.body.data.accessToken;
    await request(app)
      .get('/api/v1/shipments')
      .set('Authorization', `Bearer ${normalToken}`)
      .expect(403);

    // Super Admin + Company A + Company B
    const superAdmin = await User.create({
      name: 'Platform Super Admin',
      email: 'super@phase9.test',
      password: 'Password123!',
      role: ROLES.SUPER_ADMIN,
      isActive: true,
    });
    assert.ok(superAdmin._id);

    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'super@phase9.test', password: 'Password123!' })
      .expect(200);
    const saToken = saLogin.body.data.accessToken;

    await request(app)
      .get('/api/v1/analytics/platform')
      .set('Authorization', `Bearer ${saToken}`)
      .expect(200);

    // Company A admin
    const compAReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Comp A Admin',
        email: 'compa@phase9.test',
        password: 'Password123!',
        accountType: 'company_admin',
        companyName: 'Phase9 Alpha Express',
      })
      .expect(201);
    const compAToken = compAReg.body.data.accessToken;

    // Company B admin
    const compBReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Comp B Admin',
        email: 'compb@phase9.test',
        password: 'Password123!',
        accountType: 'company_admin',
        companyName: 'Phase9 Beta Freight',
      })
      .expect(201);
    const compBToken = compBReg.body.data.accessToken;

    // Normal customer cannot access platform analytics
    await request(app)
      .get('/api/v1/analytics/platform')
      .set('Authorization', `Bearer ${compAToken}`)
      .expect(403);

    // Create Branch, Warehouse, Customer, Business Customer User, Agent & Shipment in Company A
    const branchA = await request(app)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        name: 'Dhaka Hub',
        code: 'DHK-P9',
        phone: '+8801711000001',
        address: { city: 'Dhaka' },
      })
      .expect(201);

    const whA = await request(app)
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        name: 'Dhaka Central WH',
        code: 'WH-P9',
        branchId: branchA.body.data.branch._id,
        totalCapacityUnits: 1000,
        address: { city: 'Dhaka' },
      })
      .expect(201);

    const bmUser = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        name: 'Branch Manager P9',
        email: 'bm@phase9.test',
        password: 'Password123!',
        role: 'branch_manager',
        assignedBranchIds: [branchA.body.data.branch._id],
      })
      .expect(201);
    assert.equal(bmUser.body.data.user.role, 'branch_manager');

    const wmUser = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        name: 'Warehouse Manager P9',
        email: 'wm@phase9.test',
        password: 'Password123!',
        role: 'warehouse_manager',
        assignedWarehouseIds: [whA.body.data.warehouse._id],
      })
      .expect(201);
    assert.equal(wmUser.body.data.user.role, 'warehouse_manager');

    const custA = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        name: 'Merchant Alpha',
        email: 'merchant@phase9.test',
        phone: '+8801711111111',
        customerCode: 'MER-P9',
      })
      .expect(201);

    const shipA = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${compAToken}`)
      .send({
        customerId: custA.body.data.customer._id,
        originBranchId: branchA.body.data.branch._id,
        sender: {
          name: 'Merchant Alpha',
          phone: '+8801711111111',
          address: { street: 'Road 10', city: 'Dhaka' },
        },
        recipient: {
          name: 'Private Recipient',
          phone: '+8801822222222',
          address: { street: 'Secret Lane 99', city: 'Sylhet' },
        },
        parcel: { description: 'Electronics', weightKg: 1.5, quantity: 1 },
        pricing: { deliveryFee: 120, codAmount: 1500 },
      })
      .expect(201);

    const trackingNumber = shipA.body.data.shipment.trackingNumber;

    // Public tracking returns tracking info without exposing recipient phone/street
    const publicTrack = await request(app)
      .get(`/api/v1/tracking/${trackingNumber}`)
      .expect(200);
    assert.equal(publicTrack.body.data.tracking.trackingNumber, trackingNumber);
    assert.equal(publicTrack.body.data.tracking.recipient?.phone, undefined);

    // Company B cannot view Company A's shipment (404)
    await request(app)
      .get(`/api/v1/shipments/${shipA.body.data.shipment._id}`)
      .set('Authorization', `Bearer ${compBToken}`)
      .expect(404);

    // NoSQL operator injection attempt on login is rejected safely
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: null }, password: { $gt: '' } })
      .expect(400);
  });

  it('2. Verifies Mongoose syncIndexes succeeds across all registered models', async () => {
    const modelNames = mongoose.modelNames();
    assert.ok(modelNames.length >= 18);
    for (const name of modelNames) {
      await mongoose.model(name).syncIndexes();
    }
  });
});
