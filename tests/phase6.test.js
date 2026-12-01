import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'phase6_test_access_secret_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'phase6_test_refresh_secret_32_characters_long';

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/config/db.js');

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

test.describe('TrackFlow Phase 6 — Payments, COD, Settlements, Refunds, Invoices & Reports', () => {
  const alphaAgent = request.agent(app);
  const betaAgent = request.agent(app);

  let alphaAdmin;
  let betaAdmin;
  let alphaBranch;
  let alphaCustomer;
  let alphaDeliveryAgent;
  let alphaAgentUserToken;
  let codShipment;

  test.before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    alphaAdmin = await registerCompanyAdmin(alphaAgent, {
      name: 'Alpha Finance Admin',
      email: 'alpha.p6@example.com',
      password: 'Password123',
      companyName: 'Alpha Pay P6',
    });

    betaAdmin = await registerCompanyAdmin(betaAgent, {
      name: 'Beta Finance Admin',
      email: 'beta.p6@example.com',
      password: 'Password123',
      companyName: 'Beta Pay P6',
    });

    const branchRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Finance Branch',
        code: 'AFB-01',
        type: 'hq',
        phone: '+8801711000099',
        address: { city: 'Dhaka', district: 'Dhaka', country: 'Bangladesh' },
      });
    assert.equal(branchRes.status, 201);
    alphaBranch = branchRes.body.data.branch;

    const custRes = await alphaAgent
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerCode: 'MER-P6-01',
        name: 'Merchant Six',
        businessName: 'Merchant Six Ltd',
        phone: '+8801711000011',
        customerType: 'business',
      });
    assert.equal(custRes.status, 201);
    alphaCustomer = custRes.body.data.customer;

    const agentUserRes = await alphaAgent
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'P6 Rider',
        email: 'rider.p6@example.com',
        password: 'Password123',
        phone: '+8801711000077',
        role: 'delivery_agent',
      });
    assert.equal(agentUserRes.status, 201);

    const agentLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'rider.p6@example.com',
      password: 'Password123',
    });
    assert.equal(agentLogin.status, 200);
    alphaAgentUserToken = agentLogin.body.data.accessToken;

    const agentProfileRes = await alphaAgent
      .post('/api/v1/delivery-agents')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        userId: agentUserRes.body.data.user._id,
        branchId: alphaBranch._id,
        employeeCode: 'AG-P6-01',
        licenseNumber: 'DL-667788',
      });
    assert.equal(agentProfileRes.status, 201);
    alphaDeliveryAgent = agentProfileRes.body.data.agent;

    // Create a COD shipment (codAmount: 1500, deliveryFee: 100 -> codFee: 15)
    const shipRes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranch._id,
        assignedAgentId: alphaDeliveryAgent._id,
        sender: { name: 'Merchant Six', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Buyer Six', phone: '+8801811000022', address: { city: 'Dhaka' } },
        parcel: { description: 'Electronics', weightKg: 1 },
        paymentMode: 'cod',
        pricing: { deliveryFee: 100, codAmount: 1500 },
      });
    assert.equal(shipRes.status, 201);
    codShipment = shipRes.body.data.shipment;
  });

  test.after(async () => {
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Payment creation, idempotency, webhook callback & refund limits', async () => {
    const idempKey = `idem_${Date.now()}`;
    const p1Res = await alphaAgent
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        amount: 500,
        paymentMethod: 'Online Payment',
        provider: 'sandbox',
        idempotencyKey: idempKey,
      });
    assert.equal(p1Res.status, 201);
    const payment = p1Res.body.data.payment;

    // Same idempotencyKey returns existing payment without creating duplicate
    const p1DupRes = await alphaAgent
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        amount: 500,
        paymentMethod: 'Online Payment',
        provider: 'sandbox',
        idempotencyKey: idempKey,
      });
    assert.equal(p1DupRes.status, 201);
    assert.equal(p1DupRes.body.data.payment._id, payment._id);

    // Webhook callback completes payment
    const wh1 = await request(app)
      .post('/api/v1/payments/webhook/sandbox')
      .send({
        paymentReference: payment.paymentReference,
        transactionReference: 'SBX-TXN-1001',
        status: 'Completed',
        amount: 500,
      });
    assert.equal(wh1.status, 200);
    assert.equal(wh1.body.data.idempotentReplay, false);
    assert.equal(wh1.body.data.payment.paymentStatus, 'Completed');

    // Duplicate callback is idempotent
    const wh2 = await request(app)
      .post('/api/v1/payments/webhook/sandbox')
      .send({
        paymentReference: payment.paymentReference,
        transactionReference: 'SBX-TXN-1001',
        status: 'Completed',
        amount: 500,
      });
    assert.equal(wh2.status, 200);
    assert.equal(wh2.body.data.idempotentReplay, true);

    // Finalized payment cannot be mutated via PATCH /:id/status
    const mutateRes = await alphaAgent
      .patch(`/api/v1/payments/${payment._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ paymentStatus: 'Failed' });
    assert.equal(mutateRes.status, 409);

    // Refund exceeding payment amount (600 > 500) -> 409 REFUND_LIMIT_EXCEEDED
    const overRefundRes = await alphaAgent
      .post(`/api/v1/payments/${payment._id}/refunds`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ amount: 600, reason: 'Over refund test' });
    assert.equal(overRefundRes.status, 409);

    // Valid refund request for 500
    const refundRes = await alphaAgent
      .post(`/api/v1/payments/${payment._id}/refunds`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ amount: 500, reason: 'Customer cancelled' });
    assert.equal(refundRes.status, 201);
    const refundId = refundRes.body.data.refundDispute._id;

    // Delivery agent cannot approve refund (403)
    const agentReviewRes = await request(app)
      .patch(`/api/v1/payments/refunds/${refundId}/review`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ status: 'Approved' });
    assert.equal(agentReviewRes.status, 403);

    // Company admin approves refund -> payment becomes Refunded
    const approveRefundRes = await alphaAgent
      .patch(`/api/v1/payments/refunds/${refundId}/review`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Approved', resolutionNotes: 'Approved in sandbox' });
    assert.equal(approveRefundRes.status, 200);
    assert.equal(approveRefundRes.body.data.refundDispute.providerRefundStatus, 'sandbox_only');

    const checkPay = await alphaAgent
      .get(`/api/v1/payments/${payment._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(checkPay.body.data.payment.paymentStatus, 'Refunded');
  });

  test('2. COD collection, duplicate prevention, reconciliation & merchant settlement', async () => {
    // Delivery agent collects COD for codShipment (1500)
    const colRes = await request(app)
      .post('/api/v1/payments/cod/collect')
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ shipmentId: codShipment._id, notes: 'Collected cash at door' });
    assert.equal(colRes.status, 201, JSON.stringify(colRes.body));
    const codPayment = colRes.body.data.payment;
    assert.equal(codPayment.amount, 1500);
    assert.equal(codPayment.cod.codStatus, 'Collected');

    // Duplicate COD collection blocked (409)
    const dupColRes = await request(app)
      .post('/api/v1/payments/cod/collect')
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ shipmentId: codShipment._id });
    assert.equal(dupColRes.status, 409);

    // Agent submits COD
    const subRes = await request(app)
      .post(`/api/v1/payments/${codPayment._id}/cod/submit`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ notes: 'Handed to branch cashier' });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.body.data.payment.cod.codStatus, 'Submitted');

    // Admin reconciles COD
    const recRes = await alphaAgent
      .post(`/api/v1/payments/${codPayment._id}/cod/reconcile`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ notes: 'Cash verified' });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.data.payment.cod.codStatus, 'Reconciled');
    assert.equal(recRes.body.data.payment.paymentStatus, 'Completed');

    // Merchant balance check: 1500 COD - (100 deliveryFee + 15 codFee) = 1385
    const balRes = await alphaAgent
      .get(`/api/v1/settlements/merchant-balance/${alphaCustomer._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(balRes.status, 200);
    assert.equal(balRes.body.data.collectedCodAmount, 1500);
    assert.equal(balRes.body.data.deliveryCharges, 115);
    assert.equal(balRes.body.data.estimatedNetPayable, 1385);

    // Create settlement with otherFees: 10, previousAdjustments: 25 -> net = 1350
    const stlRes = await alphaAgent
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        paymentIds: [codPayment._id],
        otherFees: 10,
        previousAdjustments: 25,
      });
    assert.equal(stlRes.status, 201, JSON.stringify(stlRes.body));
    const settlement = stlRes.body.data.settlement;
    assert.equal(settlement.netPayableAmount, 1350);

    // Duplicate settlement for the same COD payment blocked (409)
    const dupStlRes = await alphaAgent
      .post('/api/v1/settlements')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        paymentIds: [codPayment._id],
      });
    assert.equal(dupStlRes.status, 409);

    // Approve & mark paid
    const appStlRes = await alphaAgent
      .patch(`/api/v1/settlements/${settlement._id}/approve`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(appStlRes.status, 200);
    assert.equal(appStlRes.body.data.settlement.status, 'Approved');

    const payStlRes = await alphaAgent
      .patch(`/api/v1/settlements/${settlement._id}/pay`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ payoutReference: 'BANK-998877' });
    assert.equal(payStlRes.status, 200);
    assert.equal(payStlRes.body.data.settlement.status, 'Paid');

    // Cross-tenant isolation: Beta Admin gets 404 on Alpha's settlement & payment
    const crossPay = await betaAgent
      .get(`/api/v1/payments/${codPayment._id}`)
      .set('Authorization', `Bearer ${betaAdmin.token}`);
    assert.equal(crossPay.status, 404);

    const crossStl = await betaAgent
      .get(`/api/v1/settlements/${settlement._id}`)
      .set('Authorization', `Bearer ${betaAdmin.token}`);
    assert.equal(crossStl.status, 404);
  });

  test('3. Invoices, Financial Dashboard, Reports & CSV export', async () => {
    // Create invoice: 2 * 250 = 500 subtotal, discount 50 -> 450 taxable, tax 10% -> 45, total 495
    const invRes = await alphaAgent
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        shipmentIds: [codShipment._id],
        lineItems: [{ description: 'Express Freight', quantity: 2, unitPrice: 250 }],
        discount: 50,
        taxRatePercent: 10,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
    assert.equal(invRes.status, 201, JSON.stringify(invRes.body));
    const invoice = invRes.body.data.invoice;
    assert.equal(invoice.subtotal, 500);
    assert.equal(invoice.taxAmount, 45);
    assert.equal(invoice.totalAmount, 495);
    assert.equal(invoice.outstandingBalance, 495);

    // Overpayment rejected (409)
    const overPayInv = await alphaAgent
      .patch(`/api/v1/invoices/${invoice._id}/payment`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ amount: 600 });
    assert.equal(overPayInv.status, 409);

    // Partial payment (200) -> Partially Paid, outstanding 295
    const partPayInv = await alphaAgent
      .patch(`/api/v1/invoices/${invoice._id}/payment`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ amount: 200 });
    assert.equal(partPayInv.status, 200);
    assert.equal(partPayInv.body.data.invoice.status, 'Partially Paid');
    assert.equal(partPayInv.body.data.invoice.outstandingBalance, 295);

    // Cross-tenant invoice probe returns 404
    const crossInv = await betaAgent
      .get(`/api/v1/invoices/${invoice._id}`)
      .set('Authorization', `Bearer ${betaAdmin.token}`);
    assert.equal(crossInv.status, 404);

    // Financial Dashboard
    const dashRes = await alphaAgent
      .get('/api/v1/finance/dashboard')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.kpis.reconciledCod, 1500);
    assert.equal(dashRes.body.data.kpis.outstandingBalances, 295);
    assert.equal(dashRes.body.data.kpis.totalRefunds, 500);

    // CSV Report export
    const csvRes = await alphaAgent
      .get('/api/v1/finance/reports?reportType=payments&format=csv')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers['content-type'].includes('text/csv'));
    assert.ok(csvRes.text.includes('Reference,Shipment,Customer'));
  });
});
