// backend/src/auth/session-cookie.spec.ts
// ⭐ №413: cookie-сессия и CSRF-гард — чистая логика без Nest/БД.
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  clearSessionCookie,
  clientIpFromRequest,
  extractSessionTokenFromCookieHeader,
  getSessionCookieOptions,
  isUnsafeCookieRequestFromUntrustedOrigin,
  setSessionCookie,
} from './session-cookie';

describe('session-cookie', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: 'test' };
    delete process.env.SESSION_COOKIE_SECURE;
    delete process.env.TRUST_PROXY_HOPS;
  });
  afterAll(() => {
    process.env = originalEnv;
  });

  it('ставит HttpOnly cookie и возвращает ISO-срок', () => {
    const cookie = jest.fn();
    const expiresAt = setSessionCookie({ cookie }, 'tok-123');

    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'tok-123',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/' }),
    );
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(
      Date.now() + SESSION_TTL_MS.standard - 5000,
    );
  });

  it('rememberMe продлевает cookie до 180 дней', () => {
    const cookie = jest.fn();
    const expiresAt = setSessionCookie({ cookie }, 'tok', true);
    const options = cookie.mock.calls[0][2] as { maxAge: number };

    expect(options.maxAge).toBe(SESSION_TTL_MS.rememberMe);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(
      Date.now() + SESSION_TTL_MS.rememberMe - 5000,
    );
  });

  it('Secure включается в production и по флагу SESSION_COOKIE_SECURE', () => {
    process.env.NODE_ENV = 'production';
    expect(getSessionCookieOptions().secure).toBe(true);

    process.env.NODE_ENV = 'development';
    expect(getSessionCookieOptions().secure).toBe(false);

    process.env.SESSION_COOKIE_SECURE = '1';
    expect(getSessionCookieOptions().secure).toBe(true);
  });

  it('clearSessionCookie удаляет cookie без maxAge (иначе браузер её не сбросит)', () => {
    const clearCookie = jest.fn();
    clearSessionCookie({ clearCookie });

    const [name, options] = clearCookie.mock.calls[0] as [
      string,
      { maxAge?: number },
    ];
    expect(name).toBe(SESSION_COOKIE_NAME);
    expect(options.maxAge).toBeUndefined();
  });

  describe('extractSessionTokenFromCookieHeader', () => {
    it('находит токен среди других cookie', () => {
      expect(
        extractSessionTokenFromCookieHeader('a=1; frame_session=tok-42; b=2'),
      ).toBe('tok-42');
    });

    it('декодирует URI-значение', () => {
      expect(extractSessionTokenFromCookieHeader('frame_session=a%2Eb%2Ec')).toBe(
        'a.b.c',
      );
    });

    it('нет cookie / пустое значение / мусор → null', () => {
      expect(extractSessionTokenFromCookieHeader(undefined)).toBeNull();
      expect(extractSessionTokenFromCookieHeader('x=1')).toBeNull();
      expect(extractSessionTokenFromCookieHeader('frame_session=')).toBeNull();
      expect(extractSessionTokenFromCookieHeader('frame_session=%')).toBeNull();
    });
  });

  describe('CSRF-гард', () => {
    const allowed = ['https://frame-frontend.example'];
    const withCookie = { cookie: `${SESSION_COOKIE_NAME}=tok` };

    it('без cookie пропускает (Bearer не уязвим к CSRF)', () => {
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          { method: 'POST', headers: { origin: 'https://evil.example' } },
          allowed,
        ),
      ).toBe(false);
    });

    it('безопасные методы пропускает даже с cookie', () => {
      for (const method of ['GET', 'HEAD', 'OPTIONS']) {
        expect(
          isUnsafeCookieRequestFromUntrustedOrigin(
            {
              method,
              headers: { ...withCookie, origin: 'https://evil.example' },
            },
            allowed,
          ),
        ).toBe(false);
      }
    });

    it('POST с cookie и разрешённым Origin пропускает', () => {
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          { method: 'POST', headers: { ...withCookie, origin: allowed[0] } },
          allowed,
        ),
      ).toBe(false);
    });

    it('DELETE с cookie и чужим Origin блокирует', () => {
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          {
            method: 'DELETE',
            headers: { ...withCookie, origin: 'https://evil.example' },
          },
          allowed,
        ),
      ).toBe(true);
    });

    it('POST с cookie без Origin и Referer блокирует', () => {
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          { method: 'POST', headers: { ...withCookie } },
          allowed,
        ),
      ).toBe(true);
    });

    it('Referer используется как fallback и тоже проверяется', () => {
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          {
            method: 'POST',
            headers: { ...withCookie, referer: `${allowed[0]}/login` },
          },
          allowed,
        ),
      ).toBe(false);
      expect(
        isUnsafeCookieRequestFromUntrustedOrigin(
          {
            method: 'POST',
            headers: { ...withCookie, referer: 'https://evil.example/login' },
          },
          allowed,
        ),
      ).toBe(true);
    });
  });

  describe('clientIpFromRequest', () => {
    it('без доверия прокси берёт первый x-forwarded-for', () => {
      expect(
        clientIpFromRequest({
          headers: { 'x-forwarded-for': '5.5.5.5, 10.0.0.1' },
          ip: '10.0.0.1',
          socket: { remoteAddress: '10.0.0.1' },
        } as never),
      ).toBe('5.5.5.5');
    });

    it('с TRUST_PROXY_HOPS доверяет req.ip', () => {
      process.env.TRUST_PROXY_HOPS = '1';
      expect(
        clientIpFromRequest({
          headers: { 'x-forwarded-for': '5.5.5.5, 10.0.0.1' },
          ip: '5.5.5.5',
          socket: { remoteAddress: '10.0.0.1' },
        } as never),
      ).toBe('5.5.5.5');
    });

    it('без заголовка берёт адрес сокета', () => {
      expect(
        clientIpFromRequest({
          headers: {},
          socket: { remoteAddress: '127.0.0.1' },
        } as never),
      ).toBe('127.0.0.1');
    });
  });
});
