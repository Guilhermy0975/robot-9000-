// Configurações: limites do motor, prefixos de risco, contatos confiáveis e bloqueados
import React, { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import DeviceProtection from '../components/DeviceProtection';
import { Button, Card, ErrorText, Input, Screen, Title } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme';

// Campos numéricos editáveis, com a faixa aceita pela API
const FIELDS = [
  { key: 'otpLimit', label: 'Máx. de códigos (OTP)', min: 1, max: 50 },
  { key: 'otpWindowSec', label: '…em quantos segundos', min: 10, max: 3600 },
  { key: 'senderLimit', label: 'Máx. de remetentes desconhecidos', min: 2, max: 100 },
  { key: 'senderWindowSec', label: '…em quantos segundos', min: 30, max: 3600 },
  { key: 'tempBlockMinutes', label: 'Bloqueio automático (minutos)', min: 1, max: 1440 },
  { key: 'defaultShieldHours', label: 'Blindagem padrão (horas)', min: 1, max: 72 },
];

export default function SettingsScreen() {
  const { signOut } = useAuth();
  const [form, setForm] = useState(null);
  const [whitelist, setWhitelist] = useState([]);
  const [blocked, setBlocked] = useState([]);
  const [newNumber, setNewNumber] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const [s, w, b] = await Promise.all([api.getSettings(), api.whitelist(), api.blocked()]);
      setForm({
        ...Object.fromEntries(FIELDS.map((f) => [f.key, String(s.settings[f.key])])),
        blockHighRisk: s.settings.blockHighRisk,
      });
      setWhitelist(w.whitelist);
      setBlocked(b.blocked);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function save() {
    // Valida as faixas antes de enviar
    const patch = { blockHighRisk: form.blockHighRisk };
    for (const f of FIELDS) {
      const n = Number(form[f.key]);
      if (!Number.isInteger(n) || n < f.min || n > f.max) {
        return setError(`"${f.label}" precisa ser um número entre ${f.min} e ${f.max}.`);
      }
      patch[f.key] = n;
    }
    setSaving(true);
    try {
      await api.saveSettings(patch);
      setError('');
      Alert.alert('Guizhrei', 'Configurações salvas.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function addContact() {
    if (!newNumber.trim()) return;
    try {
      await api.protex.whitelistAdd(newNumber.trim(), newLabel.trim() || undefined);
      setNewNumber('');
      setNewLabel('');
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  const remove = (fn, number) => async () => {
    try {
      await fn(number);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  if (!form) {
    return <Screen><Title>Ajustes</Title><ErrorText>{error}</ErrorText></Screen>;
  }

  return (
    <Screen>
      <Title subtitle="Ajuste quando o app deve considerar um ataque.">Ajustes</Title>
      <ErrorText>{error}</ErrorText>

      <DeviceProtection />

      <Card>
        <Text style={styles.section}>Limites de detecção</Text>
        {FIELDS.map((f) => (
          <Input
            key={f.key}
            label={f.label}
            value={form[f.key]}
            keyboardType="number-pad"
            onChangeText={(v) => setForm({ ...form, [f.key]: v.replace(/\D/g, '') })}
          />
        ))}
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Bloquear prefixos internacionais de risco</Text>
            <Text style={styles.small}>Ex.: +225, +234, +882 (golpes de ligação perdida)</Text>
          </View>
          <Switch
            value={form.blockHighRisk}
            onValueChange={(v) => setForm({ ...form, blockHighRisk: v })}
            trackColor={{ true: colors.accent }}
            accessibilityLabel="Bloquear prefixos internacionais de risco"
          />
        </View>
        <Button title="Salvar" onPress={save} loading={saving} />
      </Card>

      <Card>
        <Text style={styles.section}>Contatos confiáveis</Text>
        <Text style={[styles.small, { marginBottom: 12 }]}>Sempre passam, mesmo com o Modo Blindagem.</Text>
        {whitelist.map((c) => (
          <View key={c.id} style={styles.listRow}>
            <Text style={styles.listText}>{c.label ? `${c.label} · ` : ''}{c.number}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remover ${c.number}`} onPress={remove(api.protex.whitelistRemove, c.number)} style={styles.removeBtn}>
              <Text style={styles.removeText}>Remover</Text>
            </Pressable>
          </View>
        ))}
        <Input label="Número" value={newNumber} onChangeText={setNewNumber} keyboardType="phone-pad" placeholder="(11) 98888-7777" />
        <Input label="Nome (opcional)" value={newLabel} onChangeText={setNewLabel} placeholder="Mãe" />
        <Button title="Adicionar contato" variant="outline" onPress={addContact} />
      </Card>

      <Card>
        <Text style={styles.section}>Números bloqueados</Text>
        {blocked.length === 0 && <Text style={styles.small}>Nenhum número bloqueado manualmente.</Text>}
        {blocked.map((b) => (
          <View key={b.id} style={styles.listRow}>
            <Text style={styles.listText}>{b.number}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Desbloquear ${b.number}`} onPress={remove(api.protex.unblock, b.number)} style={styles.removeBtn}>
              <Text style={styles.removeText}>Desbloquear</Text>
            </Pressable>
          </View>
        ))}
      </Card>

      <Button title="Sair da conta" variant="outline" onPress={signOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginBottom: 12 },
  small: { color: colors.muted, fontSize: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  switchLabel: { color: colors.text, fontSize: 15 },
  listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 8 },
  listText: { color: colors.text, fontSize: 15, flexShrink: 1 },
  removeBtn: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  removeText: { color: colors.warning, fontWeight: '600' },
});
