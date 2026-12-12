// Tratamento central de erros: responde sempre em JSON e nunca vaza stack trace.
const { HttpError } = require('../utils/errors');

function notFound(_req, _res, next) {
  next(new HttpError(404, 'Rota não encontrada.'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  // JSON malformado no corpo da requisição
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Requisição grande demais.' });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  console.error('[ERRO]', err);
  return res.status(500).json({ error: 'Erro interno. Tente de novo.' });
}

module.exports = { notFound, errorHandler };
