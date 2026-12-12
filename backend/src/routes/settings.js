// Configurações e listas: /settings, /settings/whitelist, /settings/blocked
const express = require('express');
const { z } = require('zod');
const store = require('../services/store');
const protex = require('../services/protex');
const { validate } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Limites com faixas seguras: nem tão baixos que bloqueiem tudo, nem tão altos que não protejam
const settingsSchema = z.object({
  otpLimit: z.number().int().min(1).max(50),
  otpWindowSec: z.number().int().min(10).max(3600),
  senderLimit: z.number().int().min(2).max(100),
  senderWindowSec: z.number().int().min(30).max(3600),
  tempBlockMinutes: z.number().int().min(1).max(1440),
  blockHighRisk: z.boolean(),
  extraPrefixes: z.array(z.string().regex(/^\+\d{1,6}$/, 'Prefixo no formato +225')).max(50),
  defaultShieldHours: z.number().int().min(1).max(protex.MAX_SHIELD_HOURS),
}).partial().strict();

const editable = (s) => ({
  otpLimit: s.otpLimit,
  otpWindowSec: s.otpWindowSec,
  senderLimit: s.senderLimit,
  senderWindowSec: s.senderWindowSec,
  tempBlockMinutes: s.tempBlockMinutes,
  blockHighRisk: s.blockHighRisk,
  extraPrefixes: s.extraPrefixes,
  defaultShieldHours: s.defaultShieldHours,
});

router.get('/', (req, res) => {
  res.json({ settings: editable(store.getSettings(req.app.locals.db, req.userId)) });
});

router.put('/', validate(settingsSchema), (req, res) => {
  const updated = store.updateSettings(req.app.locals.db, req.userId, req.valid.body);
  res.json({ settings: editable(updated) });
});

// Listas (leitura). Adicionar/remover passa pelos comandos Protex, que registram log.
router.get('/whitelist', (req, res) => {
  res.json({ whitelist: store.listWhitelist(req.app.locals.db, req.userId) });
});

router.get('/blocked', (req, res) => {
  res.json({ blocked: store.listBlocked(req.app.locals.db, req.userId) });
});

module.exports = router;
