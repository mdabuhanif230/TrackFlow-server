import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_minimum_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_minimum_32_characters_long';

const { connectDB, disconnectDB, getDbStatus } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.model.js');
const { Company } = await import('../src/models/Company.model.js');
const { ROLES } = await import('../src/constants/roles.js');

let mongoServer;
let app;

function extractRefreshCookie(setCookieHeader = []) {
  const cookieLine = setCookieHeader.find((line) => line.startsWith('tf_refresh_token='));
  return cookieLine ? cookieLine.split(';')[0] : null;
}

describe('TrackFlow Phase 2 — Auth, RBAC & Multi-Tenant Isolation', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDB(uri);
    app = createApp();
  });

  after(async () => {
    await disconnectDB();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Company.deleteMany({})]);
  });

  it('verifies MongoDB connection and /health endpoint', async () => {
    assert.equal(getDbStatus(), 'connected');
    const res = await request(app).get('/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.database, 'connected');
  });

  it('registers a company_admin with isolated Company and HTTP-only refresh cookie', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      accountType: 'company_admin',
      name: 'Tariqul Islam',
      email: 'tariq@bengalexpress.com',
      phone: '+8801711000001',
      companyName: 'Bengal Express Logistics',
      companyCode: 'BEL',
      password: 'Password1',
      confirmPassword: 'Password1',
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.user.role, ROLES.COMPANY_ADMIN);
    assert.equal(res.body.data.user.password, undefined);
    assert.equal(res.body.data.company.code, 'BEL');

    const cookie = extractRefreshCookie(res.headers['set-cookie']);
    assert.ok(cookie, 'Expected HTTP-only tf_refresh_token cookie');
    assert.ok(res.headers['set-cookie'][0].includes('HttpOnly'));
  });

  it('rejects duplicate email registration with 409', async () => {
    const payload = {
      accountType: 'normal_customer',
      name: 'Nusrat Jahan',
      email: 'nusrat@example.com',
      phone: '+8801711000002',
      password: 'Password1',
      confirmPassword: 'Password1',
    };

    const first = await request(app).post('/api/v1/auth/register').send(payload);
    assert.equal(first.status, 201);

    const second = await request(app).post('/api/v1/auth/register').send(payload);
    assert.equal(second.status, 409);
    assert.equal(second.body.success, false);
  });

  it('logs in successfully and rejects invalid password', async () => {
    await request(app).post('/api/v1/auth/register').send({
      accountType: 'normal_customer',
      name: 'Farhana Rahman',
      email: 'farhana@example.com',
      phone: '+8801711000003',
      password: 'Password1',
    });

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'farhana@example.com',
      password: 'WrongPassword1',
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.body.success, false);

    const goodLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'farhana@example.com',
      password: 'Password1',
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.body.success, true);
    assert.ok(goodLogin.body.data.accessToken);
  });

  it('protects /api/v1/auth/me and rejects expired tokens', async () => {
    const unauth = await request(app).get('/api/v1/auth/me');
    assert.equal(unauth.status, 401);

    const reg = await request(app).post('/api/v1/auth/register').send({
      accountType: 'normal_customer',
      name: 'Tanvir Ahmed',
      email: 'tanvir@example.com',
      phone: '+8801711000004',
      password: 'Password1',
    });

    const validMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`);
    assert.equal(validMe.status, 200);
    assert.equal(validMe.body.data.user.email, 'tanvir@example.com');

    const expiredToken = jwt.sign(
      { sub: reg.body.data.user._id, role: ROLES.NORMAL_CUSTOMER },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: '-10s', issuer: 'trackflow-api' }
    );

    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    assert.equal(expiredRes.status, 401);
  });

  it('rotates refresh tokens and revokes all sessions on token reuse', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      accountType: 'normal_customer',
      name: 'Session User',
      email: 'session@example.com',
      phone: '+8801711000005',
      password: 'Password1',
    });

    const firstCookie = extractRefreshCookie(reg.headers['set-cookie']);
    assert.ok(firstCookie);

    // Valid refresh rotates cookie
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [firstCookie]);
    assert.equal(refreshRes.status, 200);
    const secondCookie = extractRefreshCookie(refreshRes.headers['set-cookie']);
    assert.ok(secondCookie);
    assert.notEqual(secondCookie, firstCookie);

    // Reusing the old (already rotated) cookie must trigger reuse detection & revoke all sessions
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [firstCookie]);
    assert.equal(reuseRes.status, 401);

    // Now even the second cookie must be invalidated
    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [secondCookie]);
    assert.equal(afterRevoke.status, 401);
  });

  it('logs out and invalidates the refresh session', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      accountType: 'normal_customer',
      name: 'Logout User',
      email: 'logout@example.com',
      phone: '+8801711000006',
      password: 'Password1',
    });

    const cookie = extractRefreshCookie(reg.headers['set-cookie']);
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
      .set('Cookie', [cookie]);

    assert.equal(logoutRes.status, 200);

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [cookie]);
    assert.equal(refreshAfterLogout.status, 401);
  });

  it('supports email verification, forgot/reset password, and change password', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      accountType: 'normal_customer',
      name: 'Reset User',
      email: 'reset@example.com',
      phone: '+8801711000007',
      password: 'Password1',
    });

    const verifyToken = reg.body.data.devVerificationToken;
    assert.ok(verifyToken);

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.user.isEmailVerified, true);

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset@example.com' });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.body.data.devResetToken;
    assert.ok(resetToken);

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, password: 'NewPassword2' });
    assert.equal(resetRes.status, 200);

    const loginNew = await request(app).post('/api/v1/auth/login').send({
      email: 'reset@example.com',
      password: 'NewPassword2',
    });
    assert.equal(loginNew.status, 200);

    const changeRes = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${loginNew.body.data.accessToken}`)
      .send({ currentPassword: 'NewPassword2', newPassword: 'FinalPassword3' });
    assert.equal(changeRes.status, 200);
  });

  it('enforces RBAC and strict cross-tenant isolation', async () => {
    const tenantA = await request(app).post('/api/v1/auth/register').send({
      accountType: 'company_admin',
      name: 'Admin A',
      email: 'admina@companya.com',
      phone: '+8801711000010',
      companyName: 'Alpha Courier',
      companyCode: 'ALP',
      password: 'Password1',
    });

    const tenantB = await request(app).post('/api/v1/auth/register').send({
      accountType: 'company_admin',
      name: 'Admin B',
      email: 'adminb@companyb.com',
      phone: '+8801711000011',
      companyName: 'Beta Logistics',
      companyCode: 'BET',
      password: 'Password1',
    });

    const companyAId = tenantA.body.data.company._id;
    const companyBId = tenantB.body.data.company._id;

    // Tenant A can access own company
    const ownRes = await request(app)
      .get('/api/v1/companies/current')
      .set('Authorization', `Bearer ${tenantA.body.data.accessToken}`);
    assert.equal(ownRes.status, 200);
    assert.equal(ownRes.body.data.company._id, companyAId);

    // Tenant A cannot access Tenant B's company by ID (404 to prevent enumeration)
    const crossTenantRes = await request(app)
      .get(`/api/v1/companies/${companyBId}`)
      .set('Authorization', `Bearer ${tenantA.body.data.accessToken}`);
    assert.equal(crossTenantRes.status, 404);

    // Tenant A cannot list all companies (super_admin only -> 403)
    const adminOnlyRes = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', `Bearer ${tenantA.body.data.accessToken}`);
    assert.equal(adminOnlyRes.status, 403);

    // Super Admin can list all companies
    const superAdmin = await User.create({
      name: 'Platform Super Admin',
      email: 'super@trackflow.app',
      password: 'SuperPassword1',
      role: ROLES.SUPER_ADMIN,
      companyId: null,
    });
    const superLogin = await request(app).post('/api/v1/auth/login').send({
      email: superAdmin.email,
      password: 'SuperPassword1',
    });
    assert.equal(superLogin.status, 200);

    const listRes = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', `Bearer ${superLogin.body.data.accessToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.companies.length, 2);
  });

  it('enforces Zod input validation and blocks self-registration as super_admin', async () => {
    const invalidRole = await request(app).post('/api/v1/auth/register').send({
      accountType: 'super_admin',
      name: 'Attacker',
      email: 'attacker@example.com',
      password: 'Password1',
    });
    assert.equal(invalidRole.status, 400);
    assert.equal(invalidRole.body.success, false);
    assert.ok(Array.isArray(invalidRole.body.errors));

    const nosqlProbe = await request(app).post('/api/v1/auth/login').send({
      email: { $gt: '' },
      password: 'Password1',
    });
    assert.equal(nosqlProbe.status, 400);
  });
});
