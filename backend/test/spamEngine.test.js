// Testes unitários do motor de detecção (node --test)
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isOtpMessage, matchHighRiskPrefix, analyze, computeRiskScore, riskLevel,
} = require('../src/services/spamEngine');

const NOW = 1_800_000_000_000;

// Configuração padrão igual à do banco
const baseSettings = () => ({
  otpLimit: 3,
  otpWindowSec: 60,
  senderLimit: 5,
  senderWindowSec: 120,
  tempBlockMinutes: 15,
  blockHighRisk: true,
  extraPrefixes: [],
  shieldUntil: null,
  tempBlockUntil: null,
});

const ctx = (over = {}) => ({
  settings: { ...baseSettings(), ...(over.settings || {}) },
  whitelist: over.whitelist || [],
  blocked: over.blocked || [],
  recent: over.recent || [],
});

const otpSms = (sender, secondsAgo = 0) => ({
  type: 'sms', sender, body: 'Seu código de verificação é 123456', receivedAt: NOW - secondsAgo * 1000,
});

const pastOtp = (sender, secondsAgo) => ({ type: 'sms', sender, isOtp: true, createdAt: NOW - secondsAgo * 1000 });
const pastMsg = (sender, secondsAgo) => ({ type: 'sms', sender, isOtp: false, createdAt: NOW - secondsAgo * 1000 });

test('isOtpMessage reconhece códigos de verificação', () => {
  assert.equal(isOtpMessage('Seu código de verificação é 482913'), true);
  assert.equal(isOtpMessage('Your verification code is 1234'), true);
  assert.equal(isOtpMessage('Codigo: 123-456. Nao compartilhe'), true);
  assert.equal(isOtpMessage('Chego às 19h, beijos'), false);
  assert.equal(isOtpMessage('Promoção! 50% de desconto'), false);
  assert.equal(isOtpMessage('Seu código chegou'), false); // palavra-chave sem número
  assert.equal(isOtpMessage(''), false);
});

test('matchHighRiskPrefix encontra prefixos de risco', () => {
  assert.equal(matchHighRiskPrefix('+22507123456'), '+225');
  assert.equal(matchHighRiskPrefix('+5511999990000'), null);
  assert.equal(matchHighRiskPrefix('IFOOD'), null);
  assert.equal(matchHighRiskPrefix('+4412345678', ['+44']), '+44');
});

// ---------------- Regra 1: rate limit de OTP ----------------
test('regra OTP: 3 códigos em 60s ainda passam', () => {
  const d = analyze(otpSms('C'), ctx({ recent: [pastOtp('A', 30), pastOtp('B', 20)] }));
  assert.equal(d.action, 'allowed');
  assert.equal(d.isOtp, true);
});

test('regra OTP: o 4º código em 60s bloqueia, alerta e cria bloqueio temporário', () => {
  const d = analyze(otpSms('D'), ctx({ recent: [pastOtp('A', 40), pastOtp('B', 30), pastOtp('C', 10)] }));
  assert.equal(d.action, 'blocked');
  assert.equal(d.rule, 'otp_rate');
  assert.equal(d.alert, true);
  assert.equal(d.tempBlockUntil, NOW + 15 * 60 * 1000);
});

test('regra OTP: códigos fora da janela de 60s não contam', () => {
  const d = analyze(otpSms('D'), ctx({ recent: [pastOtp('A', 61), pastOtp('B', 90), pastOtp('C', 10)] }));
  assert.equal(d.action, 'allowed');
});

test('regra OTP respeita limite personalizado', () => {
  const d = analyze(otpSms('B'), ctx({ settings: { otpLimit: 1 }, recent: [pastOtp('A', 5)] }));
  assert.equal(d.rule, 'otp_rate');
});

// ---------------- Regra 2: remetentes em massa ----------------
test('regra remetentes: 5 remetentes diferentes em 2min passam', () => {
  const recent = ['A', 'B', 'C', 'D'].map((s, i) => pastMsg(s, 100 - i * 10));
  const d = analyze({ type: 'sms', sender: 'E', body: 'oi', receivedAt: NOW }, ctx({ recent }));
  assert.equal(d.action, 'allowed');
});

