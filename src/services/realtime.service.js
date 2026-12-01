import { logger } from '../utils/logger.js';

let ioInstance = null;

export function setSocketIO(io) {
  ioInstance = io;
}

export function getSocketIO() {
  return ioInstance;
}

export function emitToRoom(room, event, payload) {
  if (!ioInstance || !room || !event) return false;
  try {
    ioInstance.to(room).emit(event, payload);
    return true;
  } catch (error) {
    logger.warn('Socket emit failed', { room, event, message: error.message });
    return false;
  }
}

export function emitToCompany(companyId, event, payload) {
  if (!companyId) return false;
  return emitToRoom(`company:${String(companyId)}`, event, payload);
}

export function emitToUser(userId, event, payload) {
  if (!userId) return false;
  return emitToRoom(`user:${String(userId)}`, event, payload);
}

export function emitToShipment(shipmentId, event, payload) {
  if (!shipmentId) return false;
  return emitToRoom(`shipment:${String(shipmentId)}`, event, payload);
}

export function emitToTracking(trackingNumber, event, payload) {
  if (!ioInstance || !trackingNumber || !event) return false;
  const room = `tracking:${String(trackingNumber).trim().toUpperCase()}`;
  try {
    ioInstance.to(room).emit(event, payload);
    ioInstance.of('/public').to(room).emit(event, payload);
    return true;
  } catch (error) {
    logger.warn('Socket tracking emit failed', { room, event, message: error.message });
    return false;
  }
}
