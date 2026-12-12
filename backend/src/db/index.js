// Conexão com o SQLite e criação das tabelas.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('../config');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

/**
 * Abre (ou cria) o banco. Use ':memory:' nos testes.
 */
function openDb(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

/** Aplica o schema (idempotente: usa CREATE TABLE IF NOT EXISTS). */
function migrate(db) {
  db.exec(SCHEMA);

  // Bancos criados na versão anterior: adiciona as colunas novas
  const cols = db.prepare('PRAGMA table_info(events)').all().map((c) => c.name);
  if (!cols.includes('source')) db.exec("ALTER TABLE events ADD COLUMN source TEXT NOT NULL DEFAULT 'gateway'");
  if (!cols.includes('device_event_id')) db.exec('ALTER TABLE events ADD COLUMN device_event_id TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_events_device ON events (user_id, device_event_id)');
}

// Instância única usada pela API e pelo CLI
let shared;
function getDb() {
  if (!shared) shared = openDb();
  return shared;
}

module.exports = { openDb, migrate, getDb };
