import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { clearAuthStorage, clearLegacyToken, safeParse, USER_KEY } from '../utils/storage';

// ⭐ Шаг 100 (P1-8): `user` — сырой ответ бэкенда (id, fullName, email, phone, role, hidePrices…),
// его читают десятки страниц. Строгая типизация — отдельный шаг (P2): мгновенно сломает пол-проекта.
// Поэтому any разрешён ТОЧЕЧНО здесь (тип-алиас), а не по всему файлу.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BackendUser = any;

interface AuthContextType {
  /** Совместимый флаг авторизации; сам JWT хранится только в HttpOnly cookie. */
  token: boolean;
  user: BackendUser | null;
  login: (user: BackendUser, sessionExpiresAt?: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  // ⭐ Шаг 99 (P1-6): читаем сессию через безопасные хелперы —
  // битый JSON в 'user' больше не роняет приложение при старте.
  const [token, setToken] = useState<boolean>(() => Boolean(safeParse(USER_KEY)));
  const [user, setUser] = useState<BackendUser | null>(safeParse(USER_KEY));

  const login = (newUser: BackendUser, sessionExpiresAt?: string) => {
    const authenticatedUser = {
      ...newUser,
      sessionExpiresAt:
        sessionExpiresAt ?? newUser?.sessionExpiresAt ?? user?.sessionExpiresAt ?? null,
    };
    clearLegacyToken();
    localStorage.setItem(USER_KEY, JSON.stringify(authenticatedUser));
    setToken(true);
    setUser(authenticatedUser);
  };

  const logout = useCallback(() => {
    // ⭐ Шаг 99: ключи чистятся в одном месте (utils/storage.ts)
    clearAuthStorage();
    setToken(false);
    setUser(null);
    void api.post('/auth/logout').catch((error: unknown) => {
      console.warn('Не удалось завершить серверную сессию', error);
    });
  }, []);

  // ⭐ Шаг 100 (P1-8): SOFT LOGOUT.
  // api.ts на 401 чистит локальную сессию и диспатчит 'auth:logout'; ловим событие здесь и
  // уводим на /login через роутер — без перезагрузки страницы и потери SPA-состояния.
  useEffect(() => {
    clearLegacyToken();
    const handleSoftLogout = () => {
      logout();
      navigate('/login', { replace: true });
    };
    window.addEventListener('auth:logout', handleSoftLogout);
    return () => window.removeEventListener('auth:logout', handleSoftLogout);
  }, [logout, navigate]);

  return (
    <AuthContext.Provider value={{ token, user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};