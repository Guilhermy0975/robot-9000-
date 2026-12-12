// =============================================================================
// Protex — comandos de proteção
// =============================================================================
// Os mesmos handlers servem a API REST (/protex/*), o CLI (cli.js) e o app.
// Cada comando recebe (db, userId, args, { source }) e devolve
// { ok, message, data }. Todo comando fica registrado em protex_logs.
// =============================================================================
const store = require('./store');
const { computeRiskScore, riskLevel } = require('./spamEngine');
const notifier = require('./notifier');
const { normalizeNumber, normalizeSender } = require('../utils/phone');
const { HttpError } = require('../utils/errors');

const PANIC_HOURS = 24;
const MAX_SHIELD_HOURS = 72;

const fmt = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** Aceita número de telefone ou remetente alfanumérico (ex.: "IFOOD"). */
function parseNumber(value) {
  const n = normalizeNumber(String(value ?? '')) || normalizeSender(String(value ?? ''));
  if (!n) throw new HttpError(400, 'Número inválido. Use o formato +5511999990000, 11999990000 ou o nome do remetente.');
  return n;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/** protex shield on [horas] */
function shieldOn(db, userId, { hours } = {}) {
  const settings = store.getSettings(db, userId);
  const h = hours === undefined || hours === null || hours === '' ? settings.defaultShieldHours : Number(hours);
  if (!Number.isFinite(h) || h <= 0 || h > MAX_SHIELD_HOURS) {
    throw new HttpError(400, `Horas inválidas. Use um valor entre 1 e ${MAX_SHIELD_HOURS}.`);
  }
  const until = Date.now() + h * store.HOUR;
  store.setShield(db, userId, until, 'normal');
  return {
    message: `Modo Blindagem ativo por ${h}h (até ${fmt(until)}). Só contatos confiáveis passam.`,
    data: { active: true, until, level: 'normal', hours: h },
  };
}

/** protex shield off */
function shieldOff(db, userId) {
  store.setShield(db, userId, null, null);
  store.setTempBlock(db, userId, null);
  return { message: 'Modo Blindagem desativado.', data: { active: false } };
}

/** protex block <numero> */
function block(db, userId, { number, reason } = {}) {
  const n = parseNumber(number);
  store.addBlocked(db, userId, n, reason ? String(reason).slice(0, 200) : null);
  return { message: `${n} bloqueado.`, data: { number: n } };
}

/** protex unblock <numero> */
function unblock(db, userId, { number } = {}) {
  const n = parseNumber(number);
  if (!store.removeBlocked(db, userId, n)) throw new HttpError(404, `${n} não está na lista de bloqueio.`);
  return { message: `${n} desbloqueado.`, data: { number: n } };
}

/** protex whitelist add <numero> */
function whitelistAdd(db, userId, { number, label } = {}) {
  const n = parseNumber(number);
  store.addWhitelist(db, userId, n, label ? String(label).slice(0, 60) : null);
  return { message: `${n} adicionado aos contatos confiáveis.`, data: { number: n } };
}

/** protex whitelist remove <numero> */
function whitelistRemove(db, userId, { number } = {}) {
  const n = parseNumber(number);
  if (!store.removeWhitelist(db, userId, n)) throw new HttpError(404, `${n} não está nos contatos confiáveis.`);
  return { message: `${n} removido dos contatos confiáveis.`, data: { number: n } };
}

/** protex status — score + estado atual */
function status(db, userId) {
  const now = Date.now();
  const settings = store.getSettings(db, userId);
  const shieldActive = Boolean(settings.shieldUntil && settings.shieldUntil > now);
  const tempActive = Boolean(settings.tempBlockUntil && settings.tempBlockUntil > now);
  const stats = store.getStats(db, userId, now);
  const score = computeRiskScore({ ...stats, shieldActive });
  const level = riskLevel(score);

  const lines = [
    `Score de risco: ${score}/100 (${level.label})`,
    shieldActive
      ? `Blindagem: ATIVA${settings.shieldLevel === 'max' ? ' (máxima)' : ''} até ${fmt(settings.shieldUntil)}`
      : 'Blindagem: desligada',
    tempActive ? `Bloqueio automático: ativo até ${fmt(settings.tempBlockUntil)}` : 'Bloqueio automático: inativo',
    `SMS bloqueados: ${stats.smsBlocked} · Ligações bloqueadas: ${stats.callsBlocked}`,
  ];

  return {
    message: lines.join('\n'),
    data: {
      score,
      ...level,
      shield: { active: shieldActive, until: shieldActive ? settings.shieldUntil : null, level: shieldActive ? settings.shieldLevel : null },
      tempBlock: { active: tempActive, until: tempActive ? settings.tempBlockUntil : null },
      stats,
      whitelistCount: store.listWhitelist(db, userId).length,
      blockedCount: store.listBlocked(db, userId).length,
    },
  };
}

/** protex scan — analisa a exposição do número com base no histórico */
function scan(db, userId) {
  const now = Date.now();
  const since = now - 30 * store.DAY;
  const q = (sql, ...a) => db.prepare(sql).all(userId, ...a);

  const totals = db.prepare(`SELECT COUNT(*) AS total,
        SUM(is_otp) AS otp,
        SUM(CASE WHEN action = 'blocked' THEN 1 ELSE 0 END) AS blocked,
        SUM(alert) AS attacks,
        COUNT(DISTINCT sender) AS senders
      FROM events WHERE user_id = ? AND created_at > ?`).get(userId, since);

  const topSenders = q(`SELECT sender, COUNT(*) AS count FROM events
      WHERE user_id = ? AND created_at > ? GROUP BY sender ORDER BY count DESC LIMIT 5`, since);

  const byRule = q(`SELECT rule, COUNT(*) AS count FROM events
      WHERE user_id = ? AND created_at > ? AND action = 'blocked' GROUP BY rule ORDER BY count DESC`, since);

  // Exposição: quanto o número parece estar circulando em listas de ataque
  const otp = totals.otp || 0;
  const senders = totals.senders || 0;
  const attacks = totals.attacks || 0;
  const exposure = Math.min(100, Math.round(otp * 1.2 + Math.max(0, senders - 10) * 1.5 + attacks * 12));
  const level = riskLevel(exposure);

  const tips = [];
  if (attacks > 0) tips.push('Seu número já sofreu ataque: deixe o bloqueio automático ligado e revise os contatos confiáveis.');
  if (otp > 20) tips.push('Muitos códigos de verificação recebidos: ative a verificação em duas etapas por app (não por SMS) nas suas contas.');
  if (byRule.some((r) => r.rule === 'high_risk_prefix')) tips.push('Você recebe contatos de prefixos internacionais de risco: não retorne ligações perdidas desconhecidas.');
  if (store.listWhitelist(db, userId).length === 0) tips.push('Cadastre seus contatos principais na lista de confiáveis antes de usar o Modo Blindagem.');
  if (tips.length === 0) tips.push('Nenhum sinal forte de exposição nos últimos 30 dias. Continue com a proteção ligada.');

  return {
    message: `Exposição do número: ${exposure}/100 (${level.label}). ${totals.total} contatos em 30 dias, ${attacks} ataque(s) detectado(s).`,
    data: {
      exposure, ...level,
      last30d: { total: totals.total, otp, blocked: totals.blocked || 0, attacks, distinctSenders: senders },
      topSenders, blockedByRule: byRule, tips,
    },
  };
}

/** protex panic — blindagem máxima por 24h + aviso aos contatos confiáveis */
function panic(db, userId) {
  const until = Date.now() + PANIC_HOURS * store.HOUR;
  store.setShield(db, userId, until, 'max');
  const user = store.findUserById(db, userId);
  const contacts = store.listWhitelist(db, userId).filter((c) => c.notify_on_panic === 1);
  const notified = notifier.notifyTrustedContacts(user, contacts);
  return {
    message: `MODO PÂNICO: blindagem máxima até ${fmt(until)}. ${notified.length} contato(s) avisado(s) (simulado).`,
    data: { active: true, until, level: 'max', notified },
  };
}

/** protex report <evento_id> — marca falso positivo e libera o remetente */
function report(db, userId, { eventId } = {}) {
  const id = Number(eventId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'ID de evento inválido.');
  const event = store.getEvent(db, userId, id);
  if (!event) throw new HttpError(404, `Evento ${id} não encontrado.`);
  if (event.action !== 'blocked') throw new HttpError(400, `Evento ${id} não foi bloqueado, então não é falso positivo.`);
  store.markFalsePositive(db, userId, id);
  // O remetente passa a ser confiável para não ser bloqueado de novo
  // (se já for, mantemos o nome que o usuário deu)
  const already = store.listWhitelist(db, userId).some((c) => c.number === event.sender);
  if (!already) store.addWhitelist(db, userId, event.sender, 'Falso positivo');
  return {
    message: `Evento ${id} marcado como falso positivo. ${event.sender} agora é um contato confiável.`,
    data: { eventId: id, sender: event.sender },
  };
}

// ---------------------------------------------------------------------------
// Catálogo de comandos (usado pelo dispatcher, CLI e tela Protex do app)
// ---------------------------------------------------------------------------
const COMMANDS = {
  'shield on':        { handler: shieldOn,        usage: 'protex shield on [horas]',          description: 'Ativa o Modo Blindagem', method: 'POST',   path: '/protex/shield' },
  'shield off':       { handler: shieldOff,       usage: 'protex shield off',                 description: 'Desativa a blindagem', method: 'DELETE', path: '/protex/shield' },
  'block':            { handler: block,           usage: 'protex block <numero>',             description: 'Bloqueia um número específico', method: 'POST', path: '/protex/block' },
  'unblock':          { handler: unblock,         usage: 'protex unblock <numero>',           description: 'Remove um bloqueio', method: 'DELETE', path: '/protex/block/:num' },
  'whitelist add':    { handler: whitelistAdd,    usage: 'protex whitelist add <numero>',     description: 'Adiciona aos contatos confiáveis', method: 'POST', path: '/protex/whitelist' },
  'whitelist remove': { handler: whitelistRemove, usage: 'protex whitelist remove <numero>',  description: 'Remove dos contatos confiáveis', method: 'DELETE', path: '/protex/whitelist/:num' },
  'status':           { handler: status,          usage: 'protex status',                     description: 'Mostra score e status atual', method: 'GET', path: '/protex/status' },
  'scan':             { handler: scan,            usage: 'protex scan',                       description: 'Analisa a exposição do número', method: 'POST', path: '/protex/scan' },
  'panic':            { handler: panic,           usage: 'protex panic',                      description: 'Blindagem máxima (24h) + avisa contatos', method: 'POST', path: '/protex/panic' },
  'report':           { handler: report,          usage: 'protex report <evento_id>',         description: 'Marca evento como falso positivo', method: 'POST', path: '/protex/report/:id' },
};

/**
 * Executa um comando Protex e registra o resultado em protex_logs.
 * @param {string} command  chave de COMMANDS (ex.: 'shield on')
 */
function run(db, userId, command, args = {}, { source = 'api' } = {}) {
  const entry = COMMANDS[command];
  if (!entry) throw new HttpError(404, `Comando desconhecido: ${command}`);
  try {
    const out = entry.handler(db, userId, args);
    store.logProtex(db, { userId, command, args, source, ok: true, message: out.message });
    return { ok: true, command, ...out };
  } catch (err) {
    store.logProtex(db, { userId, command, args, source, ok: false, message: err.message });
    throw err;
  }
}

module.exports = { COMMANDS, run, PANIC_HOURS, MAX_SHIELD_HOURS };
