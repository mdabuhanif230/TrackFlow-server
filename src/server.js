import http from 'node:http';
import app from './app.js';
import { env } from './config/env.js';
import { connectDB, setupGracefulShutdown } from './config/db.js';
import { logger } from './utils/logger.js';

async function startServer() {
  try {
    await connectDB();

    const server = http.createServer(app);
    setupGracefulShutdown(server);

    server.listen(env.PORT, () => {
      logger.info(`TrackFlow server listening on port ${env.PORT}`, {
        env: env.NODE_ENV,
      });
    });
  } catch (error) {
    logger.error('Failed to start TrackFlow server', { message: error.message });
    process.exit(1);
  }
}

startServer();
