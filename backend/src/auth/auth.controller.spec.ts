jest.mock('./auth.service', () => ({
  AuthService: class AuthService {},
}));

import { AuthController } from './auth.controller';
import { SESSION_COOKIE_NAME } from './session-cookie';

describe('AuthController session cookies', () => {
  const authService = {
    loginWithGuard: jest.fn(),
    logoutAll: jest.fn(),
    changePassword: jest.fn(),
    verifyEmail: jest.fn(),
    register: jest.fn(),
    requestCode: jest.fn(),
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
  };
  let controller: AuthController;
  let response: { cookie: jest.Mock; clearCookie: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new AuthController(authService as never);
    response = { cookie: jest.fn(), clearCookie: jest.fn() };
  });

  it('sets the session cookie on login and omits the JWT from the response body', async () => {
    const user = { id: 7, name: 'Test User' };
    authService.loginWithGuard.mockResolvedValue({
      access_token: 'signed.jwt',
      user,
    });

    const result = await controller.login(
      { phone: '+70000000000', password: 'password', rememberMe: true } as never,
      {
        ip: '192.0.2.1',
        headers: { 'x-forwarded-for': '198.51.100.77' },
      } as never,
      response as never,
    );

    expect(authService.loginWithGuard).toHaveBeenCalledWith(
      expect.objectContaining({ ip: '192.0.2.1', rememberMe: true }),
    );
    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'signed.jwt',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', secure: false }),
    );
    expect(result).toMatchObject({ user });
    expect(result).not.toHaveProperty('access_token');
  });

  it('sets a cookie after email verification without returning the JWT', async () => {
    const user = { id: 8, name: 'New User' };
    authService.verifyEmail.mockResolvedValue({
      access_token: 'verified.jwt',
      user,
    });

    const result = await controller.verifyEmail(
      { email: 'new@example.com', code: '123456' } as never,
      response as never,
    );

    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'verified.jwt',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toMatchObject({ user });
    expect(result).not.toHaveProperty('access_token');
  });

  it('rotates the cookie after a password change without returning the JWT', async () => {
    const user = { id: 9, name: 'Updated User' };
    authService.changePassword.mockResolvedValue({
      access_token: 'rotated.jwt',
      user,
      message: 'Пароль изменён',
    });

    const result = await controller.changePassword(
      { currentPassword: 'old', newPassword: 'new' } as never,
      { user: { userId: 9 } } as never,
      response as never,
    );

    expect(response.cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'rotated.jwt',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toMatchObject({ user, message: 'Пароль изменён' });
    expect(result).not.toHaveProperty('access_token');
  });

  it('clears the session cookie on logout', () => {
    expect(controller.logout(response as never)).toEqual({
      message: 'Вы вышли из системы',
    });
    expect(response.clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  });
});
