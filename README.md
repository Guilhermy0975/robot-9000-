# Guizhrei — ShieldNumber

App que protege o seu número contra **ataques de multi-spam**: quando alguém cadastra o seu telefone em centenas de sites ao mesmo tempo e você recebe uma avalanche de SMS com códigos de verificação (OTP) e de ligações.

O Guizhrei percebe esse padrão e bloqueia as mensagens e ligações do ataque.

- **Backend:** Node.js + Express + SQLite (pronto para migrar para PostgreSQL)
- **App:** React Native com Expo (Android e iOS)
- **CLI:** comandos `protex` no terminal
- **Autenticação:** JWT, com senha protegida por bcrypt

> **Onde o bloqueio acontece**
> - **No Android (proteção real):** o módulo nativo `mobile/modules/guizhrei-shield` **bloqueia ligações de verdade** e **silencia os SMS do ataque** no próprio celular, mesmo com o app fechado e sem internet. Veja [Proteção real no Android](#proteção-real-no-android).
> - **No servidor:** o webhook `/webhook/sms` simula um gateway como o Twilio, para testes e para uma futura versão com número virtual. Um servidor não consegue ver os SMS que a operadora entrega no celular.
> - **iPhone:** por enquanto só a parte do servidor. Veja a Versão 2.

---

## Estrutura de pastas

```
guizhrei/
├── setup.sh                     # setup automático (backend + app)
├── README.md
├── backend/
│   ├── package.json             # scripts: dev, test, cli, migrate, seed
│   ├── .env.example
│   ├── cli.js                   # CLI: node cli.js protex <comando>
│   ├── src/
│   │   ├── server.js            # sobe a API
│   │   ├── app.js               # monta o Express (rotas, segurança)
│   │   ├── config.js            # variáveis de ambiente
│   │   ├── db/
│   │   │   ├── schema.sql       # tabelas: users, events, settings, whitelist, blocked_numbers, protex_logs
│   │   │   ├── index.js         # conexão SQLite
│   │   │   ├── migrate.js       # npm run migrate
│   │   │   └── seed.js          # npm run seed (usuário demo + ataque simulado)
│   │   ├── middleware/          # auth (JWT), validate (zod), errors
│   │   ├── routes/              # auth, events, settings, protex (+ /shield), webhook
│   │   ├── services/
│   │   │   ├── spamEngine.js    # motor de detecção (funções puras)
│   │   │   ├── protex.js        # handlers dos 10 comandos Protex
│   │   │   ├── inbox.js         # processa SMS/ligação recebido
│   │   │   ├── store.js         # consultas SQL
│   │   │   └── notifier.js      # avisos (simulados)
│   │   └── utils/               # telefone (E.164), erros HTTP
│   └── test/
│       ├── spamEngine.test.js   # testes unitários do motor
│       └── api.test.js          # testes de integração da API
└── mobile/
    ├── modules/guizhrei-shield/ # MÓDULO NATIVO ANDROID (bloqueio real)
    │   ├── index.js             # interface JS
    │   ├── expo-module.config.json
    │   ├── test-engine.sh       # testa o motor Kotlin fora do celular
    │   ├── engine-test/SpamEngineTest.kt
    │   └── android/
    │       ├── build.gradle
    │       └── src/main/
    │           ├── AndroidManifest.xml   # serviços + permissões
    │           └── java/expo/modules/guizhreishield/
    │               ├── SpamEngine.kt                 # motor (mesmas regras do backend)
    │               ├── ShieldCallScreeningService.kt # bloqueia ligações
    │               ├── SmsNotificationListener.kt    # silencia SMS de ataque
    │               ├── ShieldProcessor.kt            # decisão + alerta
    │               ├── ShieldStore.kt                # dados no aparelho
    │               └── GuizhreiShieldModule.kt       # ponte com o JS
    ├── App.js                   # navegação (login + 5 abas)
    ├── app.json
    ├── .env.example             # EXPO_PUBLIC_API_URL
    └── src/
        ├── api/client.js        # chamadas à API
        ├── context/AuthContext.js  # sessão salva no SecureStore
        ├── native/deviceSync.js # sincroniza servidor ⇄ celular
        ├── components/          # RiskBar, StatCard, DeviceProtection, ui
        └── screens/             # Login, Dashboard, Histórico, Blindagem, Protex, Ajustes
```

---

## Instalação rápida

Você vai precisar do **Node.js 20 ou mais novo** e do app **Expo Go** no celular.

```bash
bash setup.sh
```

O script instala tudo, gera segredos aleatórios no `.env`, cria o banco, carrega os dados de demonstração e roda os testes.

### Passo a passo manual

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env        # depois troque JWT_SECRET e WEBHOOK_SECRET
npm run migrate             # cria o banco (backend/data/guizhrei.db)
npm run seed                # usuário demo: (11) 99999-0000 / demo12345
npm test                    # roda os testes
npm run dev                 # API em http://localhost:3000

# 2. App (em outro terminal)
cd mobile
npm install
npx expo install --fix      # alinha as versões com o SDK do Expo
cp .env.example .env        # coloque o IP do seu computador
npx expo start              # leia o QR code com o Expo Go
```

> **No celular, `localhost` não funciona.** Em `mobile/.env`, use o IP do seu computador na rede Wi-Fi, por exemplo `EXPO_PUBLIC_API_URL=http://192.168.0.10:3000`. No emulador Android, use `http://10.0.2.2:3000`.

### Usando PostgreSQL em vez de SQLite

O `schema.sql` é quase todo compatível com PostgreSQL: troque `INTEGER PRIMARY KEY AUTOINCREMENT` por `BIGSERIAL PRIMARY KEY`. Depois troque o `better-sqlite3` pelo pacote `pg` em `src/db/index.js` e `src/services/store.js`. Para o MVP, o SQLite basta e não exige instalar nada.

---

## Proteção real no Android

O módulo `mobile/modules/guizhrei-shield` (Kotlin, Expo Modules API) leva o motor para dentro do celular:

| Recurso | Como funciona | O que o usuário libera |
|---|---|---|
| **Bloquear ligações** | `CallScreeningService`: o Android pergunta ao Guizhrei, a cada ligação de número fora da agenda, se ela deve tocar. Se for ataque, a ligação é recusada sem tocar e sem aviso de "chamada perdida". | Escolher o Guizhrei como **app de identificação de chamadas e spam** |
| **Silenciar SMS** | `NotificationListenerService`: lê a notificação do app de SMS (remetente e texto), roda o motor e, se for ataque, remove a notificação. O celular não toca nem vibra. | **Acesso a notificações** |
| **Agenda confiável** | Contatos salvos sempre passam, inclusive com o Modo Blindagem | Permissão de **contatos** (opcional) |
| **Alerta de ataque** | Notificação do Guizhrei quando detecta avalanche | Permissão de **notificações** (Android 13+) |

**Limites que você precisa conhecer:**
- Precisa do **Android 10 ou mais novo**.
- O SMS silenciado **continua na caixa de entrada**. Para apagá-lo de vez, o Guizhrei teria que ser o app de SMS padrão do celular, o que significa construir um app de mensagens completo.
- **Não funciona no Expo Go.** É preciso gerar um build de desenvolvimento (passos abaixo).
- O motor roda **no celular, sem internet**. O app sincroniza a configuração (limites, contatos confiáveis, bloqueados, blindagem) ao abrir, a cada minuto com o app aberto e depois de cada mudança. Os bloqueios feitos no celular vão para o servidor e aparecem no histórico. Antes do envio, os códigos numéricos são mascarados (`••••••`).

### Gerando o app com o módulo nativo

**Opção A: no seu computador** (precisa do Android Studio e de um celular com depuração USB):

```bash
cd mobile
npm install
npx expo install --fix
npx expo run:android      # gera a pasta android/, compila e instala no celular
```

**Opção B: na nuvem com EAS** (sem Android Studio; o plano grátis do Expo tem um limite de builds por mês):

```bash
npm install -g eas-cli
cd mobile
eas login
eas build:configure
eas build --profile development --platform android
# instale o APK gerado e rode: npx expo start --dev-client
```

Depois de instalar, abra **Ajustes → Proteção no aparelho**, ative os 4 passos e toque em **Testar com um ataque falso**.

### Testes do motor Kotlin

```bash
cd mobile/modules/guizhrei-shield
./test-engine.sh          # precisa do kotlinc (https://kotlinlang.org/docs/command-line.html)
```

### Publicar no Google Play

- O bloqueio de ligações pelo `CallScreeningService` é permitido normalmente.
- O **acesso a notificações** exige que o app explique na loja e na própria tela, antes de pedir, por que precisa dele. O texto já está no app.
- O Guizhrei **não** usa as permissões `READ_SMS` e `RECEIVE_SMS`, que o Google Play restringe.

---

## Motor de detecção (`spamEngine.js`)

Cada SMS ou ligação passa pelas regras abaixo, nesta ordem. A primeira que se aplicar decide.

| # | Regra | O que faz |
|---|---|---|
| 1 | Contato confiável | Sempre deixa passar |
| 2 | Bloqueio manual | Bloqueia |
| 3 | Modo Blindagem | Bloqueia todo desconhecido até o horário definido |
| 4 | Bloqueio automático | Depois de um ataque, bloqueia desconhecidos por 15 min |
| 5 | **Prefixo de risco** | Bloqueia +225, +234, +882 e outros (golpe da ligação perdida) |
| 6 | **Rate limit de OTP** | Mais de 3 SMS com código em 60s: alerta + bloqueio automático |
| 7 | **Remetentes em massa** | Mais de 5 remetentes desconhecidos em 2 min: alerta + bloqueio |

O **score de risco** (de 0 a 100) leva em conta os bloqueios das últimas 24h, os códigos recebidos, os ataques dos últimos 7 dias, os remetentes diferentes e os prefixos de risco. Ele aparece como Baixo, Moderado, Alto ou Crítico.

Todos os limites podem ser mudados na tela **Ajustes** ou em `PUT /settings`.

---

## API

Todas as rotas, menos `/auth` e `/webhook`, pedem o cabeçalho `Authorization: Bearer <token>`.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/auth/register` | `{ phone, password, name? }` → `{ token, user }` |
| POST | `/auth/login` | `{ phone, password }` → `{ token, user }` |
| GET | `/events` | Histórico (`?action=blocked&type=sms&limit=50&offset=0`) |
| GET | `/events/stats` | Números do dashboard e score de risco |
| GET/PUT | `/settings` | Lê e altera os limites |
| GET | `/settings/whitelist` · `/settings/blocked` | Listas |
| GET/POST/DELETE | `/shield` | Atalho do Modo Blindagem |
| POST | `/webhook/sms` · `/webhook/call` | Gateway simulado (cabeçalho `x-webhook-secret`) |
| GET | `/events/device-config` | Configuração que o celular usa para decidir sozinho |
| POST | `/events/device` | O celular envia os bloqueios feitos nele (`{ events: [...] }`, sem duplicar) |

### Comandos Protex

| Comando | Endpoint |
|---|---|
| `protex shield on [horas]` | `POST /protex/shield` `{ hours }` |
| `protex shield off` | `DELETE /protex/shield` |
| `protex block <numero>` | `POST /protex/block` `{ number }` |
| `protex unblock <numero>` | `DELETE /protex/block/:num` |
| `protex whitelist add <numero>` | `POST /protex/whitelist` `{ number, label? }` |
| `protex whitelist remove <numero>` | `DELETE /protex/whitelist/:num` |
| `protex status` | `GET /protex/status` |
| `protex scan` | `POST /protex/scan` |
| `protex panic` | `POST /protex/panic` |
| `protex report <evento_id>` | `POST /protex/report/:id` |

Extras: `GET /protex/commands` lista os comandos e `GET /protex/logs` mostra os últimos executados. Todo comando fica registrado na tabela `protex_logs`, com a origem (`api`, `app` ou `cli`).

### Simulando um SMS pelo webhook

```bash
curl -X POST http://localhost:3000/webhook/sms \
  -H "content-type: application/json" \
  -H "x-webhook-secret: SEU_WEBHOOK_SECRET" \
  -d '{"to":"+5511999990000","from":"BANCOX","body":"Seu código de verificação é 482913"}'
```

O webhook também aceita o formato do Twilio (formulário com `To`, `From` e `Body`).

---

## CLI

```bash
cd backend
node cli.js protex status
node cli.js protex scan
node cli.js protex shield on 6
node cli.js protex shield off
node cli.js protex block +22507123456
node cli.js protex unblock +22507123456
node cli.js protex whitelist add 11988887777 --label "Mãe"
node cli.js protex whitelist remove 11988887777
node cli.js protex panic
node cli.js protex report 12
node cli.js protex events -n 10        # extra: últimos eventos

# Escolher o usuário (padrão: CLI_PHONE do .env)
node cli.js --phone 11912345678 protex status

# Saída em JSON
node cli.js --json protex status

# Testes: simular um ataque ou mensagens avulsas
node cli.js simulate attack -c 10
node cli.js simulate sms BANCOX "Seu código é 123456"
node cli.js simulate call +22507123456
```

Também dá para usar `npm run cli -- protex status`.

---

## Segurança no MVP

- Senhas guardadas com **bcrypt** (custo 12). O login leva o mesmo tempo para telefone existente ou não, então ninguém descobre quais números têm conta.
- **JWT** assinado com HS256 e validade configurável. Em produção, a API não sobe sem `JWT_SECRET` e `WEBHOOK_SECRET`.
- **Validação** de todas as entradas com zod, faixas seguras para os limites e telefones normalizados para E.164.
- **Limite de tentativas** no login e no cadastro: 20 a cada 15 minutos por IP.
- **Helmet** nos cabeçalhos, corpo limitado a 20 KB e SQL sempre parametrizado.
- O segredo do webhook é comparado em tempo constante.
- No app, o token fica no **SecureStore** (Keychain no iOS, Keystore no Android).

---

## Sugestões para a versão 2

1. **Avançar no bloqueio no aparelho**
   - **Android, apagar o SMS de vez:** transformar o Guizhrei no **app de SMS padrão** (`RoleManager.ROLE_SMS`, receptor `SMS_DELIVER`). Hoje o SMS do ataque é silenciado, mas continua na caixa de entrada.
   - **iPhone:** a Apple não deixa nenhum app ler SMS. O caminho é a extensão **Message Filter** (`ILMessageFilterExtension`), que manda SMS de desconhecidos para "Lixo", e o **Call Directory** (`CXCallDirectoryProvider`) para bloquear números.
   - **SMS Retriever API (Android):** serve para o **seu** app ler o código de login dele sem pedir permissão de SMS. É útil para o cadastro do Guizhrei, mas **não** bloqueia spam.
2. **Twilio real:** valide a assinatura `X-Twilio-Signature` com `twilio.validateRequest` e responda em TwiML. Também dá para oferecer um número virtual protegido, que repassa ao usuário só o que passar pelo motor.
3. **Machine learning:** um classificador (ex.: regressão logística ou um modelo pequeno de texto) treinado com os eventos marcados como "não era spam" no `protex report`. Ele aprenderia o padrão de cada usuário e detectaria remetentes novos de ataques conhecidos.
4. **Inteligência coletiva:** quando muitos usuários bloqueiam o mesmo remetente ao mesmo tempo, o sistema avisa os outros antes do ataque chegar até eles.
5. **Notificações push** (Expo Notifications) quando um ataque for detectado, e aviso real aos contatos no `protex panic` por SMS ou WhatsApp.
6. **PostgreSQL + Redis:** banco em produção e contadores de janela no Redis, para aguentar milhares de mensagens por segundo durante um ataque.
7. **Verificação do telefone no cadastro** com um código por SMS, para provar que o número é da pessoa.
8. **Conformidade com a LGPD:** política de privacidade, apagar os textos dos SMS depois de X dias e guardar só os metadados.
