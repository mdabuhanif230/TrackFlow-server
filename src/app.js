import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import { corsMiddleware } from './config/cors.js';
import { apiLimiter } from './middleware/rateLimit.middleware.js';
import { requestContextMiddleware } from './middleware/requestContext.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { getHealth, getLiveness, getReadiness } from './controllers/health.controller.js';
import apiV1Router from './routes/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(requestContextMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(corsMiddleware);
  app.use(compression());
  app.use(express.json({ limit: '3mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  if (!env.isTest && !env.isProd) {
    app.use(morgan('dev'));
  }

  app.get('/health', getHealth);
  app.get('/health/live', getLiveness);
  app.get('/health/ready', getReadiness);
  app.use('/api/v1', apiLimiter, apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
