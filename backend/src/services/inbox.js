// Processa um SMS/ligação recebido: roda o motor, salva o evento e,
// se houver ataque, liga o bloqueio temporário.
const store = require('./store');
const { analyze } = require('./spamEngine');
const notifier = require('./notifier');

/**
 * @param {Database} db
 * @param {{ userId: number, type: 'sms'|'call', sender: string, body?: string, receivedAt?: number }} input
 * @returns {{ event: object, decision: object }}
 */
function processIncoming(db, input) {
  const now = input.receivedAt ?? Date.now();

  // Transação: leitura do contexto + gravação ficam consistentes mesmo com
  // muitas mensagens chegando ao mesmo tempo (exatamente o cenário de ataque).
  const run = db.transaction(() => {
    const context = store.engineContext(db, input.userId, now);
    const decision = analyze({ ...input, receivedAt: now }, context);

    if (decision.tempBlockUntil) {
      store.setTempBlock(db, input.userId, decision.tempBlockUntil, now);
    }

    const event = store.insertEvent(db, {
      userId: input.userId,
      type: input.type,
      sender: input.sender,
      body: input.body,
      isOtp: decision.isOtp,
      action: decision.action,
      rule: decision.rule,
      reason: decision.reason,
      alert: decision.alert,
      createdAt: now,
    });
    return { event, decision };
  });

  const result = run();
  if (result.decision.alert) {
    notifier.attackDetected(input.userId, result.decision);
  }
  return result;
}

module.exports = { processIncoming };
