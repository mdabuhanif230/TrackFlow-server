import http from 'node:http';
import app from './app.js';
import { env } from './config/env.js';
import { connectDB, setupGracefulShutdown } from './config/db.js';
import { logger } from './utils/logger.js';
import { initializeSocketServer } from './socket/index.js';

async function startServer() {
  try {
    await connectDB();

    const server = http.createServer(app);
    initializeSocketServer(server);
    setupGracefulShutdown(server);

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`Port ${env.PORT} is already in use`, {
          hint: `Another TrackFlow server instance is already running on port ${env.PORT}. Stop it (close its terminal or run: Get-NetTCPConnection -LocalPort ${env.PORT} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }) and then start this server again.`,
        });
      } else {
        logger.error('TrackFlow server error', { message: error.message });
      }
      process.exit(1);
    });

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
