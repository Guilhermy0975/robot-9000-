// Normalização de telefones e remetentes.

/**
 * Normaliza o telefone de um usuário brasileiro para E.164 (+55DDDNUMERO).
 * Aceita "(11) 99999-0000", "11999990000", "+55 11 99999-0000" etc.
 * Retorna null se não for um celular/fixo brasileiro válido.
 */
function normalizeUserPhone(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits; // sem DDI
  if (!digits.startsWith('55')) return null;
  const national = digits.slice(2);
  if (national.length !== 10 && national.length !== 11) return null;
  if (national.startsWith('0')) return null; // DDD não começa com 0
  return '+' + digits;
}

/**
 * Normaliza um número qualquer (contato, número a bloquear) para E.164.
 * Números brasileiros sem DDI ganham +55; internacionais precisam vir com + ou 00.
 */
function normalizeNumber(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const br = normalizeUserPhone(trimmed);
  if (br && !trimmed.startsWith('+') && !trimmed.startsWith('00')) return br;
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('00')) digits = digits.slice(2);
  else if (!trimmed.startsWith('+')) {
    // Sem + e não é BR válido: só aceitamos códigos curtos (ex.: 28888)
    return /^\d{3,6}$/.test(digits) ? digits : null;
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return '+' + digits;
}

/**
 * Normaliza o remetente de um SMS/ligação. Pode ser:
 *  - número (E.164 ou nacional)
 *  - código curto (ex.: 28888)
 *  - remetente alfanumérico (ex.: "iFood", "BANCO")
 */
function normalizeSender(input) {
  if (typeof input !== 'string' || input.trim() === '') return null;
  const value = input.trim();
  if (/[a-zA-Z]/.test(value)) {
    // Alfanumérico: até 11 caracteres no padrão de SMS
    const clean = value.replace(/[^a-zA-Z0-9 ._-]/g, '').slice(0, 11).trim();
    return clean ? clean.toUpperCase() : null;
  }
  return normalizeNumber(value);
}

module.exports = { normalizeUserPhone, normalizeNumber, normalizeSender };
