// Configuração central lida das variáveis de ambiente (.env)
require('dotenv').config({ quiet: true });

const isProd = process.env.NODE_ENV === 'production';

// Em produção, recusamos subir sem segredos de verdade.
function required(name, devFallback) {
  const value = process.env[name];
  if (value && value.length > 0) return value;
  if (isProd) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return devFallback;
}

module.exports = {
  isProd,
  port: Number(process.env.PORT || 3000),
  jwtSecret: required('JWT_SECRET', 'dev-only-secret-nao-use-em-producao'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  webhookSecret: required('WEBHOOK_SECRET', 'dev-webhook-secret'),
  dbPath: process.env.DB_PATH || './data/guizhrei.db',
  cliPhone: process.env.CLI_PHONE || '+5511999990000',
};
