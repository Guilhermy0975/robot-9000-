// Ponto de entrada da API: npm run dev
const config = require('./config');
const { getDb } = require('./db');
const { createApp } = require('./app');

const db = getDb();
const app = createApp(db);

app.listen(config.port, () => {
  console.log(`Guizhrei API rodando em http://localhost:${config.port}`);
  if (!config.isProd) {
    console.log('Modo desenvolvimento: usando segredos padrão se o .env não definir.');
  }
});
