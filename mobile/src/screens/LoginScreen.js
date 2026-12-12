// Tela de login e cadastro por telefone
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorText, Input, Screen } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { getApiUrl, setApiUrl } from '../api/client';
import { colors } from '../theme';

export default function LoginScreen() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [server, setServer] = useState(getApiUrl());
  const [showServer, setShowServer] = useState(false);

  const isRegister = mode === 'register';

  async function submit() {
    setError('');
    // Validação simples antes de chamar a API (a API valida de novo)
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) return setError('Digite o telefone com DDD.');
    if (password.length < (isRegister ? 8 : 1)) return setError('A senha precisa ter pelo menos 8 caracteres.');

    setLoading(true);
    try {
      if (server !== getApiUrl()) await setApiUrl(server);
      if (isRegister) await signUp(phone, password, name.trim() || undefined);
      else await signIn(phone, password);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={styles.brand}>
          <Text style={styles.logo}>Guizhrei</Text>
          <Text style={styles.tagline}>Proteção do seu número contra bombardeio de SMS e ligações</Text>
        </View>

        <Card>
          <Text style={styles.heading} accessibilityRole="header">{isRegister ? 'Criar conta' : 'Entrar'}</Text>
          {isRegister && (
            <Input label="Seu nome (opcional)" value={name} onChangeText={setName} autoComplete="name" />
          )}
          <Input
            label="Telefone com DDD"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            placeholder="(11) 99999-0000"
          />
          <Input
            label="Senha"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            placeholder={isRegister ? 'Mínimo de 8 caracteres' : ''}
          />
          <ErrorText>{error}</ErrorText>
          <Button title={isRegister ? 'Criar conta' : 'Entrar'} onPress={submit} loading={loading} />
        </Card>

        {/* Endereço do servidor (a API do backend) */}
        <Pressable accessibilityRole="button" onPress={() => setShowServer(!showServer)} style={styles.switch}>
          <Text style={styles.serverToggle}>Servidor: {server}</Text>
        </Pressable>
        {showServer && (
          <Card>
            <Input
              label="Endereço do servidor"
              value={server}
              onChangeText={setServer}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://192.168.0.10:3000"
            />
            <Text style={styles.serverHint}>
              Use o IP do computador onde roda o backend (mesma rede Wi-Fi) ou o endereço do servidor na internet.
            </Text>
          </Card>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => { setMode(isRegister ? 'login' : 'register'); setError(''); }}
          style={styles.switch}
        >
          <Text style={styles.switchText}>
            {isRegister ? 'Já tenho conta. Entrar' : 'Não tem conta? Criar agora'}
          </Text>
        </Pressable>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'center', marginTop: 48, marginBottom: 32 },
  logo: { color: colors.accent, fontSize: 40, fontWeight: '800', letterSpacing: 0.5 },
  tagline: { color: colors.muted, fontSize: 15, textAlign: 'center', marginTop: 8, maxWidth: 300 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '700', marginBottom: 16 },
  switch: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  switchText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  serverToggle: { color: colors.muted, fontSize: 13 },
  serverHint: { color: colors.muted, fontSize: 13 },
});
