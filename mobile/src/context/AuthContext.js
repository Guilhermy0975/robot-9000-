// Guarda a sessão (token JWT) com segurança no aparelho (Keychain / Keystore).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, loadApiUrl, setToken, setUnauthorizedHandler } from '../api/client';
import { disableDevice } from '../native/deviceSync';

const TOKEN_KEY = 'guizhrei_token';
const USER_KEY = 'guizhrei_user';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    await disableDevice(); // pausa o bloqueio no celular (ainda com o token, envia o que falta)
    setToken(null);
    setUser(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
  }, []);

  // Ao abrir o app, recupera a sessão salva
  useEffect(() => {
    setUnauthorizedHandler(() => { signOut(); });
    (async () => {
      try {
        await loadApiUrl();
        const token = await SecureStore.getItemAsync(TOKEN_KEY);
        const saved = await SecureStore.getItemAsync(USER_KEY);
        if (token && saved) {
          setToken(token);
          setUser(JSON.parse(saved));
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [signOut]);

  const saveSession = async ({ token, user: u }) => {
    setToken(token);
    setUser(u);
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(u));
  };

  const value = useMemo(() => ({
    user,
    loading,
    signIn: async (phone, password) => saveSession(await api.login(phone, password)),
    signUp: async (phone, password, name) => saveSession(await api.register(phone, password, name)),
    signOut,
  }), [user, loading, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
