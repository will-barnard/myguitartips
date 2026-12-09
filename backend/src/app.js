import express from 'express';
import health from './routes/health.js';
import authRoutes from './routes/auth.js';
import site from './routes/site.js';
import learn from './routes/learn.js';
import store from './routes/store.js';
import admin from './routes/admin/index.js';
import { errorHandler } from './middleware/errors.js';
import { loadUser, checkOrigin } from './middleware/session.js';
import { notFound } from './lib/errors.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // nginx-proxy → frontend nginx → here.
  app.set('trust proxy', true);

  // No global body parser: each JSON route opts in (lib/http.js `json`) so
  // the phase-2 Stripe webhook can read its raw body.
  app.use('/api', health);
  app.use('/api', checkOrigin, loadUser);
  app.use('/api/auth', authRoutes);
  app.use('/api/site', site);
  app.use('/api/learn', learn);
  app.use('/api/store', store);
  app.use('/api/admin', admin);

  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return app;
}
