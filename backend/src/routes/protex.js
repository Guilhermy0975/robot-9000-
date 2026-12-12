// Rotas REST dos comandos Protex (/protex/*) e o atalho /shield.
const express = require('express');
const { z } = require('zod');
const protex = require('../services/protex');
const store = require('../services/store');
const { validate } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');

// O app envia "x-client: app" para os logs registrarem a origem certa
const sourceOf = (req) => (req.get('x-client') === 'app' ? 'app' : 'api');
const exec = (req, command, args) =>
  protex.run(req.app.locals.db, req.userId, command, args, { source: sourceOf(req) });

const shieldSchema = z.object({ hours: z.number().positive().max(protex.MAX_SHIELD_HOURS).optional() });
const numberSchema = z.object({
  number: z.string().trim().min(3).max(20),
  reason: z.string().trim().max(200).optional(),
  label: z.string().trim().max(60).optional(),
});

// ---------------- /protex ----------------
const router = express.Router();
router.use(requireAuth);

// Lista de comandos disponíveis (a tela Protex do app usa isto)
router.get('/commands', (_req, res) => {
  res.json({
    commands: Object.entries(protex.COMMANDS).map(([name, c]) => ({
      name, usage: c.usage, description: c.description, method: c.method, path: c.path,
    })),
  });
});

router.post('/shield', validate(shieldSchema), (req, res) => res.json(exec(req, 'shield on', req.valid.body)));
router.delete('/shield', (req, res) => res.json(exec(req, 'shield off', {})));

router.post('/block', validate(numberSchema), (req, res) => res.json(exec(req, 'block', req.valid.body)));
router.delete('/block/:num', (req, res) => res.json(exec(req, 'unblock', { number: req.params.num })));

router.post('/whitelist', validate(numberSchema), (req, res) => res.json(exec(req, 'whitelist add', req.valid.body)));
router.delete('/whitelist/:num', (req, res) => res.json(exec(req, 'whitelist remove', { number: req.params.num })));

router.get('/status', (req, res) => res.json(exec(req, 'status', {})));
router.post('/scan', (req, res) => res.json(exec(req, 'scan', {})));
router.post('/panic', (req, res) => res.json(exec(req, 'panic', {})));
router.post('/report/:id', (req, res) => res.json(exec(req, 'report', { eventId: req.params.id })));

// Últimos comandos executados
router.get('/logs', (req, res) => {
  res.json({ logs: store.listProtexLogs(req.app.locals.db, req.userId, 30) });
});

// ---------------- /shield (atalho pedido no MVP) ----------------
const shieldRouter = express.Router();
shieldRouter.use(requireAuth);
shieldRouter.get('/', (req, res) => {
  const { data } = protex.run(req.app.locals.db, req.userId, 'status', {}, { source: sourceOf(req) });
  res.json({ shield: data.shield });
});
shieldRouter.post('/', validate(shieldSchema), (req, res) => res.json(exec(req, 'shield on', req.valid.body)));
shieldRouter.delete('/', (req, res) => res.json(exec(req, 'shield off', {})));

module.exports = { protexRouter: router, shieldRouter };
