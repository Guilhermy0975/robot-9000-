// Sincronização entre o servidor e a proteção nativa do Android:
//  - servidor → aparelho: limites, contatos confiáveis, bloqueados, blindagem
//  - aparelho → servidor: SMS silenciados e ligações bloqueadas no celular
import * as SecureStore from 'expo-secure-store';
import Shield from '../../modules/guizhrei-shield';
import { api } from '../api/client';

const PREFS_KEY = 'guizhrei_device_prefs';

// Preferências que só existem no aparelho
export const DEFAULT_PREFS = {
  enabled: true,        // proteção no aparelho ligada
  blockCalls: true,     // bloquear ligações
  silenceSms: true,     // silenciar SMS de ataque
  trustContacts: true,  // contatos da agenda sempre passam
};

export async function getDevicePrefs() {
  try {
    const raw = await SecureStore.getItemAsync(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function setDevicePrefs(patch) {
  const next = { ...(await getDevicePrefs()), ...patch };
  await SecureStore.setItemAsync(PREFS_KEY, JSON.stringify(next));
  await syncDevice();
  return next;
}

let running = null;

/** Faz a sincronização completa. Seguro chamar várias vezes (não roda em paralelo). */
export function syncDevice() {
  if (!Shield.isAvailable) return Promise.resolve(false);
  if (running) return running;
  running = (async () => {
    try {
      // 1. Envia ao servidor o que foi bloqueado no celular
      const pending = Shield.getPendingEvents();
      for (let i = 0; i < pending.length; i += 200) {
        const { accepted } = await api.uploadDeviceEvents(pending.slice(i, i + 200));
        Shield.ackEvents(accepted);
      }
      // 2. Baixa a configuração atual e entrega ao módulo nativo
      const [{ config }, prefs] = await Promise.all([api.deviceConfig(), getDevicePrefs()]);
      Shield.syncConfig({ ...config, ...prefs });
      return true;
    } catch (e) {
      // Sem internet: o aparelho continua protegendo com a última configuração
      console.warn('[Guizhrei] sincronização do aparelho falhou:', e.message);
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Ao sair da conta, a proteção do aparelho é pausada. */
export async function disableDevice() {
  if (!Shield.isAvailable) return;
  try {
    // Envia o que falta antes de pausar
    const pending = Shield.getPendingEvents();
    if (pending.length) {
      const { accepted } = await api.uploadDeviceEvents(pending.slice(0, 200));
      Shield.ackEvents(accepted);
    }
  } catch {
    // ignora: vamos pausar de qualquer jeito
  }
  Shield.syncConfig({ enabled: false });
}
