// =============================================================================
// Motor de detecção de multi-spam (bombardeio de SMS/OTP e ligações)
// =============================================================================
// Funções PURAS: recebem a mensagem + o contexto (configurações, listas e
// histórico recente) e devolvem uma decisão. Não acessam banco nem rede,
// o que facilita os testes unitários.
//
// Ordem de decisão (a primeira que casar vence):
//   1. Whitelist                 → sempre permite
//   2. Bloqueio manual           → bloqueia
//   3. Modo Blindagem            → bloqueia todo desconhecido
//   4. Bloqueio temporário ativo → bloqueia desconhecidos (efeito de um ataque recente)
//   5. Prefixo internacional de alto risco → bloqueia
//   6. Rate limit de OTP         → >N SMS OTP em X segundos: alerta + bloqueio temporário
//   7. Remetentes em massa       → >N remetentes desconhecidos diferentes em X segundos
//   8. Caso contrário            → permite
// =============================================================================

/**
 * Prefixos internacionais com histórico de golpes "wangiri" (ligação que cai
 * para você retornar e pagar caro) e de SMS em massa. Lista inicial, ajuste à vontade.
 */
const HIGH_RISK_PREFIXES = [
  '+216', // Tunísia
  '+222', // Mauritânia
  '+223', // Mali
  '+225', // Costa do Marfim
  '+232', // Serra Leoa
  '+233', // Gana
  '+234', // Nigéria
  '+237', // Camarões
  '+243', // Rep. Dem. do Congo
  '+252', // Somália
  '+371', // Letônia (premium)
  '+375', // Belarus
  '+381', // Sérvia
  '+870', // Inmarsat (satélite)
  '+881', // Satélite global
  '+882', // Redes internacionais
  '+883', // Redes internacionais
];

// Palavras e padrões típicos de SMS com código de verificação
const OTP_KEYWORDS = [
  'codigo', 'code', 'verificacao', 'verification', 'verify', 'otp', 'token',
  'senha', 'pin', 'confirmacao', 'confirmation', 'autenticacao', 'acesso',
  'nao compartilhe', 'do not share', 'valido por', 'expira',
];

/** Remove acentos e passa para minúsculas, para comparar palavras. */
function simplify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Diz se um SMS parece um código de verificação (OTP).
 * Regra: tem uma sequência de 4 a 8 dígitos (ou "123-456") E uma palavra-chave.
 */
function isOtpMessage(body) {
  const text = simplify(body);
  if (!text) return false;
  const hasCode = /(?:^|\D)(\d{4,8}|\d{3}[- ]\d{3})(?:\D|$)/.test(text);
  const hasKeyword = OTP_KEYWORDS.some((k) => text.includes(k));
  return hasCode && hasKeyword;
}

/** Retorna o prefixo de alto risco que o remetente usa, ou null. */
function matchHighRiskPrefix(sender, extraPrefixes = []) {
  if (typeof sender !== 'string' || !sender.startsWith('+')) return null;
  const list = [...HIGH_RISK_PREFIXES, ...extraPrefixes];
  // Testa o prefixo mais longo primeiro (ex.: +8823 antes de +882)
  return list.sort((a, b) => b.length - a.length).find((p) => sender.startsWith(p)) || null;
}

/**
 * Analisa uma mensagem/ligação recebida.
 *
 * @param {object} message  { type: 'sms'|'call', sender: string, body?: string, receivedAt: number(ms) }
 * @param {object} context
 *   - settings: { otpLimit, otpWindowSec, senderLimit, senderWindowSec, tempBlockMinutes,
 *                 blockHighRisk, extraPrefixes[], shieldUntil, tempBlockUntil }
 *   - whitelist: string[]       números/remetentes confiáveis
 *   - blocked:   string[]       números bloqueados manualmente
 *   - recent:    Array<{ type, sender, isOtp, createdAt }>  eventos anteriores (qualquer ação)
 *
 * @returns {{ action: 'allowed'|'blocked', rule: string|null, reason: string,
 *             alert: boolean, isOtp: boolean, tempBlockUntil: number|null }}
 */
