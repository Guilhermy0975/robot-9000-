// Autenticação por JWT (cabeçalho Authorization: Bearer <token>)
const jwt = require('jsonwebtoken');
const config = require('../config');
const { HttpError } = require('../utils/errors');

function signToken(user) {
  return jwt.sign({ sub: String(user.id), phone: user.phone }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
    algorithm: 'HS256',
  });
}

function requireAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new HttpError(401, 'Faça login para continuar.'));
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    req.userId = Number(payload.sub);
    return next();
  } catch {
    return next(new HttpError(401, 'Sessão expirada ou inválida. Entre de novo.'));
  }
}

module.exports = { signToken, requireAuth };
