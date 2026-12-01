import { Server } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { User } from '../models/User.model.js';
import { Company } from '../models/Company.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { logger } from '../utils/logger.js';
import { setSocketIO } from '../services/realtime.service.js';
import { assertShipmentScope } from '../services/shipment.service.js';

const shipmentSubscribeSchema = z.object({
  shipmentId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid shipmentId'),
});

const trackingSubscribeSchema = z.object({
  trackingNumber: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid tracking number'),
});

function extractToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }
  const header = socket.handshake.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function buildSocketReq(socket) {
  return {
    user: socket.data.user,
    company: socket.data.company,
    isSuperAdmin: socket.data.user.role === ROLES.SUPER_ADMIN,
    tenantId: socket.data.user.companyId ? String(socket.data.user.companyId) : null,
  };
}

export function initializeSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.allowedOrigins,
      credentials: true,
    },
    maxHttpBufferSize: 1e6,
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  io.engine.on('connection_error', (err) => {
    logger.warn('Socket.IO engine connection error', {
      code: err?.code,
      message: err?.message,
    });
  });

  // Authenticated main namespace
  io.use(async (socket, next) => {
    try {
      const token = extractToken(socket);
      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = verifyAccessToken(token);
      const user = await User.findById(decoded.sub);
      if (!user || !user.isActive) {
        return next(new Error('Invalid or inactive user'));
      }

      let company = null;
      if (user.companyId) {
        company = await Company.findById(user.companyId);
        if (!company || !company.isActive || company.subscriptionStatus === 'suspended') {
          return next(new Error('Company workspace is inactive'));
        }
      } else if (user.role !== ROLES.SUPER_ADMIN && user.role !== ROLES.NORMAL_CUSTOMER) {
        return next(new Error('Tenant context required'));
      }

      socket.data.user = user;
      socket.data.company = company;
      return next();
    } catch (error) {
      return next(new Error(error?.message || 'Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const userRoom = `user:${String(user._id)}`;
    socket.join(userRoom);

    if (user.companyId) {
      socket.join(`company:${String(user.companyId)}`);
    }

    socket.on('subscribe:shipment', async (rawPayload, ack) => {
      try {
        const parsed = shipmentSubscribeSchema.safeParse(rawPayload);
        if (!parsed.success) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid shipmentId' });
          return;
        }

        const shipment = await Shipment.findById(parsed.data.shipmentId);
        if (!shipment) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Shipment not found' });
          return;
        }

        await assertShipmentScope(shipment, buildSocketReq(socket));
        const room = `shipment:${String(shipment._id)}`;
        await socket.join(room);
        if (typeof ack === 'function') ack({ ok: true, room });
      } catch (error) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: error?.message || 'Authorization denied' });
        }
      }
    });

    socket.on('unsubscribe:shipment', async (rawPayload, ack) => {
      const parsed = shipmentSubscribeSchema.safeParse(rawPayload);
      if (!parsed.success) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Invalid shipmentId' });
        return;
      }
      await socket.leave(`shipment:${parsed.data.shipmentId}`);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('subscribe:tracking', async (rawPayload, ack) => {
      try {
        const parsed = trackingSubscribeSchema.safeParse(rawPayload);
        if (!parsed.success) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid tracking number' });
          return;
        }

        const normalized = parsed.data.trackingNumber.toUpperCase();
        const shipment = await Shipment.findOne({ trackingNumber: normalized });
        if (!shipment) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Shipment not found' });
          return;
        }

        await assertShipmentScope(shipment, buildSocketReq(socket));
        const room = `tracking:${shipment.trackingNumber}`;
        await socket.join(room);
        if (typeof ack === 'function') ack({ ok: true, room });
      } catch (error) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: error?.message || 'Authorization denied' });
        }
      }
    });

    socket.on('error', (err) => {
      logger.warn('Socket error', { userId: String(user._id), message: err?.message });
    });

    socket.on('disconnect', (reason) => {
      logger.info('Socket disconnected', { userId: String(user._id), reason });
    });
  });

  // Dedicated public-tracking namespace (only receives sanitized public tracking updates)
  const publicNs = io.of('/public');
  publicNs.on('connection', (socket) => {
    socket.on('subscribe:tracking', async (rawPayload, ack) => {
      try {
        const parsed = trackingSubscribeSchema.safeParse(rawPayload);
        if (!parsed.success) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid tracking number' });
          return;
        }
        const normalized = parsed.data.trackingNumber.toUpperCase();
        const exists = await Shipment.exists({ trackingNumber: normalized });
        if (!exists) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Tracking number not found' });
          return;
        }
        const room = `tracking:${normalized}`;
        await socket.join(room);
        if (typeof ack === 'function') ack({ ok: true, room });
      } catch (error) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: error?.message || 'Subscription failed' });
        }
      }
    });
  });

  setSocketIO(io);
  return io;
}