function analyze(message, context) {
  const now = message.receivedAt ?? Date.now();
  const s = context.settings;
  const whitelist = new Set(context.whitelist || []);
  const blocked = new Set(context.blocked || []);
  const recent = context.recent || [];
  const isOtp = message.type === 'sms' && isOtpMessage(message.body);

  const result = (action, rule, reason, extra = {}) => ({
    action, rule, reason, alert: false, isOtp, tempBlockUntil: null, ...extra,
  });

  // 1. Contato confiável passa sempre
  if (whitelist.has(message.sender)) {
    return result('allowed', 'whitelist', 'Contato na sua lista de confiáveis');
  }

  // 2. Bloqueio manual
  if (blocked.has(message.sender)) {
    return result('blocked', 'manual_block', 'Número bloqueado por você');
  }

  // 3. Modo Blindagem
  if (s.shieldUntil && s.shieldUntil > now) {
    return result('blocked', 'shield', 'Modo Blindagem ativo: só contatos confiáveis passam');
  }

  // 4. Bloqueio temporário criado por um ataque detectado há pouco
  if (s.tempBlockUntil && s.tempBlockUntil > now) {
    return result('blocked', 'temp_block', 'Bloqueio automático após ataque de multi-spam');
  }

  // 5. Prefixo internacional de alto risco
  if (s.blockHighRisk) {
    const prefix = matchHighRiskPrefix(message.sender, s.extraPrefixes);
    if (prefix) {
      return result('blocked', 'high_risk_prefix', `Prefixo internacional de alto risco (${prefix})`);
    }
  }

  const tempBlockUntil = now + s.tempBlockMinutes * 60 * 1000;

  // 6. Rate limit de OTP: conta os OTP na janela, incluindo o atual
  if (isOtp) {
    const since = now - s.otpWindowSec * 1000;
    const otpCount = recent.filter((e) => e.isOtp && e.createdAt > since).length + 1;
    if (otpCount > s.otpLimit) {
      return result(
        'blocked',
        'otp_rate',
        `${otpCount} códigos de verificação em ${s.otpWindowSec}s (limite ${s.otpLimit})`,
        { alert: true, tempBlockUntil },
      );
    }
  }

  // 7. Muitos remetentes desconhecidos diferentes em pouco tempo
  {
    const since = now - s.senderWindowSec * 1000;
    const senders = new Set(
      recent
        .filter((e) => e.createdAt > since && !whitelist.has(e.sender))
        .map((e) => e.sender),
    );
    senders.add(message.sender);
    if (senders.size > s.senderLimit) {
      return result(
        'blocked',
        'sender_burst',
        `${senders.size} remetentes diferentes em ${s.senderWindowSec}s (limite ${s.senderLimit})`,
        { alert: true, tempBlockUntil },
      );
    }
  }

  return result('allowed', null, 'Nenhum padrão de ataque detectado');
}

/**
 * Calcula o score de risco do número (0 = tranquilo, 100 = sob ataque).
 *
 * @param {object} stats
 *   - blocked24h:      bloqueios nas últimas 24h
 *   - otp24h:          SMS OTP recebidos nas últimas 24h
 *   - alerts7d:        ataques detectados nos últimos 7 dias
 *   - distinctSenders24h: remetentes diferentes nas últimas 24h
 *   - highRisk7d:      contatos de prefixo de risco nos últimos 7 dias
 *   - shieldActive:    blindagem ligada (reduz o risco atual)
 */
function computeRiskScore(stats) {
  const cap = (v, max) => Math.min(v, max);
  let score = 0;
  score += cap((stats.blocked24h || 0) * 2, 30);        // até 30
  score += cap((stats.otp24h || 0) * 1.5, 25);          // até 25
  score += cap((stats.alerts7d || 0) * 10, 25);         // até 25
  score += cap(Math.max(0, (stats.distinctSenders24h || 0) - 5), 10); // até 10
  score += cap((stats.highRisk7d || 0) * 2, 10);        // até 10
  if (stats.shieldActive) score *= 0.6;                 // protegido agora
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Traduz o score em um nível para exibir no app. */
function riskLevel(score) {
  if (score >= 70) return { level: 'critico', label: 'Crítico' };
  if (score >= 40) return { level: 'alto', label: 'Alto' };
  if (score >= 15) return { level: 'moderado', label: 'Moderado' };
  return { level: 'baixo', label: 'Baixo' };
}

module.exports = {
  HIGH_RISK_PREFIXES,
  isOtpMessage,
  matchHighRiskPrefix,
  analyze,
  computeRiskScore,
  riskLevel,
};
