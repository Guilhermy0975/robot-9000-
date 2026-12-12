// Validação de entrada com zod. Uso: router.post('/x', validate(schema), handler)
// O corpo validado fica em req.valid.
const { HttpError } = require('../utils/errors');

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[source] ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({ campo: i.path.join('.'), erro: i.message }));
      return next(new HttpError(400, 'Dados inválidos.', details));
    }
    req.valid = { ...(req.valid || {}), [source]: parsed.data };
    return next();
  };
}

module.exports = { validate };
