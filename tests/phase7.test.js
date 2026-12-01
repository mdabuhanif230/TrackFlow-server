import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'phase7_test_access_secret_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'phase7_test_refresh_secret_32_characters_long';

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { User } = await import('../src/models/User.model.js');
const { ROLES } = await import('../src/constants/roles.js');
const { sendTemplatedEmail } = await import('../src/services/email.service.js');

const app = createApp();
let mongoServer;

async function registerCompanyAdmin(agent, payload) {
  const res = await agent.post('/api/v1/auth/register').send({
    name: payload.name,
    email: payload.email,
    password: payload.password,
    phone: '+8801711000001',
    accountType: 'company_admin',
    companyName: payload.companyName,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
    company: res.body.data.company,
  };
}

test.describe('TrackFlow Phase 7 — SaaS Subscriptions, Usage Limits, Analytics & Notifications', () => {
  const alphaAgent = request.agent(app);
  const betaAgent = request.agent(app);

  let superAdminToken;
  let alphaAdmin;
  let betaAdmin;
  let tightPlan;
  let branchA;
  let branchB;
  let branchManagerToken;

  test.before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    await User.create({
      name: 'Platform Super Admin P7',
      email: 'super.p7@trackflow.io',
      password: 'Password123',
      role: ROLES.SUPER_ADMIN,
      companyId: null,
      isEmailVerified: true,
    });
    const superLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'super.p7@trackflow.io',
      password: 'Password123',
    });
    assert.equal(superLogin.status, 200);
    superAdminToken = superLogin.body.data.accessToken;

    alphaAdmin = await registerCompanyAdmin(alphaAgent, {
      name: 'Alpha P7 Admin',
      email: 'alpha.p7@example.com',
      password: 'Password123',
      companyName: 'Alpha SaaS P7',
    });

    betaAdmin = await registerCompanyAdmin(betaAgent, {
      name: 'Beta P7 Admin',
      email: 'beta.p7@example.com',
      password: 'Password123',
      companyName: 'Beta SaaS P7',
    });

    // Create 2 branches in Alpha
    const bARes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Branch A',
        code: 'BRA-01',
        type: 'hq',
        phone: '+8801711000011',
        address: { city: 'Dhaka', country: 'Bangladesh' },
      });
    assert.equal(bARes.status, 201);
    branchA = bARes.body.data.branch;

    const bBRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Branch B',
        code: 'BRB-02',
        type: 'hub',
        phone: '+8801711000022',
        address: { city: 'Chattogram', country: 'Bangladesh' },
      });
    assert.equal(bBRes.status, 201);
    branchB = bBRes.body.data.branch;

    // Create Branch Manager scoped ONLY to branchA
    const bmUserRes = await alphaAgent
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'BM Alpha',
        email: 'bm.p7@example.com',
        password: 'Password123',
        phone: '+8801711000033',
        role: ROLES.BRANCH_MANAGER,
        assignedBranchIds: [branchA._id],
      });
    assert.equal(bmUserRes.status, 201);

    const bmLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bm.p7@example.com',
      password: 'Password123',
    });
    assert.equal(bmLogin.status, 200);
    branchManagerToken = bmLogin.body.data.accessToken;
  });

  test.after(async () => {
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Subscription plans, Super Admin governance, billing integration & usage limits', async () => {
    // Company admin cannot create global plans (403)
    const deniedPlanRes = await alphaAgent
      .post('/api/v1/subscriptions/plans')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ code: 'HACK', name: 'Hack Plan' });
    assert.equal(deniedPlanRes.status, 403);

    // Super admin creates a tight plan (maxBranches: 2)
    const createPlanRes = await request(app)
      .post('/api/v1/subscriptions/plans')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        code: 'MICRO_TEST',
        name: 'Micro Test',
        monthlyPrice: 500,
        yearlyPrice: 5000,
        limits: {
          maxUsers: 10,
          maxBranches: 2,
          maxWarehouses: 2,
          maxMonthlyShipments: 10,
          maxDeliveryAgents: 5,
          maxVehicles: 5,
        },
      });
    assert.equal(createPlanRes.status, 201);
    tightPlan = createPlanRes.body.data.plan;

    // Super admin assigns MICRO_TEST to Alpha -> creates real billing Invoice + Payment
    const assignRes = await request(app)
      .patch(`/api/v1/subscriptions/admin/companies/${alphaAdmin.company._id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ planCode: tightPlan.code, billingCycle: 'monthly' });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.data.subscription.planCode, 'MICRO_TEST');
    assert.equal(assignRes.body.data.subscription.billingRecords.length, 1);
    assert.equal(assignRes.body.data.usage.branches.limitReached, true);

    // Alpha already has 2 branches -> creating a 3rd branch is blocked (403 USAGE_LIMIT_REACHED)
    const limitBlockRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Branch C Blocked',
        code: 'BRC-03',
        type: 'hub',
        phone: '+8801711000044',
        address: { city: 'Sylhet', country: 'Bangladesh' },
      });
    assert.equal(limitBlockRes.status, 403);
    assert.match(limitBlockRes.body.message, /limit reached/i);

    // Alpha upgrades to PROFESSIONAL -> quota expands and Branch C succeeds
    const upgradeRes = await alphaAgent
      .post('/api/v1/subscriptions/current/change')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ planCode: 'PROFESSIONAL', billingCycle: 'yearly' });
    assert.equal(upgradeRes.status, 200);
    assert.equal(upgradeRes.body.data.subscription.planCode, 'PROFESSIONAL');
    assert.equal(upgradeRes.body.data.subscription.billingRecords.length, 2);

    const branchCRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Branch C Allowed',
        code: 'BRC-03',
        type: 'hub',
        phone: '+8801711000044',
        address: { city: 'Sylhet', country: 'Bangladesh' },
      });
    assert.equal(branchCRes.status, 201);

    // Super Admin overview reflects real MRR & active subscriptions
    const adminOverviewRes = await request(app)
      .get('/api/v1/subscriptions/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(adminOverviewRes.status, 200);
    assert.ok(adminOverviewRes.body.data.overview.activeCount >= 1);
    assert.ok(adminOverviewRes.body.data.overview.mrr > 0);

    // Cancel Beta's subscription -> Beta cannot create new branches (403 SUBSCRIPTION_INACTIVE)
    const cancelBetaRes = await betaAgent
      .post('/api/v1/subscriptions/current/cancel')
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({ reason: 'Testing cancellation' });
    assert.equal(cancelBetaRes.status, 200);
    assert.equal(cancelBetaRes.body.data.subscription.status, 'Cancelled');

    const betaBlockedRes = await betaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({
        name: 'Beta Blocked',
        code: 'BB-01',
        type: 'hq',
        phone: '+8801711000055',
        address: { city: 'Dhaka', country: 'Bangladesh' },
      });
    assert.equal(betaBlockedRes.status, 403);
  });

  test('2. Advanced Analytics, filter permissions, Notification Preferences & Email deduplication', async () => {
    // All 5 analytics endpoints return 200 for Alpha Admin
    for (const ep of ['shipments', 'deliveries', 'warehouses', 'financial', 'fleet']) {
      const res = await alphaAgent
        .get(`/api/v1/analytics/${ep}?preset=last_30_days`)
        .set('Authorization', `Bearer ${alphaAdmin.token}`);
      assert.equal(res.status, 200, `${ep} failed: ${JSON.stringify(res.body)}`);
    }

    // Branch manager CANNOT filter analytics by unassigned branchB (403)
    const bmDeniedRes = await request(app)
      .get(`/api/v1/analytics/shipments?branchId=${branchB._id}`)
      .set('Authorization', `Bearer ${branchManagerToken}`);
    assert.equal(bmDeniedRes.status, 403);

    // Branch manager CAN filter by assigned branchA (200)
    const bmOkRes = await request(app)
      .get(`/api/v1/analytics/shipments?branchId=${branchA._id}`)
      .set('Authorization', `Bearer ${branchManagerToken}`);
    assert.equal(bmOkRes.status, 200);

    // Notification preferences get & update
    const prefRes = await alphaAgent
      .patch('/api/v1/notifications/preferences')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        emailEnabled: true,
        categories: { inventory: false },
      });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.body.data.preferences.categories.inventory, false);

    // Notification delete ownership
    const listNotifRes = await alphaAgent
      .get('/api/v1/notifications?category=subscription')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(listNotifRes.status, 200);
    if (listNotifRes.body.data.notifications.length > 0) {
      const notifId = listNotifRes.body.data.notifications[0]._id;
      const delRes = await alphaAgent
        .delete(`/api/v1/notifications/${notifId}`)
        .set('Authorization', `Bearer ${alphaAdmin.token}`);
      assert.equal(delRes.status, 200);
    }

    // Email template & deduplication check
    const email1 = await sendTemplatedEmail({
      to: 'alpha.p7@example.com',
      templateKey: 'subscription_expiring',
      context: { planCode: 'PROFESSIONAL', endDate: '2027-01-01' },
      dedupKey: 'exp_test_1',
    });
    assert.equal(email1.sent, true);

    const email2 = await sendTemplatedEmail({
      to: 'alpha.p7@example.com',
      templateKey: 'subscription_expiring',
      context: { planCode: 'PROFESSIONAL', endDate: '2027-01-01' },
      dedupKey: 'exp_test_1',
    });
    assert.equal(email2.sent, false);
    assert.equal(email2.reason, 'deduplicated');
  });
});
