// npm run migrate — cria as tabelas no banco configurado em DB_PATH.
const config = require('../config');
const { openDb } = require('./index');

const db = openDb();
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((t) => t.name);

console.log(`Banco pronto em ${config.dbPath}`);
console.log(`Tabelas: ${tables.join(', ')}`);
db.close();
