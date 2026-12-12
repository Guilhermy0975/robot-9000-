// Tela Protex: os 10 comandos de proteção, cada um com seu botão.
// O resultado aparece num "terminal" no topo, igual ao CLI.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { Card, Input, Screen, Title } from '../components/ui';
import { colors, radius } from '../theme';

// Cada comando: o que mostra, se precisa de número/ID e como chama a API
const COMMANDS = [
  { usage: 'protex status', desc: 'Score e status atual', run: () => api.protex.status() },
  { usage: 'protex scan', desc: 'Analisa a exposição do número', run: () => api.protex.scan() },
  { usage: 'protex shield on [horas]', desc: 'Ativa o Modo Blindagem', input: 'horas', run: (v) => api.protex.shieldOn(v ? Number(v) : undefined) },
  { usage: 'protex shield off', desc: 'Desativa a blindagem', run: () => api.protex.shieldOff() },
  { usage: 'protex block <numero>', desc: 'Bloqueia um número', input: 'numero', run: (v) => api.protex.block(v) },
  { usage: 'protex unblock <numero>', desc: 'Remove um bloqueio', input: 'numero', run: (v) => api.protex.unblock(v) },
  { usage: 'protex whitelist add <numero>', desc: 'Adiciona aos confiáveis', input: 'numero', run: (v) => api.protex.whitelistAdd(v) },
  { usage: 'protex whitelist remove <numero>', desc: 'Remove dos confiáveis', input: 'numero', run: (v) => api.protex.whitelistRemove(v) },
  { usage: 'protex report <evento_id>', desc: 'Marca falso positivo', input: 'id', run: (v) => api.protex.report(v) },
  { usage: 'protex panic', desc: 'Blindagem máxima 24h + avisa contatos', danger: true, run: () => api.protex.panic() },
];

const NEEDS = { numero: 'um número', id: 'o ID do evento (veja no histórico)' };

export default function ProtexScreen() {
  const [arg, setArg] = useState('');
  const [output, setOutput] = useState('Toque num comando para executar.');
  const [busy, setBusy] = useState(null);

  async function execute(cmd) {
    const value = arg.trim();
    if (cmd.input && cmd.input !== 'horas' && !value) {
      setOutput(`$ ${cmd.usage}\nInforme ${NEEDS[cmd.input]} no campo acima.`);
      return;
    }
    const shown = cmd.input ? cmd.usage.replace(/<[^>]+>|\[[^\]]+\]/, value).trim() : cmd.usage;
    setBusy(cmd.usage);
    try {
      const res = await cmd.run(value);
      const tips = res.data?.tips ? '\n' + res.data.tips.map((t) => `• ${t}`).join('\n') : '';
      setOutput(`$ ${shown}\n${res.message}${tips}`);
    } catch (e) {
      setOutput(`$ ${shown}\nErro: ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Title subtitle="Os mesmos comandos do terminal, em botões.">Protex</Title>

      {/* Saída estilo terminal */}
      <View style={styles.terminal} accessibilityLiveRegion="polite">
        <Text style={styles.terminalText} selectable>{output}</Text>
      </View>

      <Input
        label="Número, ID do evento ou horas"
        value={arg}
        onChangeText={setArg}
        placeholder="+5511988887777 · 42 · 6"
        autoCapitalize="none"
      />

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {COMMANDS.map((cmd, i) => (
          <Pressable
            key={cmd.usage}
            accessibilityRole="button"
            accessibilityLabel={`${cmd.desc}: ${cmd.usage}`}
            onPress={() => execute(cmd)}
            disabled={busy !== null}
            style={({ pressed }) => [styles.cmd, i > 0 && styles.cmdBorder, pressed && { backgroundColor: '#1B2A2A' }]}
          >
            <Text style={[styles.cmdUsage, cmd.danger && { color: colors.danger }]}>
              {busy === cmd.usage ? 'executando…' : cmd.usage}
            </Text>
            <Text style={styles.cmdDesc}>{cmd.desc}</Text>
          </Pressable>
        ))}
      </Card>
    </Screen>
  );
}

const mono = { fontFamily: 'monospace' };

const styles = StyleSheet.create({
  terminal: { backgroundColor: '#05070A', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 14, minHeight: 110, marginBottom: 16 },
  terminalText: { ...mono, color: colors.accent, fontSize: 13, lineHeight: 19 },
  cmd: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 10, justifyContent: 'center' },
  cmdBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  cmdUsage: { ...mono, color: colors.text, fontSize: 14 },
  cmdDesc: { color: colors.muted, fontSize: 12, marginTop: 3 },
});
