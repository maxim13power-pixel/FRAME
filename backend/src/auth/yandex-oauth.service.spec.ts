// backend/src/auth/yandex-oauth.service.spec.ts
// ⭐ №419: вход через Яндекс ID — state, обмен кода, профиль, привязка аккаунта.
// CaptchaService (через AuthService → captcha/index) тянет ESM @nestjs/axios —
// подменяем модуль, как в auth.service.spec.
jest.mock('../captcha', () => ({ CaptchaService: class CaptchaService {} }));

import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { YandexOAuthService } from './yandex-oauth.service';

describe('YandexOAuthService (⭐ №419)', () => {
  const prisma = {
    oAuthAccount: { findUnique: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    user: { findUnique: jest.fn() },
  };
  const auth = { login: jest.fn(), loginOrCreateExternal: jest.fn() };
  let service: YandexOAuthService;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.JWT_SECRET = 'test-secret';
    process.env.YANDEX_OAUTH_CLIENT_ID = 'client-id';
    process.env.YANDEX_OAUTH_CLIENT_SECRET = 'client-secret';
    process.env.YANDEX_OAUTH_REDIRECT_URI =
      'https://api.frame-app.ru/auth/oauth/yandex/callback';
    service = new YandexOAuthService(prisma as never, auth as never);
  });

  describe('state (CSRF-защита)', () => {
    it('принимает свежий state', () => {
      const state = service.createState();
      expect(() => service.verifyState(state)).not.toThrow();
    });

    it('отклоняет подделанную подпись', () => {
      const state = service.createState();
      const [exp] = state.split('.');
      expect(() => service.verifyState(`${exp}.deadbeef`)).toThrow(
        BadRequestException,
      );
    });

    it('отклоняет просроченный state (10 минут)', () => {
      const old = service.createState(Date.now() - 11 * 60 * 1000);
      expect(() => service.verifyState(old)).toThrow(BadRequestException);
    });

    it('отклоняет мусор и пустое значение', () => {
      expect(() => service.verifyState(undefined)).toThrow(BadRequestException);
      expect(() => service.verifyState('abc')).toThrow(BadRequestException);
      expect(() => service.verifyState('1.2.3')).toThrow(BadRequestException);
    });
  });

  describe('authorizeUrl', () => {
    it('содержит код-флоу и наш redirect_uri', () => {
      const url = new URL(service.authorizeUrl('123.sig'));
      expect(url.origin + url.pathname).toBe(
        'https://oauth.yandex.ru/authorize',
      );
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('client_id')).toBe('client-id');
      expect(url.searchParams.get('state')).toBe('123.sig');
      expect(url.searchParams.get('redirect_uri')).toBe(
        'https://api.frame-app.ru/auth/oauth/yandex/callback',
      );
      // client_secret в браузер не уходит никогда
      expect(service.authorizeUrl('123.sig')).not.toContain('client-secret');
    });
  });

  describe('enabled', () => {
    it('false без ключей, true с ключами', () => {
      expect(service.enabled).toBe(true);
      delete process.env.YANDEX_OAUTH_CLIENT_SECRET;
      expect(service.enabled).toBe(false);
    });
  });

  const mockFetch = (init: {
    ok?: boolean;
    status?: number;
    body: unknown;
  }): jest.Mock => {
    const fn = jest.fn().mockResolvedValue({
      ok: init.ok ?? true,
      status: init.status ?? 200,
      text: async () => JSON.stringify(init.body),
      json: async () => init.body,
    });
    (global as unknown as { fetch: jest.Mock }).fetch = fn;
    return fn;
  };

  describe('exchangeCode', () => {
    it('меняет код на токен и передаёт client_secret только на сервере', async () => {
      const fetchMock = mockFetch({ body: { access_token: 'ya-token' } });

      await expect(service.exchangeCode('the-code')).resolves.toBe('ya-token');

      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toBe('https://oauth.yandex.ru/token');
      expect(options.method).toBe('POST');
      const body = new URLSearchParams(options.body);
      expect(body.get('grant_type')).toBe('authorization_code');
      expect(body.get('code')).toBe('the-code');
      expect(body.get('client_id')).toBe('client-id');
      expect(body.get('client_secret')).toBe('client-secret');
    });

    it('падает, если Яндекс не дал токен', async () => {
      mockFetch({ body: { error: 'invalid_grant' } });
      await expect(service.exchangeCode('bad')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('падает на HTTP-ошибке провайдера', async () => {
      mockFetch({ ok: false, status: 400, body: { error: 'bad' } });
      await expect(service.exchangeCode('bad')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('fetchProfile', () => {
    it('берёт id, default_email и real_name', async () => {
      mockFetch({
        body: {
          id: 987654,
          default_email: 'Ivan@Example.RU',
          real_name: 'Иван Петров',
          login: 'ivan',
        },
      });

      await expect(service.fetchProfile('ya-token')).resolves.toEqual({
        providerUserId: '987654',
        email: 'ivan@example.ru',
        fullName: 'Иван Петров',
      });
    });

    it('fallback: emails[0] и login вместо имени', async () => {
      mockFetch({ body: { id: '1', emails: ['a@b.ru'], login: 'petya' } });
      await expect(service.fetchProfile('t')).resolves.toEqual({
        providerUserId: '1',
        email: 'a@b.ru',
        fullName: 'petya',
      });
    });

    it('без email — понятная ошибка (а не «аккаунт без почты»)', async () => {
      mockFetch({ body: { id: 5, login: 'no-mail' } });
      await expect(service.fetchProfile('t')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('loginWithProfile (привязка аккаунта)', () => {
    const profile = {
      providerUserId: '42',
      email: 'user@frame-app.ru',
      fullName: 'Иван',
    };
    const session = { access_token: 'jwt', user: { id: 7 } };

    it('повторный вход: находит связку provider+id и не создаёт дубль', async () => {
      prisma.oAuthAccount.findUnique.mockResolvedValue({ userId: 7 });
      prisma.user.findUnique.mockResolvedValue({ id: 7, email: profile.email });
      auth.login.mockResolvedValue(session);

      await expect(service.loginWithProfile(profile)).resolves.toEqual(session);
      expect(prisma.oAuthAccount.create).not.toHaveBeenCalled();
      expect(auth.loginOrCreateExternal).not.toHaveBeenCalled();
    });

    it('первый вход с существующим email: связывает, а не создаёт второй аккаунт', async () => {
      prisma.oAuthAccount.findUnique.mockResolvedValue(null);
      prisma.user.findUnique.mockResolvedValue({ id: 9, email: profile.email });
      auth.login.mockResolvedValue({ access_token: 'jwt', user: { id: 9 } });

      await service.loginWithProfile(profile);

      expect(prisma.oAuthAccount.create).toHaveBeenCalledWith({
        data: { provider: 'yandex', providerUserId: '42', userId: 9 },
      });
      expect(auth.loginOrCreateExternal).not.toHaveBeenCalled();
    });

    it('новый пользователь: создаёт аккаунт и связку', async () => {
      prisma.oAuthAccount.findUnique.mockResolvedValue(null);
      prisma.user.findUnique.mockResolvedValue(null);
      auth.loginOrCreateExternal.mockResolvedValue(session);

      await expect(service.loginWithProfile(profile, true)).resolves.toEqual(
        session,
      );
      expect(auth.loginOrCreateExternal).toHaveBeenCalledWith(
        { email: profile.email, fullName: 'Иван' },
        true,
      );
      expect(prisma.oAuthAccount.create).toHaveBeenCalledWith({
        data: { provider: 'yandex', providerUserId: '42', userId: 7 },
      });
    });

    // ⭐ №422: удалённый аккаунт — старая связка снимается, вход как новый
    it('удалённый аккаунт (email=null) не пускает под «Удалённым пользователем»', async () => {
      prisma.oAuthAccount.findUnique.mockResolvedValue({ userId: 3 });
      prisma.user.findUnique
        .mockResolvedValueOnce({
          id: 3,
          email: null,
          fullName: 'Удалённый пользователь',
        })
        .mockResolvedValueOnce(null);
      auth.loginOrCreateExternal.mockResolvedValue(session);

      await service.loginWithProfile(profile);

      expect(prisma.oAuthAccount.deleteMany).toHaveBeenCalledWith({
        where: { provider: 'yandex', providerUserId: '42' },
      });
      expect(auth.login).not.toHaveBeenCalled();
      expect(auth.loginOrCreateExternal).toHaveBeenCalledWith(
        { email: profile.email, fullName: 'Иван' },
        false,
      );
    });

    it('гонка двух callback-ов (P2002) не ломает вход', async () => {
      prisma.oAuthAccount.findUnique.mockResolvedValue(null);
      prisma.user.findUnique.mockResolvedValue({ id: 9, email: profile.email });
      prisma.oAuthAccount.create.mockRejectedValue({ code: 'P2002' });
      auth.login.mockResolvedValue({ access_token: 'jwt', user: { id: 9 } });

      await expect(service.loginWithProfile(profile)).resolves.toEqual({
        access_token: 'jwt',
        user: { id: 9 },
      });
    });
  });
});


