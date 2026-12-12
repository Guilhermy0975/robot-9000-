-- Schema do Guizhrei (SQLite). Datas em milissegundos desde 1970 (INTEGER),
-- o que facilita as janelas de tempo do motor de detecção.
-- Para PostgreSQL: troque INTEGER PRIMARY KEY AUTOINCREMENT por SERIAL/BIGSERIAL
-- e mantenha o resto praticamente igual.

PRAGMA foreign_keys = ON;

-- Usuários (login por telefone)
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  phone         TEXT    NOT NULL UNIQUE,          -- formato E.164, ex.: +5511999990000
  name          TEXT,
  password_hash TEXT    NOT NULL,                 -- bcrypt
  created_at    INTEGER NOT NULL
);

-- Configurações e estado de proteção (1 linha por usuário)
CREATE TABLE IF NOT EXISTS settings (
  user_id             INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  otp_limit           INTEGER NOT NULL DEFAULT 3,    -- máx. de SMS OTP na janela
  otp_window_sec      INTEGER NOT NULL DEFAULT 60,
  sender_limit        INTEGER NOT NULL DEFAULT 5,    -- máx. de remetentes desconhecidos na janela
  sender_window_sec   INTEGER NOT NULL DEFAULT 120,
  temp_block_minutes  INTEGER NOT NULL DEFAULT 15,   -- duração do bloqueio temporário após um ataque
  block_high_risk     INTEGER NOT NULL DEFAULT 1,    -- 1 = bloqueia prefixos internacionais de risco
  extra_prefixes      TEXT    NOT NULL DEFAULT '[]', -- JSON: prefixos extras definidos pelo usuário
  default_shield_hours INTEGER NOT NULL DEFAULT 6,
  shield_until        INTEGER,                       -- Modo Blindagem ativo até (ms)
  shield_level        TEXT,                          -- 'normal' | 'max'
  temp_block_until    INTEGER,                       -- bloqueio automático ativo até (ms)
  updated_at          INTEGER NOT NULL
);

-- Contatos confiáveis: sempre passam, mesmo com a blindagem ligada
CREATE TABLE IF NOT EXISTS whitelist (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  number     TEXT    NOT NULL,
  label      TEXT,
  notify_on_panic INTEGER NOT NULL DEFAULT 1,       -- avisar este contato no "protex panic"
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, number)
);

-- Números bloqueados manualmente
CREATE TABLE IF NOT EXISTS blocked_numbers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  number     TEXT    NOT NULL,
  reason     TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, number)
);

-- Todo SMS/ligação recebido (permitido ou bloqueado). O motor usa esta tabela
-- para contar mensagens e remetentes nas janelas de tempo.
CREATE TABLE IF NOT EXISTS events (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type           TEXT    NOT NULL CHECK (type IN ('sms', 'call')),
  sender         TEXT    NOT NULL,
  body           TEXT,
  is_otp         INTEGER NOT NULL DEFAULT 0,
  action         TEXT    NOT NULL CHECK (action IN ('allowed', 'blocked')),
  rule           TEXT,                              -- regra que decidiu (ex.: otp_rate)
  reason         TEXT,                              -- explicação em português
  alert          INTEGER NOT NULL DEFAULT 0,        -- 1 = disparou alerta de ataque
  false_positive INTEGER NOT NULL DEFAULT 0,
  source         TEXT    NOT NULL DEFAULT 'gateway', -- 'gateway' (webhook) | 'device' (app Android)
  device_event_id TEXT,                              -- ID gerado no aparelho, evita duplicar no reenvio
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_user_time ON events (user_id, created_at);

-- Registro de todos os comandos Protex executados (auditoria)
CREATE TABLE IF NOT EXISTS protex_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  command    TEXT    NOT NULL,
  args       TEXT    NOT NULL DEFAULT '{}',
  source     TEXT    NOT NULL DEFAULT 'api',        -- 'api' | 'cli' | 'app'
  ok         INTEGER NOT NULL DEFAULT 1,
  message    TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_protex_logs_user ON protex_logs (user_id, created_at);
