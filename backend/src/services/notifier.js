// Notificações SIMULADAS: no MVP só escrevemos no console.
// Na v2, troque por push (Expo Notifications) e SMS/WhatsApp real (Twilio).

const silent = () => process.env.NODE_ENV === 'test';

function attackDetected(userId, decision) {
  if (silent()) return;
  console.log(`[ALERTA] Usuário ${userId}: ataque de multi-spam detectado. ${decision.reason}`);
}

/**
 * Avisa contatos de confiança que o usuário acionou o pânico.
 * Retorna a lista de quem "foi avisado" (simulado).
 */
function notifyTrustedContacts(user, contacts) {
  const message = `${user.name || user.phone} ativou o Modo Pânico no Guizhrei e pode estar sob ataque. ` +
    'Se precisar falar com essa pessoa, ligue de um número já salvo nos contatos dela.';
  for (const c of contacts) {
    if (!silent()) console.log(`[SIMULADO] Aviso para ${c.label || c.number} (${c.number}): ${message}`);
  }
  return contacts.map((c) => ({ number: c.number, label: c.label, simulated: true }));
}

module.exports = { attackDetected, notifyTrustedContacts };
