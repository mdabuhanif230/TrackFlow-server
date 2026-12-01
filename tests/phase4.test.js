import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'phase4_test_access_secret_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'phase4_test_refresh_secret_32_characters_long';

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { initializeSocketServer } = await import('../src/socket/index.js');
const { InventoryTransaction } = await import('../src/models/InventoryTransaction.model.js');
const { Notification } = await import('../src/models/Notification.model.js');

const app = createApp();
let mongoServer;
let httpServer;
let baseUrl;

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

function connectSocket(token, namespace = '') {
  return new Promise((resolve, reject) => {
    const client = ioClient(`${baseUrl}${namespace}`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });

    const timer = setTimeout(() => {
      client.close();
      reject(new Error('Socket connection timed out'));
    }, 5000);

    client.on('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });

    client.on('connect_error', (err) => {
      clearTimeout(timer);
      client.close();
      reject(err);
    });
  });
}

test.describe('TrackFlow Phase 4 — Inventory, Tracking, Location, Socket.IO & Notifications', () => {
  const alphaAgent = request.agent(app);
  const betaAgent = request.agent(app);

  let alphaAdmin;
  let betaAdmin;
  let alphaBranchA;
  let alphaWarehouse1;
  let alphaWarehouse2;
  let betaWarehouse;
  let alphaCustomer;
  let alphaAgentUserToken;
  let alphaDeliveryAgent;
  let alphaWarehouseMgrToken;
  let alphaSku1;

  test.before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    httpServer = http.createServer(app);
    initializeSocketServer(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    const addr = httpServer.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    alphaAdmin = await registerCompanyAdmin(alphaAgent, {
      name: 'Alpha Ops Admin',
      email: 'alpha.p4@example.com',
      password: 'Password123!',
      companyName: 'Alpha Express P4',
      companyEmail: 'ops@alpha-p4.example.com',
    });

    betaAdmin = await registerCompanyAdmin(betaAgent, {
      name: 'Beta Ops Admin',
      email: 'beta.p4@example.com',
      password: 'Password123!',
      companyName: 'Beta Freight P4',
      companyEmail: 'ops@beta-p4.example.com',
    });

    // Setup Alpha Branch, 2 Warehouses, Customer, Delivery Agent, Warehouse Manager
    const branchRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Central',
        code: 'ALC-01',
        type: 'hq',
        phone: '+8801711000055',
        address: { city: 'Dhaka', district: 'Dhaka', country: 'Bangladesh' },
      });
    assert.equal(branchRes.status, 201, JSON.stringify(branchRes.body));
    alphaBranchA = branchRes.body.data.branch;

    const wh1Res = await alphaAgent
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Hub North',
        code: 'WH-N1',
        branchId: alphaBranchA._id,
        totalCapacityUnits: 5000,
        address: { city: 'Dhaka' },
      });
    assert.equal(wh1Res.status, 201, JSON.stringify(wh1Res.body));
    alphaWarehouse1 = wh1Res.body.data.warehouse;

    const wh2Res = await alphaAgent
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Hub South',
        code: 'WH-S2',
        branchId: alphaBranchA._id,
        totalCapacityUnits: 5000,
        address: { city: 'Chattogram' },
      });
    assert.equal(wh2Res.status, 201, JSON.stringify(wh2Res.body));
    alphaWarehouse2 = wh2Res.body.data.warehouse;

    const betaWhRes = await betaAgent
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({
        name: 'Beta Hub',
        code: 'BWH-01',
        totalCapacityUnits: 5000,
        address: { city: 'Sylhet' },
      });
    assert.equal(betaWhRes.status, 201, JSON.stringify(betaWhRes.body));
    betaWarehouse = betaWhRes.body.data.warehouse;

    const custRes = await alphaAgent
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerCode: 'MER-P4-01',
        name: 'Merchant One',
        businessName: 'Merchant One Ltd',
        phone: '+8801711000011',
        customerType: 'business',
      });
    assert.equal(custRes.status, 201, JSON.stringify(custRes.body));
    alphaCustomer = custRes.body.data.customer;

    // Create Warehouse Manager scoped ONLY to alphaWarehouse1
    const whMgrRes = await alphaAgent
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'WH1 Manager',
        email: 'wh1.mgr@alpha-p4.example.com',
        password: 'Password123',
        phone: '+8801711000088',
        role: 'warehouse_manager',
        assignedWarehouseIds: [alphaWarehouse1._id],
      });
    assert.equal(whMgrRes.status, 201, JSON.stringify(whMgrRes.body));

    const whMgrLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'wh1.mgr@alpha-p4.example.com',
      password: 'Password123',
    });
    assert.equal(whMgrLogin.status, 200);
    alphaWarehouseMgrToken = whMgrLogin.body.data.accessToken;

    // Create Delivery Agent user & profile
    const agentUserRes = await alphaAgent
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Rider One',
        email: 'rider1@alpha-p4.example.com',
        password: 'Password123',
        phone: '+8801711000077',
        role: 'delivery_agent',
      });
    assert.equal(agentUserRes.status, 201, JSON.stringify(agentUserRes.body));

    const agentLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'rider1@alpha-p4.example.com',
      password: 'Password123',
    });
    alphaAgentUserToken = agentLogin.body.data.accessToken;

    const agentProfileRes = await alphaAgent
      .post('/api/v1/delivery-agents')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        userId: agentUserRes.body.data.user._id,
        branchId: alphaBranchA._id,
        employeeCode: 'AG-P4-01',
        licenseNumber: 'DL-998877',
      });
    assert.equal(agentProfileRes.status, 201, JSON.stringify(agentProfileRes.body));
    alphaDeliveryAgent = agentProfileRes.body.data.agent;
  });

  test.after(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Inventory CRUD, warehouse scope, negative stock prevention, adjustments & immutable transactions', async () => {
    const createRes = await alphaAgent
      .post('/api/v1/inventory')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        warehouseId: alphaWarehouse1._id,
        sku: 'SKU-WIDGET-01',
        name: 'Smart Barcode Scanner',
        category: 'Electronics',
        quantityOnHand: 25,
        minStockLevel: 10,
        unit: 'pcs',
      });
    assert.equal(createRes.status, 201);
    alphaSku1 = createRes.body.data.item;
    assert.equal(alphaSku1.availableQuantity, 25);
    assert.equal(createRes.body.data.transactions.length, 1);
    assert.equal(createRes.body.data.transactions[0].transactionType, 'Stock In');

    // Duplicate SKU in same warehouse rejected
    const dupRes = await alphaAgent
      .post('/api/v1/inventory')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        warehouseId: alphaWarehouse1._id,
        sku: 'SKU-WIDGET-01',
        name: 'Duplicate',
      });
    assert.equal(dupRes.status, 409);

    // Warehouse manager cannot create inventory in unassigned warehouse 2
    const deniedWhRes = await alphaAgent
      .post('/api/v1/inventory')
      .set('Authorization', `Bearer ${alphaWarehouseMgrToken}`)
      .send({
        warehouseId: alphaWarehouse2._id,
        sku: 'SKU-DENIED',
        name: 'Unauthorized',
      });
    assert.equal(deniedWhRes.status, 403);

    // Negative stock prevention: stock out 30 when only 25 available
    const overOutRes = await alphaAgent
      .post(`/api/v1/inventory/${alphaSku1._id}/adjust`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ adjustmentType: 'stock_out', quantity: 30 });
    assert.equal(overOutRes.status, 409);

    // Valid stock out of 18 -> leaves 7 (triggers low stock alert since minStockLevel=10)
    const validOutRes = await alphaAgent
      .post(`/api/v1/inventory/${alphaSku1._id}/adjust`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ adjustmentType: 'stock_out', quantity: 18, notes: 'Dispatch batch' });
    assert.equal(validOutRes.status, 200);
    assert.equal(validOutRes.body.data.item.quantityOnHand, 7);
    assert.equal(validOutRes.body.data.item.availableQuantity, 7);
    assert.equal(validOutRes.body.data.item.isLowStock, true);

    // Mark 2 damaged, then recover 1
    const dmgRes = await alphaAgent
      .post(`/api/v1/inventory/${alphaSku1._id}/adjust`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ adjustmentType: 'mark_damaged', quantity: 2 });
    assert.equal(dmgRes.status, 200);
    assert.equal(dmgRes.body.data.item.damagedQuantity, 2);
    assert.equal(dmgRes.body.data.item.availableQuantity, 5);

    const recRes = await alphaAgent
      .post(`/api/v1/inventory/${alphaSku1._id}/adjust`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ adjustmentType: 'recover_damaged', quantity: 1 });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.data.item.damagedQuantity, 1);
    assert.equal(recRes.body.data.item.availableQuantity, 6);

    // Stock In +14 -> quantityOnHand = 21, damaged = 1, available = 20
    const inRes = await alphaAgent
      .post(`/api/v1/inventory/${alphaSku1._id}/adjust`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ adjustmentType: 'stock_in', quantity: 14 });
    assert.equal(inRes.status, 200);
    assert.equal(inRes.body.data.item.availableQuantity, 20);

    // Immutable transaction check at model level
    const txnDoc = await InventoryTransaction.findOne({ inventoryId: alphaSku1._id });
    assert.ok(txnDoc);
    await assert.rejects(
      InventoryTransaction.updateOne({ _id: txnDoc._id }, { $set: { quantity: 999 } }),
      /immutable/i
    );
  });

  test('2. Stock transfer between warehouses & cross-tenant isolation', async () => {
    // Same warehouse transfer rejected
    const sameWhRes = await alphaAgent
      .post('/api/v1/inventory/transfer')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        sourceInventoryId: alphaSku1._id,
        destinationWarehouseId: alphaWarehouse1._id,
        quantity: 2,
      });
    assert.equal(sameWhRes.status, 400);

    // Cross-tenant transfer to Beta warehouse rejected
    const crossTransferRes = await alphaAgent
      .post('/api/v1/inventory/transfer')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        sourceInventoryId: alphaSku1._id,
        destinationWarehouseId: betaWarehouse._id,
        quantity: 2,
      });
    assert.equal(crossTransferRes.status, 404);

    // Valid transfer of 5 units from Warehouse 1 to Warehouse 2
    const transferRes = await alphaAgent
      .post('/api/v1/inventory/transfer')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        sourceInventoryId: alphaSku1._id,
        destinationWarehouseId: alphaWarehouse2._id,
        quantity: 5,
        notes: 'Rebalancing to South hub',
      });
    assert.equal(transferRes.status, 200);
    assert.equal(transferRes.body.data.sourceItem.quantityOnHand, 16);
    assert.equal(transferRes.body.data.sourceItem.availableQuantity, 15);
    assert.equal(transferRes.body.data.destinationItem.quantityOnHand, 5);
    assert.equal(transferRes.body.data.transactions.length, 2);

    // Beta Admin cannot read Alpha's inventory or transactions
    const betaReadRes = await betaAgent
      .get(`/api/v1/inventory/${alphaSku1._id}`)
      .set('Authorization', `Bearer ${betaAdmin.token}`);
    assert.equal(betaReadRes.status, 404);

    const txnListRes = await alphaAgent
      .get('/api/v1/inventory/transactions?transactionType=Stock%20Transfer')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(txnListRes.status, 200);
    assert.equal(txnListRes.body.data.transactions.length, 2);
  });

  test('3. Shipment-Inventory integration: reservation, duplicate prevention, release on cancel, commit on delivery', async () => {
    // Attempt reservation exceeding available (available=15) -> 409
    const overReserveRes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranchA._id,
        currentWarehouseId: alphaWarehouse1._id,
        fulfillmentType: 'warehouse_fulfillment',
        inventoryItems: [{ inventoryId: alphaSku1._id, quantity: 99 }],
        sender: { name: 'Alpha', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Rcv', phone: '+8801811000022', address: { city: 'Sylhet' } },
        parcel: { description: 'Scanners', weightKg: 3 },
      });
    assert.equal(overReserveRes.status, 409);

    // Valid warehouse fulfillment shipment reserving 4 units (available becomes 11)
    const shipRes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranchA._id,
        currentWarehouseId: alphaWarehouse1._id,
        fulfillmentType: 'warehouse_fulfillment',
        inventoryItems: [{ inventoryId: alphaSku1._id, quantity: 4 }],
        sender: { name: 'Alpha', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Rcv', phone: '+8801811000022', address: { city: 'Sylhet' } },
        parcel: { description: '4x Scanners', weightKg: 2 },
      });
    assert.equal(shipRes.status, 201);
    const shipment1 = shipRes.body.data.shipment;
    assert.equal(shipment1.inventoryReserved, true);
    assert.equal(shipment1.inventoryItems[0].reservationStatus, 'reserved');

    // Duplicate reservation blocked
    const dupReserveRes = await alphaAgent
      .post(`/api/v1/shipments/${shipment1._id}/reserve-inventory`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        warehouseId: alphaWarehouse1._id,
        items: [{ inventoryId: alphaSku1._id, quantity: 1 }],
      });
    assert.equal(dupReserveRes.status, 409);

    // Check inventory reservedQuantity = 4, availableQuantity = 11
    const invCheck1 = await alphaAgent
      .get(`/api/v1/inventory/${alphaSku1._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(invCheck1.body.data.item.reservedQuantity, 4);
    assert.equal(invCheck1.body.data.item.availableQuantity, 11);

    // Cancel shipment1 -> releases 4 reserved units back to available (15)
    const cancelRes = await alphaAgent
      .patch(`/api/v1/shipments/${shipment1._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Cancelled', description: 'Customer cancelled order' });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.shipment.inventoryReserved, false);
    assert.equal(cancelRes.body.data.shipment.inventoryItems[0].reservationStatus, 'released');

    const invCheck2 = await alphaAgent
      .get(`/api/v1/inventory/${alphaSku1._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(invCheck2.body.data.item.reservedQuantity, 0);
    assert.equal(invCheck2.body.data.item.availableQuantity, 15);

    // Create second shipment, reserve 3, progress to Delivered -> commits Stock Out
    const ship2Res = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranchA._id,
        currentWarehouseId: alphaWarehouse1._id,
        fulfillmentType: 'warehouse_fulfillment',
        inventoryItems: [{ inventoryId: alphaSku1._id, quantity: 3 }],
        sender: { name: 'Alpha', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Rcv 2', phone: '+8801811000033', address: { city: 'Khulna' } },
        parcel: { description: '3x Scanners', weightKg: 1.5 },
      });
    assert.equal(ship2Res.status, 201);
    const shipment2 = ship2Res.body.data.shipment;

    for (const nextStatus of ['Confirmed', 'Out for Delivery', 'Delivered']) {
      const stRes = await alphaAgent
        .patch(`/api/v1/shipments/${shipment2._id}/status`)
        .set('Authorization', `Bearer ${alphaAdmin.token}`)
        .send({ status: nextStatus });
      assert.equal(stRes.status, 200);
    }

    const invCheck3 = await alphaAgent
      .get(`/api/v1/inventory/${alphaSku1._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    // Was 16 onHand, 1 damaged -> delivered 3 -> 13 onHand, 0 reserved, 1 damaged -> 12 available
    assert.equal(invCheck3.body.data.item.quantityOnHand, 13);
    assert.equal(invCheck3.body.data.item.reservedQuantity, 0);
    assert.equal(invCheck3.body.data.item.availableQuantity, 12);
  });

  test('4. Live Tracking, Location Validation, Socket.IO Auth/Rooms & Notifications', async () => {
    // Create courier shipment & assign to alphaDeliveryAgent
    const shipRes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranchA._id,
        sender: {
          name: 'Private Sender Name',
          phone: '+8801700999888',
          email: 'private.sender@example.com',
          address: { street: 'Secret St 42', city: 'Dhaka' },
        },
        recipient: {
          name: 'Private Recipient Name',
          phone: '+8801800777666',
          email: 'private.rcpt@example.com',
          address: { street: 'Private Rd 99', city: 'Chattogram' },
        },
        parcel: { description: 'Documents', weightKg: 0.5 },
        notes: 'INTERNAL PRIVATE NOTE DO NOT EXPOSE',
      });
    assert.equal(shipRes.status, 201);
    const shipment = shipRes.body.data.shipment;

    const assignRes = await alphaAgent
      .patch(`/api/v1/shipments/${shipment._id}/assign`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ assignedAgentId: alphaDeliveryAgent._id });
    assert.equal(assignRes.status, 200);

    // Invalid coordinates rejected
    const badCoordRes = await alphaAgent
      .post(`/api/v1/tracking/${shipment.trackingNumber}/location`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ latitude: 120, longitude: 90.4125 });
    assert.equal(badCoordRes.status, 400);

    // Cross-tenant location update blocked
    const crossLocRes = await betaAgent
      .post(`/api/v1/tracking/${shipment.trackingNumber}/location`)
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({ latitude: 23.8103, longitude: 90.4125, locationLabel: 'Hijack Attempt' });
    assert.equal(crossLocRes.status, 404);

    // Socket.IO: unauthenticated connection to / must fail
    await assert.rejects(connectSocket(null), /Authentication required/i);

    // Connect Alpha admin socket & Beta admin socket
    const alphaSocket = await connectSocket(alphaAdmin.token);
    const betaSocket = await connectSocket(betaAdmin.token);

    try {
      // Alpha admin can subscribe to own shipment room
      const subOk = await new Promise((resolve) => {
        alphaSocket.emit('subscribe:shipment', { shipmentId: shipment._id }, resolve);
      });
      assert.equal(subOk.ok, true);

      // Beta admin CANNOT subscribe to Alpha's shipment room
      const subDenied = await new Promise((resolve) => {
        betaSocket.emit('subscribe:shipment', { shipmentId: shipment._id }, resolve);
      });
      assert.equal(subDenied.ok, false);

      // Listen for shipment:location_updated on Alpha vs Beta
      let betaLeaked = false;
      betaSocket.on('shipment:location_updated', () => {
        betaLeaked = true;
      });

      const alphaLocPromise = new Promise((resolve) => {
        alphaSocket.once('shipment:location_updated', resolve);
      });

      // Assigned delivery agent posts valid location update
      const locRes = await request(app)
        .post(`/api/v1/tracking/${shipment.trackingNumber}/location`)
        .set('Authorization', `Bearer ${alphaAgentUserToken}`)
        .send({
          latitude: 23.8103,
          longitude: 90.4125,
          locationLabel: 'Dhaka Bypass Checkpoint',
          source: 'agent_gps',
        });
      assert.equal(locRes.status, 200, JSON.stringify(locRes.body));
      assert.deepEqual(locRes.body.data.shipment.lastKnownLocation.coordinates, [90.4125, 23.8103]);

      const receivedLoc = await alphaLocPromise;
      assert.equal(receivedLoc.trackingNumber, shipment.trackingNumber);
      assert.equal(receivedLoc.lastKnownLocation.label, 'Dhaka Bypass Checkpoint');

      await new Promise((r) => setTimeout(r, 150));
      assert.equal(betaLeaked, false, 'Cross-tenant socket leak detected!');
    } finally {
      alphaSocket.close();
      betaSocket.close();
    }

    // Public tracking privacy check
    const pubRes = await request(app).get(`/api/v1/tracking/${shipment.trackingNumber}`);
    assert.equal(pubRes.status, 200);
    const pubText = JSON.stringify(pubRes.body);
    assert.equal(pubText.includes('+8801700999888'), false);
    assert.equal(pubText.includes('private.sender@example.com'), false);
    assert.equal(pubText.includes('INTERNAL PRIVATE NOTE'), false);
    assert.equal(pubText.includes('Secret St 42'), false);

    // Notifications: Alpha admin received notifications; Beta admin cannot read/mark Alpha's
    const notifRes = await alphaAgent
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.data.notifications.length > 0);
    assert.ok(notifRes.body.data.unreadCount > 0);

    const firstNotifId = notifRes.body.data.notifications[0]._id;
    const crossNotifRes = await betaAgent
      .patch(`/api/v1/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${betaAdmin.token}`);
    assert.equal(crossNotifRes.status, 404);

    // Mark single read + mark all read
    const readOneRes = await alphaAgent
      .patch(`/api/v1/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(readOneRes.status, 200);
    assert.equal(readOneRes.body.data.notification.isRead, true);

    const readAllRes = await alphaAgent
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(readAllRes.status, 200);

    const afterAllRes = await alphaAgent
      .get('/api/v1/notifications?isRead=false')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(afterAllRes.body.data.unreadCount, 0);

    // Deduplication check: creating duplicate dedupKey does not insert a second record
    const dedupKey = `test_dedup_${Date.now()}`;
    await Notification.create({
      companyId: alphaAdmin.company._id,
      userId: alphaAdmin.user._id,
      type: 'low_stock',
      title: 'Dedup test',
      message: 'First',
      dedupKey,
    });
    const { notifyUsers } = await import('../src/services/notification.service.js');
    const secondBatch = await notifyUsers({
      companyId: alphaAdmin.company._id,
      userIds: [alphaAdmin.user._id],
      type: 'low_stock',
      title: 'Dedup test',
      message: 'Duplicate',
      dedupKey,
    });
    assert.equal(secondBatch.length, 0);
  });
});
