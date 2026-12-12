// Rotas de cadastro e login: /auth/register, /auth/login, /auth/me
const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const store = require('../services/store');
const { validate } = require('../middleware/validate');
const { signToken, requireAuth } = require('../middleware/auth');
const { normalizeUserPhone } = require('../utils/phone');
const { HttpError } = require('../utils/errors');

const router = express.Router();
const BCRYPT_ROUNDS = 12;
// Hash fixo usado quando o telefone não existe, para o login levar o mesmo tempo
// nos dois casos (evita descobrir quais números têm conta).
const DUMMY_HASH = bcrypt.hashSync('senha-que-nao-existe', BCRYPT_ROUNDS);

const phoneField = z.string().trim().min(8).max(20)
  .refine((v) => normalizeUserPhone(v) !== null, 'Telefone brasileiro inválido (use DDD + número)');

const registerSchema = z.object({
  phone: phoneField,
  // bcrypt só considera os primeiros 72 bytes
  password: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres').max(72),
  name: z.string().trim().min(1).max(60).optional(),
});

const loginSchema = z.object({
  phone: phoneField,
  password: z.string().min(1).max(72),
});

const publicUser = (u) => ({ id: u.id, phone: u.phone, name: u.name });

router.post('/register', validate(registerSchema), async (req, res) => {
  const db = req.app.locals.db;
  const { password, name } = req.valid.body;
  const phone = normalizeUserPhone(req.valid.body.phone);

  if (store.findUserByPhone(db, phone)) {
    throw new HttpError(409, 'Este telefone já tem conta. Faça login.');
  }
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const now = Date.now();
  const user = db.transaction(() => {
    const info = db.prepare('INSERT INTO users (phone, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(phone, name ?? null, hash, now);
    store.createDefaultSettings(db, info.lastInsertRowid, now);
    return store.findUserById(db, info.lastInsertRowid);
  })();

  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

router.post('/login', validate(loginSchema), async (req, res) => {
  const db = req.app.locals.db;
  const phone = normalizeUserPhone(req.valid.body.phone);
  const user = store.findUserByPhone(db, phone);
  const ok = await bcrypt.compare(req.valid.body.password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    throw new HttpError(401, 'Telefone ou senha incorretos.');
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  const user = store.findUserById(req.app.locals.db, req.userId);
  if (!user) throw new HttpError(404, 'Usuário não encontrado.');
  res.json({ user: publicUser(user) });
});

module.exports = router;
