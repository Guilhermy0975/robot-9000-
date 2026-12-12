// Histórico de eventos bloqueados/permitidos, com "não era spam" (falso positivo)
import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { ErrorText } from '../components/ui';
import { formatDateTime, ruleLabels } from '../format';
import { colors, radius } from '../theme';

const FILTERS = [
  { key: 'blocked', label: 'Bloqueados' },
  { key: 'all', label: 'Todos' },
];

export default function HistoryScreen() {
  const [filter, setFilter] = useState('blocked');
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await api.events({ action: filter === 'all' ? undefined : 'blocked', limit: 100 });
      setEvents(res.events);
    } catch (e) {
      setError(e.message);
    }
  }, [filter]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // Marca como falso positivo: o remetente vira contato confiável
  const report = (item) => {
    Alert.alert(
      'Não era spam?',
      `${item.sender} passará a ser um contato confiável e não será mais bloqueado.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: async () => {
            try {
              const res = await api.protex.report(item.id);
              Alert.alert('Pronto', res.message);
              load();
            } catch (e) {
              Alert.alert('Erro', e.message);
            }
          },
        },
      ],
    );
  };

  const renderItem = ({ item }) => {
    const blocked = item.action === 'blocked';
    return (
      <View style={styles.item}>
        <View style={styles.itemTop}>
          <Text style={styles.sender}>{item.type === 'call' ? 'Ligação · ' : 'SMS · '}{item.sender}</Text>
          <Text style={[styles.badge, { color: blocked ? colors.warning : colors.accent }]}>
            {item.falsePositive ? 'Liberado' : blocked ? 'Bloqueado' : 'Permitido'}
          </Text>
        </View>
        {item.body ? <Text style={styles.body} numberOfLines={2}>{item.body}</Text> : null}
        <Text style={styles.meta}>
          {formatDateTime(item.createdAt)}{item.rule ? ` · ${ruleLabels[item.rule] || item.rule}` : ''}
        </Text>
        {blocked && !item.falsePositive && (
          <Pressable accessibilityRole="button" onPress={() => report(item)} style={styles.reportBtn}>
            <Text style={styles.reportText}>Não era spam</Text>
          </Pressable>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={styles.title} accessibilityRole="header">Histórico</Text>
      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable
            key={f.key}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === f.key }}
            onPress={() => setFilter(f.key)}
            style={[styles.filter, filter === f.key && styles.filterOn]}
          >
            <Text style={[styles.filterText, filter === f.key && { color: colors.accentText }]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ paddingHorizontal: 16 }}><ErrorText>{error}</ErrorText></View>
      <FlatList
        data={events}
        keyExtractor={(e) => String(e.id)}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16, paddingTop: 4 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        ListEmptyComponent={<Text style={styles.empty}>Nada por aqui ainda.</Text>}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '700', paddingHorizontal: 16, paddingTop: 16 },
  filters: { flexDirection: 'row', gap: 8, padding: 16 },
  filter: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  filterOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  filterText: { color: colors.text, fontWeight: '600' },
  item: { backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 14, marginBottom: 10 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  sender: { color: colors.text, fontWeight: '700', fontSize: 15, flexShrink: 1 },
  badge: { fontWeight: '700', fontSize: 13 },
  body: { color: colors.muted, marginTop: 6, fontSize: 14 },
  meta: { color: colors.muted, marginTop: 6, fontSize: 12 },
  reportBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 4 },
  reportText: { color: colors.accent, fontWeight: '600' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
});
