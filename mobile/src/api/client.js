// Cliente HTTP da API do Guizhrei.
// O endereço padrão vem de EXPO_PUBLIC_API_URL (arquivo .env do app), mas o
// usuário pode trocar na tela de login (útil no APK, onde o .env fica fixo).
import * as SecureStore from 'expo-secure-store';

const URL_KEY = 'guizhrei_api_url';
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://192.168.0.10:3000').replace(/\/$/, '');
let API_URL = DEFAULT_API_URL;

/** Carrega o endereço salvo (chamar ao abrir o app). */
export async function loadApiUrl() {
  try {
    const saved = await SecureStore.getItemAsync(URL_KEY);
    if (saved) API_URL = saved;
  } catch {
    // mantém o padrão
  }
  return API_URL;
}

export function getApiUrl() {
  return API_URL;
}

/** Valida e salva um novo endereço do servidor. */
export async function setApiUrl(url) {
  const clean = String(url || '').trim().replace(/\/$/, '');
  if (!/^https?:\/\/[^\s/]+(:\d+)?(\/.*)?$/.test(clean)) {
    throw new Error('Endereço inválido. Exemplo: http://192.168.0.10:3000');
  }
  API_URL = clean;
  await SecureStore.setItemAsync(URL_KEY, clean);
  return clean;
}

let authToken = null;
let onUnauthorized = null;
let onMutation = null;

export function setToken(token) {
  authToken = token;
}

/** Chamado depois de toda alteração bem-sucedida (o app ressincroniza o aparelho). */
export function setMutationHandler(fn) {
  onMutation = fn;
}

/** Chamado quando a API responde 401 (sessão expirada): o app volta ao login. */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-client': 'app',
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Sem conexão com o servidor (${API_URL}). Confira se o backend está rodando e se o endereço em "Servidor" está certo.`);
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (res.status === 401 && authToken && onUnauthorized) onUnauthorized();
  if (!res.ok) {
    const detail = data.details?.[0]?.erro;
    throw new Error(detail ? `${data.error} ${detail}` : data.error || `Erro ${res.status}`);
  }
  // Mudou blindagem, listas ou limites? Avisa para mandar a config nova ao aparelho
  if (method !== 'GET' && onMutation && /^\/(protex|settings|shield)/.test(path)) {
    setTimeout(() => onMutation(), 0);
  }
  return data;
}

const enc = encodeURIComponent;

export const api = {
  // Autenticação
  register: (phone, password, name) => request('POST', '/auth/register', { phone, password, name }),
  login: (phone, password) => request('POST', '/auth/login', { phone, password }),

  // Dashboard e histórico
  stats: () => request('GET', '/events/stats'),
  events: ({ action, type, limit = 50, offset = 0 } = {}) => {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (action) q.set('action', action);
    if (type) q.set('type', type);
    return request('GET', `/events?${q}`);
  },

  // Proteção no aparelho (Android)
  deviceConfig: () => request('GET', '/events/device-config'),
  uploadDeviceEvents: (events) => request('POST', '/events/device', { events }),

  // Configurações
  getSettings: () => request('GET', '/settings'),
  saveSettings: (patch) => request('PUT', '/settings', patch),
  whitelist: () => request('GET', '/settings/whitelist'),
  blocked: () => request('GET', '/settings/blocked'),

  // Comandos Protex
  protex: {
    commands: () => request('GET', '/protex/commands'),
    shieldOn: (hours) => request('POST', '/protex/shield', hours ? { hours } : {}),
    shieldOff: () => request('DELETE', '/protex/shield'),
    block: (number, reason) => request('POST', '/protex/block', { number, reason }),
    unblock: (number) => request('DELETE', `/protex/block/${enc(number)}`),
    whitelistAdd: (number, label) => request('POST', '/protex/whitelist', { number, label }),
    whitelistRemove: (number) => request('DELETE', `/protex/whitelist/${enc(number)}`),
    status: () => request('GET', '/protex/status'),
    scan: () => request('POST', '/protex/scan'),
    panic: () => request('POST', '/protex/panic'),
    report: (eventId) => request('POST', `/protex/report/${enc(eventId)}`),
    logs: () => request('GET', '/protex/logs'),
  },
};