test('regra remetentes: o 6º remetente diferente em 2min bloqueia', () => {
  const recent = ['A', 'B', 'C', 'D', 'E'].map((s, i) => pastMsg(s, 100 - i * 10));
  const d = analyze({ type: 'sms', sender: 'F', body: 'oi', receivedAt: NOW }, ctx({ recent }));
  assert.equal(d.action, 'blocked');
  assert.equal(d.rule, 'sender_burst');
  assert.equal(d.alert, true);
});

test('regra remetentes: contatos confiáveis não contam como desconhecidos', () => {
  const recent = ['A', 'B', 'C', 'D', 'E'].map((s, i) => pastMsg(s, 100 - i * 10));
  const d = analyze(
    { type: 'sms', sender: 'F', body: 'oi', receivedAt: NOW },
    ctx({ recent, whitelist: ['A', 'B'] }),
  );
  assert.equal(d.action, 'allowed');
});

test('regra remetentes: o mesmo remetente repetido conta uma vez', () => {
  const recent = Array.from({ length: 10 }, (_, i) => pastMsg('A', 100 - i * 5));
  const d = analyze({ type: 'sms', sender: 'A', body: 'oi', receivedAt: NOW }, ctx({ recent }));
  assert.equal(d.action, 'allowed');
});

// ---------------- Regra 3: prefixos de risco ----------------
test('regra prefixo: ligação de +225 é bloqueada', () => {
  const d = analyze({ type: 'call', sender: '+22507123456', receivedAt: NOW }, ctx());
  assert.equal(d.action, 'blocked');
  assert.equal(d.rule, 'high_risk_prefix');
});

test('regra prefixo: desligada nas configurações, passa', () => {
  const d = analyze({ type: 'call', sender: '+22507123456', receivedAt: NOW }, ctx({ settings: { blockHighRisk: false } }));
  assert.equal(d.action, 'allowed');
});

// ---------------- Prioridades ----------------
test('whitelist vence tudo, até a blindagem', () => {
  const d = analyze(
    { type: 'call', sender: '+5511988887777', receivedAt: NOW },
    ctx({ whitelist: ['+5511988887777'], settings: { shieldUntil: NOW + 3600_000 } }),
  );
  assert.equal(d.action, 'allowed');
  assert.equal(d.rule, 'whitelist');
});

test('bloqueio manual bloqueia', () => {
  const d = analyze({ type: 'call', sender: '+5511912345678', receivedAt: NOW }, ctx({ blocked: ['+5511912345678'] }));
  assert.equal(d.rule, 'manual_block');
});

test('Modo Blindagem bloqueia desconhecidos e expira sozinho', () => {
  const msg = { type: 'sms', sender: 'LOJA', body: 'oi', receivedAt: NOW };
  assert.equal(analyze(msg, ctx({ settings: { shieldUntil: NOW + 1000 } })).rule, 'shield');
  assert.equal(analyze(msg, ctx({ settings: { shieldUntil: NOW - 1000 } })).action, 'allowed');
});

test('bloqueio temporário ativo bloqueia desconhecidos', () => {
  const d = analyze({ type: 'sms', sender: 'LOJA', body: 'oi', receivedAt: NOW }, ctx({ settings: { tempBlockUntil: NOW + 60_000 } }));
  assert.equal(d.rule, 'temp_block');
});

// ---------------- Regra 4: score de risco ----------------
test('score: número sem histórico é 0 (baixo)', () => {
  const score = computeRiskScore({});
  assert.equal(score, 0);
  assert.equal(riskLevel(score).level, 'baixo');
});

test('score: ataque forte chega a crítico e nunca passa de 100', () => {
  const score = computeRiskScore({ blocked24h: 100, otp24h: 100, alerts7d: 10, distinctSenders24h: 100, highRisk7d: 50 });
  assert.equal(score, 100);
  assert.equal(riskLevel(score).level, 'critico');
});

test('score: blindagem ativa reduz o risco atual', () => {
  const stats = { blocked24h: 10, otp24h: 10, alerts7d: 1 };
  assert.ok(computeRiskScore({ ...stats, shieldActive: true }) < computeRiskScore(stats));
});
