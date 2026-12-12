// Webhook do gateway de SMS (simulado, no formato do Twilio).
//
// POST /webhook/sms   corpo JSON { to, from, body }  ou form do Twilio { To, From, Body }
// POST /webhook/call  corpo JSON { to, from }        ou form do Twilio { To, From }
//
// Segurança: o gateway precisa mandar o cabeçalho x-webhook-secret.
// (Com Twilio real, valide a assinatura X-Twilio-Signature — ver README, v2.)
const crypto = require('crypto');
const express = require('express');
const { z } = require('zod');
const config = require('../config');
const store = require('../services/store');
const { processIncoming } = require('../services/inbox');
const { validate } = require('../middleware/validate');
const { normalizeUserPhone, normalizeSender } = require('../utils/phone');
const { HttpError } = require('../utils/errors');
const { toDto } = require('./events');

const router = express.Router();

// Comparação em tempo constante para não vazar o segredo por medição de tempo
function checkSecret(req, _res, next) {
  const given = Buffer.from(req.get('x-webhook-secret') || '');
  const expected = Buffer.from(config.webhookSecret);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return next(new HttpError(401, 'Webhook não autorizado.'));
  }
  return next();
}

// Aceita os nomes do Twilio (To/From/Body) e os nomes simples (to/from/body)
function normalizeBody(req, _res, next) {
  const b = req.body || {};
  req.body = { to: b.to ?? b.To, from: b.from ?? b.From, body: b.body ?? b.Body };
  next();
}

const schema = z.object({
  to: z.string().trim().min(8).max(20),
  from: z.string().trim().min(1).max(30),
  body: z.string().max(1600).optional(),
});

function handler(type) {
  return (req, res) => {
    const db = req.app.locals.db;
    const { to, from, body } = req.valid.body;
    const phone = normalizeUserPhone(to);
    const sender = normalizeSender(from);
    if (!phone || !sender) throw new HttpError(400, 'Campos "to" ou "from" inválidos.');

    const user = store.findUserByPhone(db, phone);
    // Número que não usa o app: devolvemos 404 e não guardamos nada
    if (!user) throw new HttpError(404, 'Número de destino não cadastrado.');

    const { event, decision } = processIncoming(db, {
      userId: user.id,
      type,
      sender,
      body: type === 'sms' ? body : undefined,
    });

    res.json({
      action: decision.action, // 'allowed' entrega; 'blocked' descarta
      rule: decision.rule,
      reason: decision.reason,
      alert: decision.alert,
      event: toDto(event),
    });
  };
}

router.use(express.urlencoded({ extended: false, limit: '20kb' })); // formato do Twilio
router.post('/sms', checkSecret, normalizeBody, validate(schema), handler('sms'));
router.post('/call', checkSecret, normalizeBody, validate(schema), handler('call'));

module.exports = router;
