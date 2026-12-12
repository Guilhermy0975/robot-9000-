// Barra colorida do score de risco (0–100)
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, riskColors } from '../theme';

export default function RiskBar({ score = 0, level = 'baixo', label = 'Baixo', title = 'Nível de exposição' }) {
  const color = riskColors[level] || colors.accent;
  const pct = Math.max(0, Math.min(100, score));

  return (
    <View accessible accessibilityLabel={`${title}: ${score} de 100, ${label}`}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text style={[styles.value, { color }]}>{score}/100 · {label}</Text>
      </View>

      {/* Trilho com a faixa preenchida */}
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>

      {/* Marcações das faixas: baixo, moderado, alto, crítico */}
      <View style={styles.scale}>
        <Text style={styles.scaleText}>Baixo</Text>
        <Text style={styles.scaleText}>Moderado</Text>
        <Text style={styles.scaleText}>Alto</Text>
        <Text style={styles.scaleText}>Crítico</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  title: { color: colors.text, fontSize: 16, fontWeight: '600' },
  value: { fontSize: 15, fontWeight: '700' },
  track: { height: 14, borderRadius: 7, backgroundColor: '#0E1116', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 7 },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  scaleText: { color: colors.muted, fontSize: 11 },
});
