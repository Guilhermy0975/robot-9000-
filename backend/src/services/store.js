// Acesso a dados usado pela API, pelo CLI e pelo webhook.
// Mantém as consultas SQL em um só lugar.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Cria a linha de configurações padrão de um usuário recém-cadastrado. */
function createDefaultSettings(db, userId, now = Date.now()) {
  db.prepare('INSERT OR IGNORE INTO settings (user_id, updated_at) VALUES (?, ?)').run(userId, now);
}

function findUserByPhone(db, phone) {
  return db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
}

function findUserById(db, id) {
  return db.prepare('SELECT id, phone, name, created_at FROM users WHERE id = ?').get(id);
}

/** Lê as configurações já no formato que o motor espera (camelCase). */
function getSettings(db, userId) {
  const row = db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
  if (!row) return null;
  let extraPrefixes = [];
  try {
    extraPrefixes = JSON.parse(row.extra_prefixes);
  } catch {
    extraPrefixes = [];
  }
  return {
    otpLimit: row.otp_limit,
    otpWindowSec: row.otp_window_sec,
    senderLimit: row.sender_limit,
    senderWindowSec: row.sender_window_sec,
    tempBlockMinutes: row.temp_block_minutes,
    blockHighRisk: row.block_high_risk === 1,
    extraPrefixes,
    defaultShieldHours: row.default_shield_hours,
    shieldUntil: row.shield_until,
    shieldLevel: row.shield_level,
    tempBlockUntil: row.temp_block_until,
  };
}

/** Atualiza só os campos editáveis pelo usuário. */
function updateSettings(db, userId, patch, now = Date.now()) {
  const map = {
    otpLimit: 'otp_limit',
    otpWindowSec: 'otp_window_sec',
    senderLimit: 'sender_limit',
    senderWindowSec: 'sender_window_sec',
    tempBlockMinutes: 'temp_block_minutes',
    blockHighRisk: 'block_high_risk',
    extraPrefixes: 'extra_prefixes',
    defaultShieldHours: 'default_shield_hours',
  };
  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(map)) {
    if (patch[key] === undefined) continue;
    let value = patch[key];
    if (key === 'blockHighRisk') value = value ? 1 : 0;
    if (key === 'extraPrefixes') value = JSON.stringify(value);
    sets.push(`${column} = ?`); // nomes de coluna vêm do mapa fixo acima, nunca do usuário
    values.push(value);
  }
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    values.push(now, userId);
    db.prepare(`UPDATE settings SET ${sets.join(', ')} WHERE user_id = ?`).run(...values);
  }
  return getSettings(db, userId);
}

function setShield(db, userId, until, level, now = Date.now()) {
  db.prepare('UPDATE settings SET shield_until = ?, shield_level = ?, updated_at = ? WHERE user_id = ?')
    .run(until, level, now, userId);
}

function setTempBlock(db, userId, until, now = Date.now()) {
  db.prepare('UPDATE settings SET temp_block_until = ?, updated_at = ? WHERE user_id = ?')
    .run(until, now, userId);
}

