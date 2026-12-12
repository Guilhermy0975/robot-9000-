// Formatação de datas e textos para exibição

export function formatDateTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

export function formatUntil(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `hoje às ${time}` : `${d.toLocaleDateString('pt-BR')} às ${time}`;
}

// Nomes das regras do motor, para o histórico
export const ruleLabels = {
  otp_rate: 'Avalanche de códigos',
  sender_burst: 'Muitos remetentes',
  high_risk_prefix: 'Prefixo de risco',
  shield: 'Modo Blindagem',
  temp_block: 'Bloqueio automático',
  manual_block: 'Bloqueado por você',
  whitelist: 'Contato confiável',
};
