import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { loadEnv } from '../src/config/env.js';
import { User } from '../src/models/User.model.js';
import {
  getCachedValue,
  invalidateCachePrefix,
  setCachedValue,
} from '../src/utils/cache.js';

let mongod;

describe('TrackFlow Phase 8 — Security Hardening, Health, Lockout & Upload Protection', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
  });

  after(async () => {
    await disconnectDB();
    if (mongod) await mongod.stop();
  });

  it('1. Health, liveness, readiness, correlation IDs, and security headers', async () => {
    const live = await request(app).get('/health/live').expect(200);
    assert.equal(live.body.data.status, 'alive');
    assert.ok(live.headers['x-request-id']);
    assert.equal(live.headers['x-powered-by'], undefined);
    assert.equal(live.headers['x-content-type-options'], 'nosniff');

    const ready = await request(app)
      .get('/health/ready')
      .set('X-Request-Id', 'trace-phase8-check-01')
      .expect(200);
    assert.equal(ready.body.data.status, 'ready');
    assert.equal(ready.headers['x-request-id'], 'trace-phase8-check-01');

    // Safe TTL cache check
    setCachedValue('plans:test', [{ code: 'FREE' }], 5000);
    assert.deepEqual(getCachedValue('plans:test'), [{ code: 'FREE' }]);
    invalidateCachePrefix('plans:');
    assert.equal(getCachedValue('plans:test'), null);
  });

  it('2. Production environment validation enforces Mongo URI, secret length & secure cross-site cookies', () => {
    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: 'production',
          MONGODB_URI: '',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          JWT_REFRESH_SECRET: 'b'.repeat(32),
        }),
      /MONGODB_URI is required/i
    );

    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@myprod.example.net/trackflow',
          JWT_ACCESS_SECRET: 'short_secret_16chr',
          JWT_REFRESH_SECRET: 'b'.repeat(32),
        }),
      /at least 32 characters/i
    );

    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@myprod.example.net/trackflow',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          JWT_REFRESH_SECRET: 'b'.repeat(32),
          COOKIE_SAME_SITE: 'none',
          COOKIE_SECURE: 'false',
        }),
      /COOKIE_SECURE must be true/i
    );
  });

  it('3. Account lockout triggers after repeated failed logins and rejects spoofed POD file signatures', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Sec Admin',
        email: 'secadmin@phase8.test',
        password: 'Password123!',
        accountType: 'company_admin',
        companyName: 'Phase8 Logistics',
      })
      .expect(201);

    const token = reg.body.data.accessToken;

    // 5 failed login attempts lock the account
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'secadmin@phase8.test', password: 'WrongPassword!' })
        .expect(401);
    }

    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'secadmin@phase8.test', password: 'Password123!' })
      .expect(423);
    assert.match(locked.body.message, /locked/i);

    // Unlock user for POD upload signature test
    await User.updateOne({ email: 'secadmin@phase8.test' }, { failedLoginAttempts: 0, lockUntil: null });

    // Create customer & shipment to test POD magic-byte validation
    const cust = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Receiver Test',
        email: 'recv@phase8.test',
        phone: '+8801700000088',
        customerCode: 'P8-CUST-1',
      })
      .expect(201);

    const ship = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId: cust.body.data.customer._id,
        sender: {
          name: 'Sender',
          phone: '+8801700000001',
          address: { street: 'Road 1', city: 'Dhaka' },
        },
        recipient: {
          name: 'Receiver',
          phone: '+8801700000002',
          address: { street: 'Road 2', city: 'Chattogram' },
        },
        parcel: { description: 'Box', weightKg: 1, quantity: 1 },
        pricing: { deliveryFee: 100, codAmount: 0 },
      })
      .expect(201);

    const shipmentId = ship.body.data.shipment._id;
    await request(app)
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'Confirmed' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'Picked Up' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'In Transit' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/shipments/${shipmentId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'Out for Delivery' })
      .expect(200);

    // Spoofed plain text disguised as PNG data URL must be rejected
    const fakePng = Buffer.from('NOT_A_REAL_PNG_FILE').toString('base64');
    const spoofRes = await request(app)
      .post(`/api/v1/deliveries/${shipmentId}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientName: 'Receiver',
        photoDataUrl: `data:image/png;base64,${fakePng}`,
      })
      .expect(400);
    assert.match(spoofRes.body.message, /signature/i);

    assert.equal(mongoose.connection.readyState, 1);
  });
});
