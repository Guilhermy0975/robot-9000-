// Modo Blindagem: bloqueia todo SMS/ligação de quem não é contato confiável por X horas
import React, { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { Button, Card, ErrorText, Screen, Title } from '../components/ui';
import { formatUntil } from '../format';
import { colors, radius } from '../theme';

const HOURS = [1, 3, 6, 12, 24, 48];

export default function ShieldScreen() {
  const [status, setStatus] = useState(null);
  const [hours, setHours] = useState(6);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await api.protex.status();
      setStatus(res.data);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (key, fn) => {
    setBusy(key);
    try {
      const res = await fn();
      Alert.alert('Guizhrei', res.message);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const confirmPanic = () => {
    Alert.alert(
      'Ativar Modo Pânico?',
      'Bloqueia tudo de desconhecidos por 24 horas e avisa seus contatos confiáveis.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Ativar', style: 'destructive', onPress: () => act('panic', api.protex.panic) },
      ],
    );
  };

  const active = status?.shield?.active;

  return (
    <Screen>
      <Title subtitle="Só seus contatos confiáveis conseguem mandar SMS ou ligar.">Modo Blindagem</Title>
      <ErrorText>{error}</ErrorText>

      <Card style={active ? { borderColor: colors.accent } : null}>
        <Text style={[styles.state, { color: active ? colors.accent : colors.muted }]}>
          {active ? (status.shield.level === 'max' ? 'BLINDAGEM MÁXIMA' : 'BLINDAGEM ATIVA') : 'Desligada'}
        </Text>
        {active && <Text style={styles.until}>Até {formatUntil(status.shield.until)}</Text>}
        <Text style={styles.hint}>
          {status ? `${status.whitelistCount} contato(s) confiável(is) cadastrado(s).` : ' '}
          {status && status.whitelistCount === 0 ? ' Cadastre seus contatos em Ajustes antes de ligar.' : ''}
        </Text>
      </Card>

      {!active && (
        <Card>
          <Text style={styles.label}>Por quanto tempo?</Text>
          <View style={styles.hours}>
            {HOURS.map((h) => (
              <Pressable
                key={h}
                accessibilityRole="button"
                accessibilityState={{ selected: hours === h }}
                accessibilityLabel={`${h} horas`}
                onPress={() => setHours(h)}
                style={[styles.hour, hours === h && styles.hourOn]}
              >
                <Text style={[styles.hourText, hours === h && { color: colors.accentText }]}>{h}h</Text>
              </Pressable>
            ))}
          </View>
          <Button title={`Ativar por ${hours} horas`} onPress={() => act('on', () => api.protex.shieldOn(hours))} loading={busy === 'on'} />
        </Card>
      )}

      {active && (
        <Button title="Desativar blindagem" variant="outline" onPress={() => act('off', api.protex.shieldOff)} loading={busy === 'off'} />
      )}

      <View style={{ height: 24 }} />
      <Card style={{ borderColor: colors.danger }}>
        <Text style={styles.panicTitle}>Está sob ataque agora?</Text>
        <Text style={styles.hint}>O Modo Pânico liga a blindagem máxima por 24h e avisa quem é de confiança.</Text>
        <View style={{ height: 12 }} />
        <Button title="Modo Pânico" variant="danger" onPress={confirmPanic} loading={busy === 'panic'} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  state: { fontSize: 22, fontWeight: '800' },
  until: { color: colors.text, fontSize: 15, marginTop: 4 },
  hint: { color: colors.muted, fontSize: 14, marginTop: 8 },
  label: { color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 12 },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  hour: { minWidth: 64, minHeight: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  hourOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  hourText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  panicTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
});
