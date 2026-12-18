import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { getAllowedOrigins, getEnv } from './config/env.js';
import { authRouter } from './routes/authRoutes.js';
import { configRouter } from './routes/configRoutes.js';
import { healthRouter } from './routes/healthRoutes.js';
import { hostRouter } from './routes/hostRoutes.js';
import { tenantRouter } from './routes/tenantRoutes.js';
import { vmRouter } from './routes/vmRoutes.js';
import { errorHandler, notFoundHandler } from './utils/errors.js';

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  // Required behind Render / Vercel reverse proxies for secure cookies & rate-limit IP parsing
  app.set('trust proxy', 1);

  app.use(helmet());

  const allowedOrigins = getAllowedOrigins();

  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests without Origin header (curl, health probes, server-to-server BFF)
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS origin denied: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '128kb' }));
  app.use(cookieParser());

  // Apply general rate limit to /api routes while keeping /health probes unthrottled
  if (env.NODE_ENV !== 'test') {
    app.use(
      '/api',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.use(healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/tenants', tenantRouter);
  app.use('/api/hosts', hostRouter);
  app.use('/api/vms', vmRouter);
  app.use('/api', configRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
