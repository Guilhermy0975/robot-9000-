// Dashboard: SMS/ligações bloqueados, score de risco e status da proteção
import React, { useCallback, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import DeviceProtection from '../components/DeviceProtection';
import RiskBar from '../components/RiskBar';
import StatCard from '../components/StatCard';
import { Button, Card, ErrorText, Screen, Title } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { formatUntil } from '../format';
import { colors } from '../theme';

export default function DashboardScreen({ navigation }) {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      setStats(await api.stats());
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Recarrega sempre que a tela aparece
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const shieldOn = stats?.shield?.active;
  const tempOn = stats?.tempBlock?.active;

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
      <Title subtitle={user?.phone}>Olá{user?.name ? `, ${user.name}` : ''}</Title>
      <ErrorText>{error}</ErrorText>

      {/* Lembrete para ativar o bloqueio real no Android (some quando está tudo ativo) */}
      <DeviceProtection compact onOpenSettings={() => navigation.navigate('Ajustes')} />

      {/* Status geral */}
      <Card style={shieldOn ? styles.cardShield : null}>
        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: shieldOn ? colors.accent : tempOn ? colors.warning : colors.accent }]} />
          <Text style={styles.statusText}>
            {shieldOn
              ? `Modo Blindagem ${stats.shield.level === 'max' ? 'MÁXIMO ' : ''}ativo`
              : tempOn ? 'Ataque detectado: bloqueio automático ligado' : 'Proteção automática ligada'}
          </Text>
        </View>
        <Text style={styles.statusSub}>
          {shieldOn
            ? `Só contatos confiáveis passam até ${formatUntil(stats.shield.until)}.`
            : tempOn
              ? `Desconhecidos bloqueados até ${formatUntil(stats.tempBlock.until)}.`
              : 'O app bloqueia sozinho quando detecta uma avalanche de códigos.'}
        </Text>
      </Card>

      {/* Números */}
      <View style={styles.row}>
        <StatCard label="SMS bloqueados" value={stats?.smsBlocked ?? '–'} />
        <View style={{ width: 12 }} />
        <StatCard label="Ligações bloqueadas" value={stats?.callsBlocked ?? '–'} />
      </View>

      <Card>
        <RiskBar
          score={stats?.risk?.score ?? 0}
          level={stats?.risk?.level ?? 'baixo'}
          label={stats?.risk?.label ?? 'Baixo'}
        />
        <Text style={styles.small}>
          {stats ? `${stats.blocked24h} bloqueio(s) nas últimas 24h · ${stats.alerts7d} ataque(s) em 7 dias` : ' '}
        </Text>
      </Card>

      <Button
        title={shieldOn ? 'Gerenciar Modo Blindagem' : 'Ativar Modo Blindagem'}
        onPress={() => navigation.navigate('Blindagem')}
      />
      <View style={{ height: 12 }} />
      <Button title="Ver histórico" variant="outline" onPress={() => navigation.navigate('Histórico')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginBottom: 16 },
  cardShield: { borderColor: colors.accent },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 10 },
  statusText: { color: colors.text, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  statusSub: { color: colors.muted, fontSize: 14, marginTop: 6 },
  small: { color: colors.muted, fontSize: 13, marginTop: 12 },
});
