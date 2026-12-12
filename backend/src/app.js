// Monta o app Express (separado do server.js para os testes usarem sem abrir porta).
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const authRoutes = require('./routes/auth');
const eventRoutes = require('./routes/events');
const settingsRoutes = require('./routes/settings');
const { protexRouter, shieldRouter } = require('./routes/protex');
const webhookRoutes = require('./routes/webhook');
const { notFound, errorHandler } = require('./middleware/errors');

function createApp(db) {
  const app = express();
  app.locals.db = db;

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '20kb' }));

  // Limite contra tentativa de adivinhar senha: 20 tentativas a cada 15 min por IP
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos.' },
  });

  app.get('/health', (_req, res) => res.json({ ok: true, app: 'guizhrei' }));
  app.use('/auth', authLimiter, authRoutes);
  app.use('/events', eventRoutes);
  app.use('/settings', settingsRoutes);
  app.use('/shield', shieldRouter);
  app.use('/protex', protexRouter);
  app.use('/webhook', webhookRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
