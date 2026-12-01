import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'phase5_test_access_secret_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'phase5_test_refresh_secret_32_characters_long';

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { initializeSocketServer } = await import('../src/socket/index.js');

const app = createApp();
let mongoServer;
let httpServer;
let baseUrl;

// Tiny 1x1 PNG base64 for POD upload test
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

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

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    const timer = setTimeout(() => {
      client.close();
      reject(new Error('Socket timeout'));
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

test.describe('TrackFlow Phase 5 — Fleet, Agents, Trips, Routes, Delivery Execution & Failures', () => {
  const alphaAgent = request.agent(app);
  const betaAgent = request.agent(app);

  let alphaAdmin;
  let betaAdmin;
  let alphaBranch;
  let alphaWarehouse;
  let alphaCustomer;
  let alphaVehicle;
  let alphaVehicleSmall;
  let alphaDeliveryAgent;
  let alphaAgentUserToken;
  let betaShipment;

  test.before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    httpServer = http.createServer(app);
    initializeSocketServer(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

    alphaAdmin = await registerCompanyAdmin(alphaAgent, {
      name: 'Alpha P5 Admin',
      email: 'alpha.p5@example.com',
      password: 'Password123',
      companyName: 'Alpha Fleet P5',
    });

    betaAdmin = await registerCompanyAdmin(betaAgent, {
      name: 'Beta P5 Admin',
      email: 'beta.p5@example.com',
      password: 'Password123',
      companyName: 'Beta Fleet P5',
    });

    const branchRes = await alphaAgent
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Hub Branch',
        code: 'AHB-01',
        type: 'hq',
        phone: '+8801711000099',
        address: { city: 'Dhaka', district: 'Dhaka', country: 'Bangladesh' },
      });
    assert.equal(branchRes.status, 201, JSON.stringify(branchRes.body));
    alphaBranch = branchRes.body.data.branch;

    const whRes = await alphaAgent
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'Alpha Dispatch WH',
        code: 'ADW-01',
        branchId: alphaBranch._id,
        totalCapacityUnits: 5000,
        address: { city: 'Dhaka' },
      });
    assert.equal(whRes.status, 201);
    alphaWarehouse = whRes.body.data.warehouse;

    const custRes = await alphaAgent
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerCode: 'CUST-P5-01',
        name: 'P5 Merchant',
        businessName: 'P5 Merchant Ltd',
        phone: '+8801711000011',
        customerType: 'business',
      });
    assert.equal(custRes.status, 201);
    alphaCustomer = custRes.body.data.customer;

    const vehRes = await alphaAgent
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        registrationNumber: 'DHK-VAN-5001',
        type: 'van',
        makeModel: 'Toyota HiAce',
        capacityKg: 500,
      });
    assert.equal(vehRes.status, 201);
    alphaVehicle = vehRes.body.data.vehicle;

    const smallVehRes = await alphaAgent
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        registrationNumber: 'DHK-BIKE-01',
        type: 'motorcycle',
        capacityKg: 5,
      });
    assert.equal(smallVehRes.status, 201);
    alphaVehicleSmall = smallVehRes.body.data.vehicle;

    const agentUserRes = await alphaAgent
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        name: 'P5 Rider',
        email: 'rider.p5@example.com',
        password: 'Password123',
        phone: '+8801711000077',
        role: 'delivery_agent',
      });
    assert.equal(agentUserRes.status, 201);

    const agentLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'rider.p5@example.com',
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
        employeeCode: 'AG-P5-01',
        licenseNumber: 'DL-556677',
      });
    assert.equal(agentProfileRes.status, 201);
    alphaDeliveryAgent = agentProfileRes.body.data.agent;

    // Create a Beta customer & shipment for cross-tenant tests
    const betaCustRes = await betaAgent
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({
        customerCode: 'BETA-C1',
        name: 'Beta Cust',
        phone: '+8801711000022',
        customerType: 'individual',
      });
    const betaShipRes = await betaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${betaAdmin.token}`)
      .send({
        customerId: betaCustRes.body.data.customer._id,
        sender: { name: 'B1', phone: '+8801711000022', address: { city: 'Sylhet' } },
        recipient: { name: 'B2', phone: '+8801811000033', address: { city: 'Dhaka' } },
        parcel: { description: 'Beta Box', weightKg: 2 },
      });
    betaShipment = betaShipRes.body.data.shipment;
  });

  test.after(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  test('1. Trip creation, capacity & conflict validation, route stops, start & completion', async () => {
    // Create 2 Alpha shipments (6 kg + 4 kg = 10 kg)
    const s1Res = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranch._id,
        sender: { name: 'Sender', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'R1', phone: '+8801811000011', address: { city: 'Dhaka', area: 'Banani' } },
        parcel: { description: 'Box 1', weightKg: 6 },
      });
    assert.equal(s1Res.status, 201);
    const ship1 = s1Res.body.data.shipment;

    const s2Res = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranch._id,
        sender: { name: 'Sender', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'R2', phone: '+8801811000022', address: { city: 'Dhaka', area: 'Gulshan' } },
        parcel: { description: 'Box 2', weightKg: 4 },
      });
    assert.equal(s2Res.status, 201);
    const ship2 = s2Res.body.data.shipment;

    // Cross-tenant shipment rejected on trip creation
    const crossTripRes = await alphaAgent
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        shipmentIds: [betaShipment._id],
      });
    assert.equal(crossTripRes.status, 404);

    // Capacity exceeded on small motorcycle (capacity 5kg vs 6kg shipment) -> 409
    const capRes = await alphaAgent
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        deliveryAgentId: alphaDeliveryAgent._id,
        vehicleId: alphaVehicleSmall._id,
        shipmentIds: [ship1._id],
      });
    assert.equal(capRes.status, 409);

    // Valid trip creation with ship1, agent, and van
    const tripRes = await alphaAgent
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        deliveryAgentId: alphaDeliveryAgent._id,
        vehicleId: alphaVehicle._id,
        shipmentIds: [ship1._id],
      });
    assert.equal(tripRes.status, 201, JSON.stringify(tripRes.body));
    const trip = tripRes.body.data.trip;
    assert.equal(trip.status, 'Assigned');
    assert.ok(trip.routeId);

    // Conflict check: cannot create another active trip with the same vehicle/agent
    const conflictTripRes = await alphaAgent
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        branchId: alphaBranch._id,
        deliveryAgentId: alphaDeliveryAgent._id,
        vehicleId: alphaVehicle._id,
        shipmentIds: [ship2._id],
      });
    assert.equal(conflictTripRes.status, 409);

    // Add ship2 before trip starts -> succeeds
    const addRes = await alphaAgent
      .post(`/api/v1/trips/${trip._id}/shipments`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ shipmentIds: [ship2._id] });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.body.data.trip.shipmentIds.length, 2);
    assert.equal(addRes.body.data.trip.totalWeightKg, 10);

    // Route management: get route, reorder stops, update stop status
    const routeId = trip.routeId._id || trip.routeId;
    const routeGetRes = await alphaAgent
      .get(`/api/v1/routes/${routeId}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(routeGetRes.status, 200);
    const stops = routeGetRes.body.data.route.stops;
    assert.equal(stops.length, 2);

    const reorderRes = await alphaAgent
      .patch(`/api/v1/routes/${routeId}/stops/reorder`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ stopIds: [stops[1]._id, stops[0]._id] });
    assert.equal(reorderRes.status, 200);
    assert.equal(reorderRes.body.data.route.stops[0].trackingNumber, ship2.trackingNumber);

    // Start trip
    const startTripRes = await alphaAgent
      .patch(`/api/v1/trips/${trip._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Started' });
    assert.equal(startTripRes.status, 200);
    assert.equal(startTripRes.body.data.trip.status, 'Started');

    // Cannot remove shipments once trip has started
    const remLockedRes = await alphaAgent
      .delete(`/api/v1/trips/${trip._id}/shipments`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ shipmentIds: [ship2._id] });
    assert.equal(remLockedRes.status, 409);

    // Complete trip -> frees vehicle & agent
    const completeTripRes = await alphaAgent
      .patch(`/api/v1/trips/${trip._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Completed' });
    assert.equal(completeTripRes.status, 200);
    assert.equal(completeTripRes.body.data.trip.status, 'Completed');

    // Vehicle utilization check
    const vehDetailsRes = await alphaAgent
      .get(`/api/v1/vehicles/${alphaVehicle._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(vehDetailsRes.status, 200);
    assert.equal(vehDetailsRes.body.data.vehicle.utilization.completedTrips, 1);
  });

  test('2. Delivery execution, POD file protection, failure/reschedule/return & Socket.IO ops', async () => {
    // Create inventory item so we can verify return releases reserved stock
    const invRes = await alphaAgent
      .post('/api/v1/inventory')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        warehouseId: alphaWarehouse._id,
        sku: 'P5-ITEM-01',
        name: 'P5 Fulfillment Item',
        quantityOnHand: 10,
      });
    assert.equal(invRes.status, 201);
    const invItem = invRes.body.data.item;

    // Shipment A: will be Confirmed -> Out for Delivery -> Delivered with POD photo
    const sARes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranch._id,
        assignedAgentId: alphaDeliveryAgent._id,
        sender: { name: 'Sender A', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Rec A', phone: '+8801811000011', address: { city: 'Dhaka' } },
        parcel: { description: 'Parcel A', weightKg: 2 },
      });
    assert.equal(sARes.status, 201);
    const shipA = sARes.body.data.shipment;

    await alphaAgent
      .patch(`/api/v1/shipments/${shipA._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Confirmed' });

    // Connect Socket.IO for Alpha vs Beta
    const alphaSocket = await connectSocket(alphaAdmin.token);
    const betaSocket = await connectSocket(betaAdmin.token);
    let betaLeaked = false;
    betaSocket.on('delivery:completed', () => {
      betaLeaked = true;
    });

    try {
      const completedPromise = new Promise((resolve) => {
        alphaSocket.once('delivery:completed', resolve);
      });

      // Agent starts delivery
      const startDelRes = await request(app)
        .post(`/api/v1/deliveries/${shipA._id}/start`)
        .set('Authorization', `Bearer ${alphaAgentUserToken}`)
        .send({ locationLabel: 'Mirpur Road' });
      assert.equal(startDelRes.status, 200);
      assert.equal(startDelRes.body.data.shipment.status, 'Out for Delivery');

      // Agent completes delivery with POD photo
      const completeDelRes = await request(app)
        .post(`/api/v1/deliveries/${shipA._id}/complete`)
        .set('Authorization', `Bearer ${alphaAgentUserToken}`)
        .send({
          recipientName: 'Rec A Signed',
          notes: 'Left at front desk',
          photoDataUrl: TINY_PNG_DATA_URL,
        });
      assert.equal(completeDelRes.status, 200, JSON.stringify(completeDelRes.body));
      assert.equal(completeDelRes.body.data.shipment.status, 'Delivered');
      assert.ok(completeDelRes.body.data.shipment.proofOfDelivery.photoFileName);

      const socketEvent = await completedPromise;
      assert.equal(socketEvent.trackingNumber, shipA.trackingNumber);

      // Duplicate delivery completion blocked (409)
      const dupCompleteRes = await request(app)
        .post(`/api/v1/deliveries/${shipA._id}/complete`)
        .set('Authorization', `Bearer ${alphaAgentUserToken}`)
        .send({ recipientName: 'Rec A Signed' });
      assert.equal(dupCompleteRes.status, 409);

      // POD file accessible by Alpha, blocked (404) for Beta
      const podOk = await alphaAgent
        .get(`/api/v1/deliveries/${shipA._id}/pod-file`)
        .set('Authorization', `Bearer ${alphaAdmin.token}`);
      assert.equal(podOk.status, 200);

      const podCross = await betaAgent
        .get(`/api/v1/deliveries/${shipA._id}/pod-file`)
        .set('Authorization', `Bearer ${betaAdmin.token}`);
      assert.equal(podCross.status, 404);

      await new Promise((r) => setTimeout(r, 150));
      assert.equal(betaLeaked, false);
    } finally {
      alphaSocket.close();
      betaSocket.close();
    }

    // Shipment B: warehouse fulfillment -> Confirmed -> Out for Delivery -> Fail -> Reschedule -> Fail -> Return (releases inventory!)
    const sBRes = await alphaAgent
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({
        customerId: alphaCustomer._id,
        originBranchId: alphaBranch._id,
        currentWarehouseId: alphaWarehouse._id,
        assignedAgentId: alphaDeliveryAgent._id,
        fulfillmentType: 'warehouse_fulfillment',
        inventoryItems: [{ inventoryId: invItem._id, quantity: 3 }],
        sender: { name: 'Sender A', phone: '+8801711000011', address: { city: 'Dhaka' } },
        recipient: { name: 'Rec B', phone: '+8801811000099', address: { city: 'Dhaka' } },
        parcel: { description: 'Parcel B', weightKg: 1.5 },
      });
    assert.equal(sBRes.status, 201);
    const shipB = sBRes.body.data.shipment;

    await alphaAgent
      .patch(`/api/v1/shipments/${shipB._id}/status`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ status: 'Confirmed' });

    await request(app)
      .post(`/api/v1/deliveries/${shipB._id}/start`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({});

    const fail1Res = await request(app)
      .post(`/api/v1/deliveries/${shipB._id}/fail`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ reason: 'Customer unavailable', notes: 'Gate locked' });
    assert.equal(fail1Res.status, 200);
    assert.equal(fail1Res.body.data.shipment.status, 'Failed');
    assert.equal(fail1Res.body.data.shipment.deliveryAttemptCount, 1);

    const reschedRes = await request(app)
      .post(`/api/v1/deliveries/${shipB._id}/reschedule`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ notes: 'Retry evening slot' });
    assert.equal(reschedRes.status, 200);
    assert.equal(reschedRes.body.data.shipment.status, 'Out for Delivery');

    const fail2Res = await request(app)
      .post(`/api/v1/deliveries/${shipB._id}/fail`)
      .set('Authorization', `Bearer ${alphaAgentUserToken}`)
      .send({ reason: 'Customer refused delivery' });
    assert.equal(fail2Res.status, 200);
    assert.equal(fail2Res.body.data.shipment.deliveryAttemptCount, 2);

    const returnRes = await alphaAgent
      .post(`/api/v1/deliveries/${shipB._id}/return`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`)
      .send({ reason: 'Refused twice, returning to warehouse' });
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.body.data.shipment.status, 'Returned');
    assert.equal(returnRes.body.data.shipment.inventoryReserved, false);

    // Inventory availableQuantity should be restored to 10
    const invCheck = await alphaAgent
      .get(`/api/v1/inventory/${invItem._id}`)
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(invCheck.body.data.item.reservedQuantity, 0);
    assert.equal(invCheck.body.data.item.availableQuantity, 10);

    // Operations summary check
    const opsRes = await alphaAgent
      .get('/api/v1/deliveries/operations-summary')
      .set('Authorization', `Bearer ${alphaAdmin.token}`);
    assert.equal(opsRes.status, 200);
    assert.equal(opsRes.body.data.summary.completedDeliveries, 1);
    assert.equal(opsRes.body.data.summary.returnedDeliveries, 1);
  });
});
