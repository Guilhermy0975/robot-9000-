// Histórico de eventos: /events e /events/stats
const express = require('express');
const { z } = require('zod');
const store = require('../services/store');
const { computeRiskScore, riskLevel } = require('../services/spamEngine');
const { validate } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.enum(['allowed', 'blocked']).optional(),
  type: z.enum(['sms', 'call']).optional(),
});

// Formato enviado ao app
const toDto = (e) => ({
  id: e.id,
  type: e.type,
  sender: e.sender,
  body: e.body,
  isOtp: e.is_otp === 1,
  action: e.action,
  rule: e.rule,
  reason: e.reason,
  alert: e.alert === 1,
  falsePositive: e.false_positive === 1,
  createdAt: e.created_at,
});

// GET /events?action=blocked&type=sms&limit=50&offset=0
router.get('/', validate(listSchema, 'query'), (req, res) => {
  const events = store.listEvents(req.app.locals.db, req.userId, req.valid.query);
  res.json({ events: events.map(toDto) });
});

// GET /events/stats — números do dashboard
router.get('/stats', (req, res) => {
  const db = req.app.locals.db;
  const now = Date.now();
  const settings = store.getSettings(db, req.userId);
  const shieldActive = Boolean(settings.shieldUntil && settings.shieldUntil > now);
  const stats = store.getStats(db, req.userId, now);
  const score = computeRiskScore({ ...stats, shieldActive });
  res.json({
    smsBlocked: stats.smsBlocked,
    callsBlocked: stats.callsBlocked,
    blocked24h: stats.blocked24h,
    alerts7d: stats.alerts7d,
    risk: { score, ...riskLevel(score) },
    shield: { active: shieldActive, until: shieldActive ? settings.shieldUntil : null, level: shieldActive ? settings.shieldLevel : null },
    tempBlock: {
      active: Boolean(settings.tempBlockUntil && settings.tempBlockUntil > now),
      until: settings.tempBlockUntil && settings.tempBlockUntil > now ? settings.tempBlockUntil : null,
    },
  });
});

// ---------------------------------------------------------------------------
// Proteção no aparelho (módulo nativo Android)
// ---------------------------------------------------------------------------

// GET /events/device-config — tudo o que o celular precisa para decidir sozinho
router.get('/device-config', (req, res) => {
  const db = req.app.locals.db;
  const now = Date.now();
  const s = store.getSettings(db, req.userId);
  res.json({
    config: {
      otpLimit: s.otpLimit,
      otpWindowSec: s.otpWindowSec,
      senderLimit: s.senderLimit,
      senderWindowSec: s.senderWindowSec,
      tempBlockMinutes: s.tempBlockMinutes,
      blockHighRisk: s.blockHighRisk,
      extraPrefixes: s.extraPrefixes,
      shieldUntil: s.shieldUntil && s.shieldUntil > now ? s.shieldUntil : null,
      tempBlockUntil: s.tempBlockUntil && s.tempBlockUntil > now ? s.tempBlockUntil : null,
      whitelist: store.listWhitelist(db, req.userId).map((w) => w.number),
      blocked: store.listBlocked(db, req.userId).map((b) => b.number),
      syncedAt: now,
    },
  });
});

const deviceEventSchema = z.object({
  localId: z.string().min(8).max(64),
  type: z.enum(['sms', 'call']),
  sender: z.string().trim().min(1).max(30),
  body: z.string().max(160).nullish(),
  isOtp: z.boolean().default(false),
  action: z.enum(['allowed', 'blocked']),
  rule: z.string().max(40).nullish(),
  reason: z.string().max(200).nullish(),
  alert: z.boolean().default(false),
  // Não aceita datas no futuro nem com mais de 30 dias
  createdAt: z.number().int().refine((t) => t <= Date.now() + 60_000 && t > Date.now() - 30 * 86_400_000, 'Data inválida'),
});

// POST /events/device — o app envia os bloqueios feitos no celular
router.post('/device', validate(z.object({ events: z.array(deviceEventSchema).max(200) })), (req, res) => {
  const accepted = store.insertDeviceEvents(req.app.locals.db, req.userId, req.valid.body.events);
  res.json({ accepted });
});

module.exports = router;
module.exports.toDto = toDto;
