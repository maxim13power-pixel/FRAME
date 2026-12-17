// backend/src/auth/auth.controller.spec.ts
// ⭐ №413: cookie-сессия в контроллере входа + сохранение совместимости (Bearer).
// CaptchaService тянет HttpModule/axios — контроллеру он не нужен (как в auth.service.spec)
jest.mock('../captcha', () => ({ CaptchaService: class CaptchaService {} }));


import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { SESSION_COOKIE_NAME } from './session-cookie';

const createResponse = () => ({
  cookie: jest.fn(),
  clearCookie: jest.fn(),
  redirect: jest.fn(),
});

const createRequest = (extra: Record<string, unknown> = {}) => ({
  headers: {},
  ip: '5.5.5.5',
  socket: { remoteAddress: '10.0.0.1' },
  ...extra,
});

describe('AuthController (⭐ №413)', () => {
  let authService: {
    loginWithGuard: jest.Mock;
    logoutAll: jest.Mock;
    register: jest.Mock;
    changePassword: jest.Mock;
    verifyEmail: jest.Mock; // ⭐ №422
  };
  let yandex: { createState: jest.Mock; authorizeUrl: jest.Mock; verifyState: jest.Mock };
  let controller: AuthController;
  let response: ReturnType<typeof createResponse>;

  beforeEach(() => {
    authService = {
      loginWithGuard: jest.fn().mockResolvedValue({
        access_token: 'jwt-1',
        user: { id: 7, name: 'Пётр' },
      }),
      logoutAll: jest.fn().mockResolvedValue({ ok: true }),
      register: jest
        .fn()
        .mockResolvedValue({ message: 'Код отправлен на email', devCode: '123456' }),
      changePassword: jest.fn().mockResolvedValue({
        access_token: 'jwt-2',
        user: { id: 7 },
        message: 'Пароль изменён',
      }),
      // ⭐ №422: подтверждение кода регистрации тоже выдаёт сессию
      verifyEmail: jest.fn().mockResolvedValue({
        access_token: 'jwt-3',
        user: { id: 8, name: 'Новый' },
      }),
    };
    yandex = {
      createState: jest.fn().mockReturnValue('1700000000000.sig'),
      authorizeUrl: jest.fn().mockReturnValue('https://oauth.yandex.ru/authorize?x=1'),
      verifyState: jest.fn(),
    };
    controller = new AuthController(authService as never, yandex as never);
    response = createResponse();
  });

  it('логин ставит HttpOnly cookie и по-прежнему отдаёт access_token (dual-mode)', async () => {
    const result = await controller.login(
      { email: 'a@b.c', password: 'secret-pass' } as never,
      createRequest() as never,
      response as never,
    );

    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'jwt-1',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result.access_token).toBe('jwt-1');
    expect(typeof result.sessionExpiresAt).toBe('string');
    expect(authService.loginWithGuard).toHaveBeenCalledWith(
      // без TRUST_PROXY_HOPS берётся адрес сокета (см. clientIpFromRequest)
      expect.objectContaining({ identifier: 'a@b.c', ip: '10.0.0.1' }),
    );
  });

  it('без email и телефона → 401, сервис не вызывается', async () => {
    await expect(
      controller.login(
        { password: 'secret-pass' } as never,
        createRequest() as never,
        response as never,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(authService.loginWithGuard).not.toHaveBeenCalled();
  });

  it('logout гасит cookie (идемпотентно, без guard)', () => {
    expect(controller.logout(response as never)).toEqual({
      message: 'Вы вышли из системы',
    });
    expect(response.clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.anything(),
    );
  });

  it('logout-all отзывает токены и гасит cookie', async () => {
    const result = await controller.logoutAll(
      { user: { userId: 7 } } as never,
      response as never,
    );

    expect(result).toEqual({ ok: true });
    expect(authService.logoutAll).toHaveBeenCalledWith(7);
    expect(response.clearCookie).toHaveBeenCalled();
  });

  it('смена пароля ставит новую cookie: старый токен умирает вместе со старой cookie', async () => {
    const result = await controller.changePassword(
      { currentPassword: 'old-pass1', newPassword: 'new-pass2' } as never,
      { user: { userId: 7 } } as never,
      response as never,
    );

    expect(authService.changePassword).toHaveBeenCalledWith(7, {
      currentPassword: 'old-pass1',
      newPassword: 'new-pass2',
    });
    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'jwt-2',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(typeof result.sessionExpiresAt).toBe('string');
  });

  it('register передаёт IP из x-forwarded-for', async () => {
    await controller.register(
      { email: 'a@b.c' } as never,
      createRequest({ headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } }) as never,
    );

    expect(authService.register).toHaveBeenCalledWith(
      expect.anything(),
      '9.9.9.9',
    );
  });

  // ⭐ №422: вход после кода регистрации должен давать cookie, иначе первый же
  // запрос к API отвечает 401 и человека выбрасывает назад на форму.
  it('подтверждение кода ставит HttpOnly cookie сессии', async () => {
    const result = await controller.verifyEmail(
      { email: 'a@b.c', code: '123456' } as never,
      response as never,
    );

    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'jwt-3',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toMatchObject({
      access_token: 'jwt-3',
      sessionExpiresAt: expect.any(String),
    });
  });
});

