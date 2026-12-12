#!/usr/bin/env node
// =============================================================================
// CLI do Guizhrei — comandos Protex pelo terminal
// =============================================================================
// Exemplos:
//   node cli.js protex status
//   node cli.js protex shield on 6
//   node cli.js protex block +22507123456
//   node cli.js protex whitelist add 11988887777 --label "Mãe"
//   node cli.js --phone 11912345678 protex scan
//   node cli.js simulate attack           (dispara um ataque de teste)
//
// O CLI acessa o banco local direto (mesmo DB_PATH da API) e usa os mesmos
// handlers de src/services/protex.js. O usuário vem de --phone ou CLI_PHONE.
// =============================================================================
const { Command } = require('commander');
const config = require('./src/config');
const { getDb } = require('./src/db');
const store = require('./src/services/store');
const protex = require('./src/services/protex');
const { processIncoming } = require('./src/services/inbox');
const { normalizeUserPhone, normalizeSender } = require('./src/utils/phone');

const program = new Command();
program
  .name('guizhrei')
  .description('Guizhrei (ShieldNumber) — proteção contra multi-spam de SMS e ligações')
  .option('-p, --phone <telefone>', 'telefone do usuário (padrão: CLI_PHONE do .env)')
  .option('--json', 'saída em JSON');

/** Descobre o usuário a partir de --phone ou do .env */
function resolveUser(cmd) {
  const opts = cmd.optsWithGlobals();
  const phone = normalizeUserPhone(opts.phone || config.cliPhone);
  if (!phone) fail('Telefone inválido. Use --phone 11999990000.');
  const user = store.findUserByPhone(getDb(), phone);
  if (!user) fail(`Nenhuma conta com o telefone ${phone}. Rode "npm run seed" ou cadastre-se pelo app.`);
  return user;
}

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

/** Executa um comando Protex e imprime o resultado */
function runProtex(cmd, command, args = {}) {
  const user = resolveUser(cmd);
  try {
    const result = protex.run(getDb(), user.id, command, args, { source: 'cli' });
    if (cmd.optsWithGlobals().json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(result.message);
      if (command === 'scan') result.data.tips.forEach((t) => console.log(`  • ${t}`));
    }
  } catch (err) {
    fail(err.message);
  }
}

// ---------------------------- protex ----------------------------
const px = program.command('protex').description('comandos de proteção');

const shield = px.command('shield').description('Modo Blindagem');
shield.command('on [horas]').description('ativa o Modo Blindagem por X horas')
  .action((horas, _o, cmd) => runProtex(cmd, 'shield on', { hours: horas }));
shield.command('off').description('desativa a blindagem')
  .action((_o, cmd) => runProtex(cmd, 'shield off'));

px.command('block <numero>').description('bloqueia um número específico')
  .option('-r, --reason <motivo>', 'motivo do bloqueio')
  .action((numero, o, cmd) => runProtex(cmd, 'block', { number: numero, reason: o.reason }));
px.command('unblock <numero>').description('remove o bloqueio de um número')
  .action((numero, _o, cmd) => runProtex(cmd, 'unblock', { number: numero }));

const wl = px.command('whitelist').description('contatos confiáveis');
wl.command('add <numero>').description('adiciona aos contatos confiáveis')
  .option('-l, --label <nome>', 'nome do contato')
  .action((numero, o, cmd) => runProtex(cmd, 'whitelist add', { number: numero, label: o.label }));
wl.command('remove <numero>').description('remove dos contatos confiáveis')
  .action((numero, _o, cmd) => runProtex(cmd, 'whitelist remove', { number: numero }));
wl.command('list').description('lista os contatos confiáveis')
  .action((_o, cmd) => {
    const user = resolveUser(cmd);
    const list = store.listWhitelist(getDb(), user.id);
    if (list.length === 0) console.log('Nenhum contato confiável.');
    list.forEach((c) => console.log(`${c.number}${c.label ? `  (${c.label})` : ''}`));
  });

px.command('status').description('mostra score e status atual')
  .action((_o, cmd) => runProtex(cmd, 'status'));
px.command('scan').description('analisa a exposição do número')
  .action((_o, cmd) => runProtex(cmd, 'scan'));
px.command('panic').description('blindagem máxima por 24h + avisa contatos')
  .action((_o, cmd) => runProtex(cmd, 'panic'));
px.command('report <evento_id>').description('marca um evento como falso positivo')
  .action((id, _o, cmd) => runProtex(cmd, 'report', { eventId: id }));

px.command('events').description('últimos eventos (extra)')
  .option('-n, --limit <n>', 'quantidade', '15')
  .action((o, cmd) => {
    const user = resolveUser(cmd);
    const events = store.listEvents(getDb(), user.id, { limit: Math.min(Number(o.limit) || 15, 200) });
    for (const e of events) {
      const when = new Date(e.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const tag = e.action === 'blocked' ? 'BLOQUEADO' : 'permitido';
      console.log(`#${e.id}  ${when}  ${e.type.toUpperCase()}  ${e.sender}  ${tag}  ${e.reason || ''}`);
    }
  });

// ---------------------------- simulate ----------------------------
// Ferramenta de teste: injeta mensagens no motor como se viessem do gateway.
const sim = program.command('simulate').description('simula mensagens recebidas (teste)');

sim.command('sms <remetente> <texto...>').description('simula um SMS recebido')
  .action((remetente, texto, _o, cmd) => {
    const user = resolveUser(cmd);
    const { decision } = processIncoming(getDb(), { userId: user.id, type: 'sms', sender: normalizeSender(remetente) || fail('Remetente inválido.'), body: texto.join(' ') });
    console.log(`${decision.action === 'blocked' ? 'BLOQUEADO' : 'Permitido'}: ${decision.reason}`);
  });

sim.command('call <numero>').description('simula uma ligação recebida')
  .action((numero, _o, cmd) => {
    const user = resolveUser(cmd);
    const { decision } = processIncoming(getDb(), { userId: user.id, type: 'call', sender: normalizeSender(numero) || fail('Número inválido.') });
    console.log(`${decision.action === 'blocked' ? 'BLOQUEADO' : 'Permitida'}: ${decision.reason}`);
  });

sim.command('attack').description('simula um ataque: 10 SMS de código em poucos segundos')
  .option('-c, --count <n>', 'quantidade de SMS', '10')
  .action((o, cmd) => {
    const user = resolveUser(cmd);
    const count = Math.min(Math.max(Number(o.count) || 10, 1), 100);
    const start = Date.now() - count * 2000; // termina "agora"
    for (let i = 0; i < count; i++) {
      const sender = `SERV${String(i + 1).padStart(2, '0')}`;
      const { decision } = processIncoming(getDb(), {
        userId: user.id,
        type: 'sms',
        sender,
        body: `Seu código de verificação é ${String(100000 + i * 7919).slice(0, 6)}. Não compartilhe.`,
        receivedAt: start + i * 2000, // um SMS a cada 2 segundos
      });
      console.log(`${String(i + 1).padStart(2)}. ${sender}  ${decision.action === 'blocked' ? 'BLOQUEADO' : 'permitido'}  ${decision.reason}`);
    }
  });

program.parse();
