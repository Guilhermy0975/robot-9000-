// Configuração da proteção real no Android:
//  1. Bloqueio de ligações (papel "identificação de chamadas e spam")
//  2. Silenciar SMS de ataque (acesso a notificações)
//  3. Contatos da agenda sempre passam (permissão de contatos)
//  4. Alerta de ataque (permissão de notificações)
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, PermissionsAndroid, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Shield from '../../modules/guizhrei-shield';
import { getDevicePrefs, setDevicePrefs, syncDevice } from '../native/deviceSync';
import { Button, Card } from './ui';
import { colors } from '../theme';

/** compact: versão resumida para o dashboard (só aparece se falta configurar algo). */
export default function DeviceProtection({ compact = false, onOpenSettings }) {
  const [status, setStatus] = useState(Shield.getStatus());
  const [prefs, setPrefs] = useState(null);

  const refresh = useCallback(() => setStatus(Shield.getStatus()), []);

  useEffect(() => {
    getDevicePrefs().then(setPrefs);
    // Ao voltar das telas do sistema, confere o que o usuário liberou
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  // iPhone, Expo Go ou Android antigo
  if (Platform.OS !== 'android' || !Shield.isAvailable) {
    if (compact) return null;
    return (
      <Card>
        <Text style={styles.title}>Proteção no aparelho</Text>
        <Text style={styles.muted}>
          {Platform.OS === 'android'
            ? 'Disponível no app instalado (build de desenvolvimento ou da loja). No Expo Go só funciona a parte do servidor.'
            : 'No iPhone, o bloqueio no aparelho chega numa próxima versão.'}
        </Text>
      </Card>
    );
  }

  if (!status.supported) {
    if (compact) return null;
    return (
      <Card>
        <Text style={styles.title}>Proteção no aparelho</Text>
        <Text style={styles.muted}>Precisa do Android 10 ou mais novo.</Text>
      </Card>
    );
  }

  const steps = [
    {
      key: 'calls',
      done: status.callScreening,
      label: 'Bloquear ligações de ataque',
      hint: 'Escolha o Guizhrei como app de identificação de chamadas e spam.',
      action: () => { Shield.requestCallScreeningRole(); setTimeout(refresh, 1500); },
    },
    {
      key: 'sms',
      done: status.notificationAccess,
      label: 'Silenciar SMS de ataque',
      hint: 'Libere o "acesso a notificações" para o Guizhrei.',
      action: () => {
        Alert.alert(
          'Acesso a notificações',
          'Na próxima tela, ative o Guizhrei. Ele lê só as notificações do app de SMS para silenciar os códigos do ataque.',
          [{ text: 'Cancelar', style: 'cancel' }, { text: 'Abrir', onPress: () => Shield.openNotificationAccessSettings() }],
        );
      },
    },
    {
      key: 'contacts',
      done: status.contactsPermission,
      label: 'Contatos da agenda sempre passam',
      hint: 'Permite ler a agenda (nada é enviado ao servidor).',
      action: async () => {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
        refresh();
      },
    },
    {
      key: 'alerts',
      done: status.notificationsPermission,
      label: 'Avisar quando houver ataque',
      hint: 'Permite que o Guizhrei mostre notificações.',
      action: async () => {
        if (PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
        refresh();
      },
    },
  ];

  const missing = steps.filter((s) => !s.done);

  // Dashboard: só um lembrete quando falta algo
  if (compact) {
    if (missing.length === 0) return null;
    return (
      <Card style={{ borderColor: colors.warning }}>
        <Text style={styles.title}>Ative a proteção no celular</Text>
        <Text style={styles.muted}>Falta(m) {missing.length} passo(s) para bloquear ligações e silenciar SMS de verdade.</Text>
        <View style={{ height: 12 }} />
        <Button title="Configurar agora" onPress={onOpenSettings} />
      </Card>
    );
  }

  const toggle = (key) => async (value) => {
    const next = await setDevicePrefs({ [key]: value });
    setPrefs(next);
    refresh();
  };

  const testAttack = async () => {
    await syncDevice();
    const results = [];
    for (let i = 1; i <= 5; i++) {
      results.push(Shield.simulate('sms', `TESTE${i}`, `Seu código de verificação é ${100000 + i}`));
    }
    const last = results[results.length - 1];
    Alert.alert(
      'Teste concluído',
      `${results.filter((r) => r && r.action === 'blocked').length} de 5 mensagens seriam silenciadas.\nÚltima: ${last?.reason ?? ''}\n\nAtenção: o teste ativa o bloqueio automático por alguns minutos.`,
    );
    refresh();
  };

  return (
    <Card>
      <Text style={styles.title}>Proteção no aparelho</Text>
      <Text style={[styles.muted, { marginBottom: 12 }]}>
        {status.smsSilenced} SMS silenciados · {status.callsBlocked} ligações bloqueadas neste celular
      </Text>

      {steps.map((s) => (
        <View key={s.key} style={styles.step}>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepLabel}>{s.done ? '✓ ' : ''}{s.label}</Text>
            {!s.done && <Text style={styles.muted}>{s.hint}</Text>}
          </View>
          {!s.done && (
            <Pressable accessibilityRole="button" onPress={s.action} style={styles.stepBtn}>
              <Text style={styles.stepBtnText}>Ativar</Text>
            </Pressable>
          )}
        </View>
      ))}

      {prefs && (
        <View style={{ marginTop: 8 }}>
          <Row label="Proteção ligada neste celular" value={prefs.enabled} onChange={toggle('enabled')} />
          <Row label="Bloquear ligações" value={prefs.blockCalls} onChange={toggle('blockCalls')} />
          <Row label="Silenciar SMS de ataque" value={prefs.silenceSms} onChange={toggle('silenceSms')} />
          <Row label="Contatos da agenda sempre passam" value={prefs.trustContacts} onChange={toggle('trustContacts')} />
        </View>
      )}

      <View style={{ height: 8 }} />
      <Button title="Testar com um ataque falso" variant="outline" onPress={testAttack} />
      <Text style={[styles.muted, { marginTop: 10 }]}>
        Os SMS silenciados continuam na caixa de entrada, mas o celular não toca nem mostra notificação.
      </Text>
    </Card>
  );
}

function Row({ label, value, onChange }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent }} accessibilityLabel={label} />
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 17, fontWeight: '700', marginBottom: 4 },
  muted: { color: colors.muted, fontSize: 13 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  stepLabel: { color: colors.text, fontSize: 15, fontWeight: '600' },
  stepBtn: { minHeight: 44, minWidth: 72, borderRadius: 8, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  stepBtnText: { color: colors.accentText, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 12 },
  rowLabel: { color: colors.text, fontSize: 15, flex: 1 },
});
