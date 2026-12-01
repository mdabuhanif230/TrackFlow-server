import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let listenersRegistered = false;

function registerConnectionListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { message: err.message });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });
}

export async function connectDB(uriOverride) {
  const targetUri =
    uriOverride || (env.isTest ? env.MONGODB_TEST_URI || env.MONGODB_URI : env.MONGODB_URI);

  if (!targetUri) {
    throw new Error(
      'Database URI is not configured. Set MONGODB_URI (or MONGODB_TEST_URI in test mode).'
    );
  }

  registerConnectionListeners();
  mongoose.set('strictQuery', true);

  await mongoose.connect(targetUri, {
    autoIndex: !env.isProd,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxPoolSize: env.isProd ? 25 : 10,
    minPoolSize: env.isProd ? 5 : 1,
    heartbeatFrequencyMS: 10000,
  });

  logger.info('MongoDB connected', {
    host: mongoose.connection.host,
    dbName: mongoose.connection.name,
  });

  return mongoose.connection;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB disconnected cleanly');
  }
}

export function getDbStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
}

export function setupGracefulShutdown(httpServer) {
  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await disconnectDB();
    process.exit(0);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}
