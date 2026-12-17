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
  /** ⭐ №415: JWT живёт только в HttpOnly cookie, здесь — флаг «есть сессия». */
  token: boolean;
  user: BackendUser | null;
  login: (user: BackendUser, sessionExpiresAt?: string | null) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  // ⭐ Шаг 99 (P1-6): читаем сессию через безопасные хелперы —
  // битый JSON в 'user' больше не роняет приложение при старте.
  const [token, setToken] = useState<boolean>(() => Boolean(safeParse(USER_KEY)));
  const [user, setUser] = useState<BackendUser | null>(safeParse(USER_KEY));

  const login = (newUser: BackendUser, sessionExpiresAt?: string | null) => {
    // ⭐ №415: токен в localStorage не пишем — его место в HttpOnly cookie.
    clearLegacyToken();
    const profile = {
      ...newUser,
      sessionExpiresAt: sessionExpiresAt ?? newUser?.sessionExpiresAt ?? null,
    };
    localStorage.setItem(USER_KEY, JSON.stringify(profile));
    setToken(true);
    setUser(profile);
  };

  const logout = useCallback(() => {
    // ⭐ Шаг 99: ключи чистятся в одном месте (utils/storage.ts)
    clearAuthStorage();
    setToken(false);
    setUser(null);
    // ⭐ №415: гасим серверную cookie (эндпоинт идемпотентный, ошибку глотаем)
    void api.post('/auth/logout').catch(() => undefined);
  }, []);

  // ⭐ №419: сессия может существовать БЕЗ записи в localStorage — после входа через
  // Яндекс (cookie ставит бэкенд при редиректе) или после очистки storage.
  // Спрашиваем /auth/me один раз: 200 → восстанавливаем профиль, 401 → гость.
  useEffect(() => {
    if (safeParse(USER_KEY)) return;
    let cancelled = false;
    api
      .get('/auth/me')
      .then(({ data }) => {
        if (!cancelled && data?.id) login(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ⭐ Шаг 100 (P1-8): SOFT LOGOUT.
  // api.ts на 401 чистит сессию и диспатчит 'auth:logout'; ловим событие здесь и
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