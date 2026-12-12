// Testes de integração: API + Protex + webhook, com banco em memória
process.env.NODE_ENV = 'test';
process.env.WEBHOOK_SECRET = 'segredo-teste';
process.env.JWT_SECRET = 'jwt-teste';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

let server;
let base;
let token;

async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

const sms = (from, body) => call('POST', '/webhook/sms', { to: '11999990000', from, body }, { 'x-webhook-secret': 'segredo-teste' });

test.before(async () => {
  const db = openDb(':memory:');
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test('cadastro valida telefone e senha', async () => {
  const bad = await call('POST', '/auth/register', { phone: '123', password: 'curta' });
  assert.equal(bad.status, 400);
});

test('cadastro e login retornam token', async () => {
  const reg = await call('POST', '/auth/register', { phone: '(11) 99999-0000', password: 'senha-forte-1', name: 'Ana' });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.phone, '+5511999990000');

  const dup = await call('POST', '/auth/register', { phone: '11999990000', password: 'senha-forte-1' });
  assert.equal(dup.status, 409);

  const wrong = await call('POST', '/auth/login', { phone: '11999990000', password: 'errada123' });
  assert.equal(wrong.status, 401);

  const login = await call('POST', '/auth/login', { phone: '11999990000', password: 'senha-forte-1' });
  assert.equal(login.status, 200);
  token = login.body.token;
});

test('rotas protegidas exigem token', async () => {
  const saved = token;
  token = null;
  const res = await call('GET', '/events');
  token = saved;
  assert.equal(res.status, 401);
});

test('webhook recusa segredo errado', async () => {
  const res = await call('POST', '/webhook/sms', { to: '11999990000', from: 'X', body: 'oi' }, { 'x-webhook-secret': 'errado' });
  assert.equal(res.status, 401);
});

test('webhook detecta ataque de OTP e liga o bloqueio temporário', async () => {
  const results = [];
  for (let i = 0; i < 5; i++) {
    results.push(await sms(`SERV${i}`, `Seu código de verificação é ${123450 + i}`));
  }
  assert.deepEqual(results.slice(0, 3).map((r) => r.body.action), ['allowed', 'allowed', 'allowed']);
  assert.equal(results[3].body.rule, 'otp_rate');
  assert.equal(results[3].body.alert, true);
  assert.equal(results[4].body.rule, 'temp_block'); // depois do ataque, desconhecidos ficam bloqueados

  const stats = await call('GET', '/events/stats');
  assert.equal(stats.body.smsBlocked, 2);
  assert.equal(stats.body.tempBlock.active, true);
  assert.ok(stats.body.risk.score > 0);
});

test('webhook aceita o formato do Twilio (form)', async () => {
  const res = await fetch(base + '/webhook/sms', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-webhook-secret': 'segredo-teste' },
    body: new URLSearchParams({ To: '+5511999990000', From: '+22507123456', Body: 'oi' }),
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.action, 'blocked');
});

test('protex: whitelist, block, shield, status, scan, panic e report', async () => {
  // shield off também limpa o bloqueio temporário do teste anterior
  assert.equal((await call('DELETE', '/protex/shield')).status, 200);

  const wl = await call('POST', '/protex/whitelist', { number: '11988887777', label: 'Mãe' });
  assert.equal(wl.body.data.number, '+5511988887777');

  const blk = await call('POST', '/protex/block', { number: '+5511912345678' });
  assert.equal(blk.status, 200);
  assert.equal((await sms('+5511912345678', 'oi')).body.rule, 'manual_block');
  assert.equal((await call('DELETE', '/protex/block/+5511912345678')).status, 200);
  assert.equal((await call('DELETE', '/protex/block/+5511912345678')).status, 404);

  const on = await call('POST', '/protex/shield', { hours: 2 });
  assert.equal(on.body.data.active, true);
  assert.equal((await sms('LOJA', 'oi')).body.rule, 'shield');
  assert.equal((await sms('+5511988887777', 'oi filho')).body.action, 'allowed');
  assert.equal((await call('POST', '/protex/shield', { hours: 999 })).status, 400);

  const st = await call('GET', '/protex/status');
  assert.equal(st.body.data.shield.active, true);

  const sc = await call('POST', '/protex/scan');
  assert.ok(Array.isArray(sc.body.data.tips));

  const pn = await call('POST', '/protex/panic');
  assert.equal(pn.body.data.level, 'max');
  assert.equal(pn.body.data.notified.length, 1);

  const events = await call('GET', '/events?action=blocked&limit=1');
  const id = events.body.events[0].id;
  const rp = await call('POST', `/protex/report/${id}`);
  assert.equal(rp.status, 200);
  assert.equal((await call('POST', '/protex/report/999999')).status, 404);

  const logs = await call('GET', '/protex/logs');
  assert.ok(logs.body.logs.length >= 8);
});

test('settings: lê, atualiza e rejeita valores fora da faixa', async () => {
  const get = await call('GET', '/settings');
  assert.equal(get.body.settings.otpLimit, 3);
  const put = await call('PUT', '/settings', { otpLimit: 5, extraPrefixes: ['+44'] });
  assert.equal(put.body.settings.otpLimit, 5);
  assert.deepEqual(put.body.settings.extraPrefixes, ['+44']);
  assert.equal((await call('PUT', '/settings', { otpLimit: 0 })).status, 400);
  assert.equal((await call('PUT', '/settings', { campoInventado: 1 })).status, 400);
});

test('aparelho: baixa a configuração e envia bloqueios sem duplicar', async () => {
  const cfg = await call('GET', '/events/device-config');
  assert.equal(cfg.status, 200);
  assert.ok(Array.isArray(cfg.body.config.whitelist));
  assert.equal(cfg.body.config.otpLimit, 5); // alterado no teste de settings

  const before = (await call('GET', '/events/stats')).body.callsBlocked;
  const ev = {
    localId: 'aparelho-0001-uuid', type: 'call', sender: '+22507123456',
    isOtp: false, action: 'blocked', rule: 'high_risk_prefix', reason: 'Prefixo de risco', alert: false,
    createdAt: Date.now() - 1000,
  };
  const first = await call('POST', '/events/device', { events: [ev] });
  assert.deepEqual(first.body.accepted, ['aparelho-0001-uuid']);
  const again = await call('POST', '/events/device', { events: [ev] }); // reenvio
  assert.equal(again.status, 200);
  assert.equal((await call('GET', '/events/stats')).body.callsBlocked, before + 1);

  const future = await call('POST', '/events/device', { events: [{ ...ev, localId: 'aparelho-0002-uuid', createdAt: Date.now() + 3_600_000 }] });
  assert.equal(future.status, 400);
});
