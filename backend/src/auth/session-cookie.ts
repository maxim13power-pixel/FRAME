import type { CookieOptions, Request } from 'express';

export const SESSION_COOKIE_NAME = 'frame_session';

const SESSION_DURATIONS = {
  standard: 15 * 24 * 60 * 60 * 1000,
  rememberMe: 180 * 24 * 60 * 60 * 1000,
} as const;

export function getSessionCookieOptions(rememberMe = false): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: rememberMe ? SESSION_DURATIONS.rememberMe : SESSION_DURATIONS.standard,
  };
}

export function setSessionCookie(
  response: { cookie: (name: string, value: string, options: CookieOptions) => unknown },
  accessToken: string,
  rememberMe = false,
): string {
  const maxAge = rememberMe
    ? SESSION_DURATIONS.rememberMe
    : SESSION_DURATIONS.standard;
  response.cookie(SESSION_COOKIE_NAME, accessToken, getSessionCookieOptions(rememberMe));
  return new Date(Date.now() + maxAge).toISOString();
}

export function clearSessionCookie(
  response: { clearCookie: (name: string, options: CookieOptions) => unknown },
): void {
  const options = { ...getSessionCookieOptions() };
  delete options.maxAge;
  response.clearCookie(SESSION_COOKIE_NAME, options);
}

export function extractSessionTokenFromCookieHeader(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) {
      continue;
    }

    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value) || null;
    } catch {
      return null;
    }
  }

  return null;
}

export function isUnsafeCookieRequestFromUntrustedOrigin(
  request: Pick<Request, 'method' | 'headers'>,
  allowedOrigins: string[],
): boolean {
  if (!extractSessionTokenFromCookieHeader(request.headers.cookie)) return false;
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) return false;

  const origin = request.headers.origin;
  return typeof origin !== 'string' || !allowedOrigins.includes(origin);
}