// ---------- Whitelist ----------
function listWhitelist(db, userId) {
  return db.prepare('SELECT id, number, label, notify_on_panic, created_at FROM whitelist WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId);
}

function addWhitelist(db, userId, number, label = null, now = Date.now()) {
  db.prepare(`INSERT INTO whitelist (user_id, number, label, created_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (user_id, number) DO UPDATE SET label = COALESCE(excluded.label, whitelist.label)`)
    .run(userId, number, label, now);
  // Quem é confiável não pode continuar bloqueado
  db.prepare('DELETE FROM blocked_numbers WHERE user_id = ? AND number = ?').run(userId, number);
}

function removeWhitelist(db, userId, number) {
  return db.prepare('DELETE FROM whitelist WHERE user_id = ? AND number = ?').run(userId, number).changes > 0;
}

// ---------- Bloqueio manual ----------
function listBlocked(db, userId) {
  return db.prepare('SELECT id, number, reason, created_at FROM blocked_numbers WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId);
}

function addBlocked(db, userId, number, reason = null, now = Date.now()) {
  db.prepare(`INSERT INTO blocked_numbers (user_id, number, reason, created_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (user_id, number) DO UPDATE SET reason = COALESCE(excluded.reason, blocked_numbers.reason)`)
    .run(userId, number, reason, now);
  db.prepare('DELETE FROM whitelist WHERE user_id = ? AND number = ?').run(userId, number);
}

function removeBlocked(db, userId, number) {
  return db.prepare('DELETE FROM blocked_numbers WHERE user_id = ? AND number = ?').run(userId, number).changes > 0;
}

// ---------- Eventos ----------
function insertEvent(db, e) {
  const info = db.prepare(`INSERT INTO events
      (user_id, type, sender, body, is_otp, action, rule, reason, alert, created_at)
      VALUES (@userId, @type, @sender, @body, @isOtp, @action, @rule, @reason, @alert, @createdAt)`)
    .run({ ...e, isOtp: e.isOtp ? 1 : 0, alert: e.alert ? 1 : 0, body: e.body ?? null });
  return getEvent(db, e.userId, info.lastInsertRowid);
}

/**
 * Grava eventos decididos no aparelho Android. Ignora os que já chegaram
 * (mesmo device_event_id), então o app pode reenviar sem duplicar.
 * @returns {string[]} IDs locais aceitos (novos ou já existentes)
 */
function insertDeviceEvents(db, userId, events) {
  const stmt = db.prepare(`INSERT OR IGNORE INTO events
      (user_id, type, sender, body, is_otp, action, rule, reason, alert, source, device_event_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'device', ?, ?)`);
  const run = db.transaction((list) => {
    for (const e of list) {
      stmt.run(userId, e.type, e.sender, e.body ?? null, e.isOtp ? 1 : 0, e.action,
        e.rule ?? null, e.reason ?? null, e.alert ? 1 : 0, e.localId, e.createdAt);
    }
  });
  run(events);
  return events.map((e) => e.localId);
}

function getEvent(db, userId, id) {
  return db.prepare('SELECT * FROM events WHERE user_id = ? AND id = ?').get(userId, id);
}

function listEvents(db, userId, { limit = 50, offset = 0, action, type } = {}) {
  const where = ['user_id = ?'];
  const values = [userId];
  if (action) { where.push('action = ?'); values.push(action); }
  if (type) { where.push('type = ?'); values.push(type); }
  const sql = `SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`;
  return db.prepare(sql).all(...values, limit, offset);
}

function markFalsePositive(db, userId, id) {
  return db.prepare('UPDATE events SET false_positive = 1 WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
}

/** Eventos recentes no formato que o motor espera. */
function recentForEngine(db, userId, since) {
  return db.prepare('SELECT type, sender, is_otp, created_at FROM events WHERE user_id = ? AND created_at > ?')
    .all(userId, since)
    .map((r) => ({ type: r.type, sender: r.sender, isOtp: r.is_otp === 1, createdAt: r.created_at }));
}

/** Monta todo o contexto do motor para um usuário. */
function engineContext(db, userId, now = Date.now()) {
  const settings = getSettings(db, userId);
  const longest = Math.max(settings.otpWindowSec, settings.senderWindowSec) * 1000;
  return {
    settings,
    whitelist: listWhitelist(db, userId).map((w) => w.number),
    blocked: listBlocked(db, userId).map((b) => b.number),
    recent: recentForEngine(db, userId, now - longest),
  };
}

/** Números agregados para o dashboard e para o score de risco. */
function getStats(db, userId, now = Date.now()) {
  const one = (sql, ...args) => db.prepare(sql).get(userId, ...args).n;
  return {
    smsBlocked: one("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND type = 'sms' AND action = 'blocked'"),
    callsBlocked: one("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND type = 'call' AND action = 'blocked'"),
    blocked24h: one("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND action = 'blocked' AND created_at > ?", now - DAY),
    otp24h: one('SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND is_otp = 1 AND created_at > ?', now - DAY),
    alerts7d: one('SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND alert = 1 AND created_at > ?', now - 7 * DAY),
    distinctSenders24h: one('SELECT COUNT(DISTINCT sender) AS n FROM events WHERE user_id = ? AND created_at > ?', now - DAY),
    highRisk7d: one("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND rule = 'high_risk_prefix' AND created_at > ?", now - 7 * DAY),
    falsePositives: one('SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND false_positive = 1'),
  };
}

// ---------- Logs Protex ----------
function logProtex(db, { userId, command, args = {}, source = 'api', ok = true, message = null }, now = Date.now()) {
  db.prepare('INSERT INTO protex_logs (user_id, command, args, source, ok, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, command, JSON.stringify(args), source, ok ? 1 : 0, message, now);
}

function listProtexLogs(db, userId, limit = 20) {
  return db.prepare('SELECT * FROM protex_logs WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(userId, limit);
}

module.exports = {
  HOUR, DAY,
  createDefaultSettings, findUserByPhone, findUserById,
  getSettings, updateSettings, setShield, setTempBlock,
  listWhitelist, addWhitelist, removeWhitelist,
  listBlocked, addBlocked, removeBlocked,
  insertEvent, insertDeviceEvents, getEvent, listEvents, markFalsePositive,
  engineContext, getStats,
  logProtex, listProtexLogs,
};
