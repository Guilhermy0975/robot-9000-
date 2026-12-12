// Interface JS do módulo nativo de proteção (só Android).
// No iPhone, no Expo Go ou na web, todas as funções respondem "não suportado"
// em vez de quebrar o app.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const Native = Platform.OS === 'android' ? requireOptionalNativeModule('GuizhreiShield') : null;

/** true quando o módulo nativo está no app (build de desenvolvimento ou de produção). */
export const isAvailable = Native != null;

const UNSUPPORTED = {
  supported: false,
  callScreening: false,
  notificationAccess: false,
  contactsPermission: false,
  notificationsPermission: false,
  configured: false,
  enabled: false,
  smsSilenced: 0,
  callsBlocked: 0,
};

export function getStatus() {
  return Native ? Native.getStatus() : UNSUPPORTED;
}

export function requestCallScreeningRole() {
  return Native ? Native.requestCallScreeningRole() : false;
}

export function openNotificationAccessSettings() {
  return Native ? Native.openNotificationAccessSettings() : false;
}

/** Envia ao aparelho a configuração do servidor. */
export function syncConfig(config) {
  if (!Native) return false;
  return Native.syncConfig(JSON.stringify(config));
}

/** Eventos bloqueados no aparelho que ainda não foram para o servidor. */
export function getPendingEvents() {
  if (!Native) return [];
  try {
    return JSON.parse(Native.getPendingEvents());
  } catch {
    return [];
  }
}

export function ackEvents(ids) {
  return Native ? Native.ackEvents(ids) : false;
}

/** Testa o motor no aparelho com uma mensagem falsa. */
export function simulate(type, sender, body) {
  return Native ? Native.simulate(type, sender, body ?? null) : null;
}

export default {
  isAvailable,
  getStatus,
  requestCallScreeningRole,
  openNotificationAccessSettings,
  syncConfig,
  getPendingEvents,
  ackEvents,
  simulate,
};
