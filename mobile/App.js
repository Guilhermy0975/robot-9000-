// Raiz do app: navegação entre login e as abas principais
import React, { useEffect } from 'react';
import { ActivityIndicator, AppState, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import ShieldScreen from './src/screens/ShieldScreen';
import ProtexScreen from './src/screens/ProtexScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { colors } from './src/theme';
import { setMutationHandler } from './src/api/client';
import { syncDevice } from './src/native/deviceSync';

const Tab = createBottomTabNavigator();

const navTheme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.panelAlt, border: colors.border, primary: colors.accent, text: colors.text },
};

// Ícone simples em texto (sem dependência extra). Troque por @expo/vector-icons se quiser.
const icons = { Início: '◉', Histórico: '≡', Blindagem: '⛨', Protex: '›_', Ajustes: '⚙' };
const tabIcon = (name) => ({ color }) => <Text style={{ color, fontSize: 18 }} accessible={false}>{icons[name]}</Text>;

// Mantém o celular sincronizado: ao entrar, ao voltar para o app, a cada minuto
// e depois de qualquer mudança (blindagem, listas, limites).
function useDeviceSync() {
  useEffect(() => {
    setMutationHandler(syncDevice);
    syncDevice();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') syncDevice(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') syncDevice(); }, 60_000);
    return () => {
      setMutationHandler(null);
      sub.remove();
      clearInterval(timer);
    };
  }, []);
}

function MainTabs() {
  useDeviceSync();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: tabIcon(route.name),
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.panelAlt, borderTopColor: colors.border },
      })}
    >
      <Tab.Screen name="Início" component={DashboardScreen} />
      <Tab.Screen name="Histórico" component={HistoryScreen} />
      <Tab.Screen name="Blindagem" component={ShieldScreen} />
      <Tab.Screen name="Protex" component={ProtexScreen} />
      <Tab.Screen name="Ajustes" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }
  return user ? <MainTabs /> : <LoginScreen />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer theme={navTheme}>
          <StatusBar style="light" />
          <Root />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
