import {
  clearSessionCookie,
  extractSessionTokenFromCookieHeader,
  getSessionCookieOptions,
  isUnsafeCookieRequestFromUntrustedOrigin,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from './session-cookie';

describe('session cookies', () => {
  it('uses HttpOnly, SameSite=Lax cookies and the selected session duration', () => {
    expect(getSessionCookieOptions()).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * 24 * 60 * 60 * 1000,
    });
    expect(getSessionCookieOptions(true).maxAge).toBe(180 * 24 * 60 * 60 * 1000);
  });

  it('sets and clears the auth cookie without returning the JWT in the body', () => {
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    const response = { cookie, clearCookie };

    const expiry = setSessionCookie(response, 'signed.jwt', true);
    clearSessionCookie(response);

    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'signed.jwt',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
    expect(new Date(expiry).getTime()).toBeGreaterThan(Date.now());
    expect(clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  });

  it('extracts only the named cookie and rejects malformed encoding', () => {
    expect(
      extractSessionTokenFromCookieHeader('other=value; frame_session=abc.def; x=1'),
    ).toBe('abc.def');
    expect(extractSessionTokenFromCookieHeader('frame_session=%E0%A4%A')).toBeNull();
    expect(extractSessionTokenFromCookieHeader('not_frame_session=abc')).toBeNull();
  });

  it('rejects unsafe cookie-authenticated requests from missing or untrusted origins', () => {
    const allowed = ['https://frame-app.ru'];
    const request = (method: string, origin?: string) =>
      ({
        method,
        headers: {
          cookie: 'frame_session=abc',
          origin,
        },
      }) as Parameters<typeof isUnsafeCookieRequestFromUntrustedOrigin>[0];

    expect(isUnsafeCookieRequestFromUntrustedOrigin(request('POST'), allowed)).toBe(true);
    expect(
      isUnsafeCookieRequestFromUntrustedOrigin(
        request('POST', 'https://attacker.example'),
        allowed,
      ),
    ).toBe(true);
    expect(
      isUnsafeCookieRequestFromUntrustedOrigin(
        request('POST', 'https://frame-app.ru'),
        allowed,
      ),
    ).toBe(false);
    expect(isUnsafeCookieRequestFromUntrustedOrigin(request('GET'), allowed)).toBe(false);
  });
});
