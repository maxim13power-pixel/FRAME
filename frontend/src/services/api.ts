// frontend/src/services/api.ts
//  Шаг 99 (P1-6): единый axios-инстанс для ВСЕХ запросов к бэкенду.
// - baseURL берётся из .env (VITE_API_URL) с fallback на API_BASE_URL из config.ts
// - request-интерцептор больше не нужен: сессия приходит HttpOnly cookie (⭐ №415),
//   axios отправляет её сам благодаря withCredentials
// - response-interceptor на 401 (кроме публичных auth-ручек) чистит сессию и
//   диспатчит 'auth:logout' — редирект делает AuthContext через роутер (soft logout)
import axios from 'axios';
import { API_BASE_URL } from '../config';
import { clearAuthStorage } from '../utils/storage';

/** Итоговый базовый URL API (expose для отладки/обратной совместимости) */
export const API_URL = (import.meta.env.VITE_API_URL as string) || API_BASE_URL;

// ⭐ Публичные ручки авторизации: 401 здесь означает «неверные данные»,
// а не «истёк токен». Их нельзя выкидывать на /login и затирать введённую форму.
const PUBLIC_AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/request-code',
  '/auth/verify',
  // ⭐ №419: /auth/me вызывается при старте, чтобы подхватить cookie-сессию после
  // входа через Яндекс. 401 здесь = «гость», а не «истёк токен» — не редиректим.
  '/auth/me',
];

const isPublicAuthRequest = (url?: string): boolean =>
  !!url && PUBLIC_AUTH_PATHS.some((path) => url.includes(path));

const api = axios.create({
  baseURL: API_URL,
  // ⭐ №415: сессия — HttpOnly cookie. withCredentials обязателен, иначе браузер
  // не приложит cookie к кросс-доменным запросам (front и api — разные поддомены).
  withCredentials: true,
  // ⭐ №212: Content-Type НЕ фиксируем. Раньше здесь стоял 'application/json', и axios
  // (1.x, см. formDataToJSON) при JSON-заголовке ПРЕВРАЩАЛ FormData в JSON — файл
  // не уходил на сервер, импорт отвечал 400 «Приложите файл». Для объектов axios
  // и так ставит application/json, а для FormData отдаёт выбор браузеру (boundary).
});

// ⭐ №415: заголовок Authorization больше не выставляем — сессия в HttpOnly cookie.
// Бэкенд всё ещё принимает Bearer (dual-mode), поэтому старые вкладки с токеном
// в localStorage продолжают работать до следующего входа.

// ⭐ Response: централизованный обработчик ошибок
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status: number | undefined = error?.response?.status;
    const url: string | undefined = error?.config?.url;

    if (status === 401 && !isPublicAuthRequest(url)) {
      // ⭐ Шаг 100 (P1-8): НИКАКОГО window.location.href здесь.
      // Жёсткая перезагрузка убивала SPA-состояние и давала React #418/#423.
      // Чистим сессию и сообщаем об этом событием — AuthContext сам сделает
      // navigate('/login', { replace: true }) через react-router.
      clearAuthStorage();
      window.dispatchEvent(new Event('auth:logout'));
    }

    // 403 и 500 тоже ловим — раньше молча проглатывались
    if (status === 403) {
      const message: string = error?.response?.data?.message || '';
      console.warn('⚠️ Доступ запрещён:', message);
      // ⭐ №168: отозванный доступ = read-only. Показываем модалку один раз,
      // чтобы человек понял, почему запись не прошла и где лежит копия.
      if (message.includes('Доступ отозван')) {
        window.dispatchEvent(
          new CustomEvent('frame:access-revoked', { detail: message }),
        );
      }
    }
    if (status && status >= 500) {
      console.error('❌ Ошибка сервера:', error?.response?.data?.message || error?.message);
    }

    return Promise.reject(error);
  },
);

export default api;