import cors from 'cors';
import { env } from './env.js';
import { AppError } from '../utils/AppError.js';

export const corsMiddleware = cors({
  origin(origin, callback) {
    // Allow non-browser / same-origin server-to-server requests with no Origin header
    if (!origin) {
      return callback(null, true);
    }
    if (env.allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new AppError('Origin not allowed by CORS policy', 403, [], 'CORS_ERROR'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});
