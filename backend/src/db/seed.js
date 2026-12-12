// npm run seed — cria um usuário de demonstração com histórico de ataque.
// Login: telefone (11) 99999-0000 · senha: demo12345
const bcrypt = require('bcryptjs');
const { openDb } = require('./index');
const store = require('../services/store');
const { processIncoming } = require('../services/inbox');

const PHONE = '+5511999990000';
const PASSWORD = 'demo12345';

const db = openDb();
const now = Date.now();

// Recria o usuário do zero (apaga dados antigos dele em cascata)
db.prepare('DELETE FROM users WHERE phone = ?').run(PHONE);
const info = db.prepare('INSERT INTO users (phone, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
  .run(PHONE, 'Usuário Demo', bcrypt.hashSync(PASSWORD, 12), now);
const userId = info.lastInsertRowid;
store.createDefaultSettings(db, userId, now);

// Contatos confiáveis
store.addWhitelist(db, userId, '+5511988887777', 'Mãe');
store.addWhitelist(db, userId, '+5511977776666', 'Trabalho');

// Mensagens normais de ontem
const yesterday = now - 26 * store.HOUR;
processIncoming(db, { userId, type: 'sms', sender: '+5511988887777', body: 'Chego às 19h', receivedAt: yesterday });
processIncoming(db, { userId, type: 'sms', sender: 'IFOOD', body: 'Seu código iFood é 482913', receivedAt: yesterday + 60_000 });

// Simulação de ataque há 2 horas: avalanche de códigos de vários serviços
const attackStart = now - 2 * store.HOUR;
const services = ['BANCOX', 'LOJAY', 'APPZ', 'REDEW', 'DELIVERY', 'STREAMQ', 'GAMEK', 'CARRO'];
services.forEach((name, i) => {
  processIncoming(db, {
    userId,
    type: 'sms',
    sender: name,
    body: `${name}: seu código de verificação é ${100000 + i * 7919}. Não compartilhe.`,
    receivedAt: attackStart + i * 8_000, // um a cada 8 segundos
  });
});

// Ligação wangiri de prefixo de risco
processIncoming(db, { userId, type: 'call', sender: '+22507123456', receivedAt: now - 90 * 60_000 });

// O bloqueio temporário do ataque simulado já expirou; limpamos para o demo começar normal
store.setTempBlock(db, userId, null);

const stats = store.getStats(db, userId);
console.log('Seed concluído.');
console.log(`Login de demonstração: (11) 99999-0000 · senha ${PASSWORD}`);
console.log(`Eventos: ${stats.smsBlocked} SMS e ${stats.callsBlocked} ligação(ões) bloqueados.`);
db.close();
