// backend/src/auth/session-cookie.ts
// ⭐ №413: сессия в HttpOnly-cookie для браузера + CSRF-защита по Origin.
// Bearer остаётся рабочим (dual-mode): скрипты, API-клиенты и текущий фронт не ломаются,
// переход на cookie можно делать постепенно.
import type { CookieOptions, Request } from 'express';

export const SESSION_COOKIE_NAME = 'frame_session';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Сроки жизни сессии — такие же, как у JWT (rememberMe продлевает). */
export const SESSION_TTL_MS = {
  standard: 15 * DAY_MS,
  rememberMe: 180 * DAY_MS,
} as const;

/** Методы, для которых нужна защита от подделки запроса (CSRF). */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Опции cookie. `Secure` включается в проде (HTTPS) или принудительно через
 * SESSION_COOKIE_SECURE=1 — полезно, когда стенд уже на HTTPS, а NODE_ENV ещё development.
 */
export function getSessionCookieOptions(rememberMe = false): CookieOptions {
  return {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === 'production' ||
      process.env.SESSION_COOKIE_SECURE === '1',
    sameSite: 'lax',
    path: '/',
    maxAge: rememberMe ? SESSION_TTL_MS.rememberMe : SESSION_TTL_MS.standard,
  };
}

/** Ставит cookie сессии и возвращает ISO-дату её истечения (для ответа клиенту). */
export function setSessionCookie(
  response: {
    cookie: (name: string, value: string, options: CookieOptions) => unknown;
  },
  accessToken: string,
  rememberMe = false,
): string {
  const ttl = rememberMe ? SESSION_TTL_MS.rememberMe : SESSION_TTL_MS.standard;
  response.cookie(
    SESSION_COOKIE_NAME,
    accessToken,
    getSessionCookieOptions(rememberMe),
  );
  return new Date(Date.now() + ttl).toISOString();
}

/** Удаляет cookie сессии (logout). Значения maxAge/expires при удалении не передаём. */
export function clearSessionCookie(response: {
  clearCookie: (name: string, options: CookieOptions) => unknown;
}): void {
  const options = { ...getSessionCookieOptions() };
  delete options.maxAge;
  response.clearCookie(SESSION_COOKIE_NAME, options);
}

/** Достаёт токен из заголовка Cookie; null — если cookie нет или она битая. */
export function extractSessionTokenFromCookieHeader(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw) || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** origin из Referer (fallback, когда браузер не прислал Origin). */
function originFromReferer(referer: string | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * ⭐ №413: CSRF-гард. Блокируем только то, что действительно опасно:
 *  • запрос небезопасного метода (POST/PUT/PATCH/DELETE);
 *  • авторизация идёт именно cookie-сессией (Bearer не уязвим к CSRF);
 *  • источник (Origin/Referer) не входит в белый список CORS_ORIGINS.
 * Запросы без Origin и Referer считаем недоверенными: браузер их присылает всегда,
 * а не-браузерные клиенты должны использовать Bearer.
 */
export function isUnsafeCookieRequestFromUntrustedOrigin(
  request: Pick<Request, 'method' | 'headers'>,
  allowedOrigins: string[],
): boolean {
  if (!extractSessionTokenFromCookieHeader(request.headers.cookie)) return false;
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return false;

  const origin = request.headers.origin;
  const source =
    typeof origin === 'string' && origin.length > 0
      ? origin
      : originFromReferer(request.headers.referer);

  if (!source) return true;
  return !allowedOrigins.includes(source);
}

/**
 * ⭐ №413: IP клиента. За доверенным прокси (Amvera/Railway) правильный адрес даёт
 * `req.ip`; без настройки доверия он равен адресу прокси, поэтому сохраняем прежнее
 * поведение с x-forwarded-for как fallback.
 */
export function clientIpFromRequest(
  request: Pick<Request, 'headers' | 'ip' | 'socket'>,
): string {
  if (process.env.TRUST_PROXY_HOPS?.trim() && request.ip) return request.ip;
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return request.socket?.remoteAddress ?? '';
}
