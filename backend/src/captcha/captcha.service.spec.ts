// backend/src/captcha/captcha.service.spec.ts
// ⭐ №418: политика fail-open/fail-closed и разбор ответов Яндекса.
// @nestjs/axios поставляется как ESM и ломает парсер Jest — подменяем модуль.
jest.mock('@nestjs/axios', () => ({ HttpService: class HttpService {} }));

import { of, throwError } from 'rxjs';
import { CaptchaService } from './captcha.service';

const make = (opts: { key?: string; response?: unknown; error?: boolean }) => {
  const http = {
    get: jest.fn(() =>
      opts.error
        ? throwError(() => new Error('network down'))
        : of({ data: opts.response }),
    ),
  };
  const config = {
    get: jest.fn((name: string) =>
      name === 'SMARTCAPTCHA_SERVER_KEY' ? opts.key : undefined,
    ),
  };
  return new CaptchaService(http as never, config as never);
};

describe('CaptchaService (⭐ №418)', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: 'test' };
    delete process.env.CAPTCHA_FAIL_OPEN;
  });
  afterAll(() => {
    process.env = originalEnv;
  });

  it('пустой токен → false, без запроса к Яндексу', async () => {
    const service = make({ key: 'secret' });
    await expect(service.validate('', '1.2.3.4')).resolves.toBe(false);
    await expect(service.validate(undefined, '1.2.3.4')).resolves.toBe(false);
  });

  it('нет серверного ключа: dev → пропускает, prod → отказывает', async () => {
    process.env.NODE_ENV = 'development';
    await expect(make({}).validate('token', '1.2.3.4')).resolves.toBe(true);

    process.env.NODE_ENV = 'production';
    await expect(make({}).validate('token', '1.2.3.4')).resolves.toBe(false);
  });

  it('status=ok → true', async () => {
    const service = make({
      key: 'secret',
      response: { status: 'ok', message: '', host: 'frame-app.ru' },
    });
    await expect(service.validate('token', '1.2.3.4')).resolves.toBe(true);
  });

  it('status=failed (робот или битый токен) → false', async () => {
    const service = make({
      key: 'secret',
      response: { status: 'failed', message: 'Invalid or expired Token.' },
    });
    await expect(service.validate('token', '1.2.3.4')).resolves.toBe(false);
  });

  it('сеть упала: prod → fail-closed (false)', async () => {
    process.env.NODE_ENV = 'production';
    const service = make({ key: 'secret', error: true });
    await expect(service.validate('token', '1.2.3.4')).resolves.toBe(false);
  });

  it('сеть упала: dev → fail-open (true), и это можно переопределить', async () => {
    process.env.NODE_ENV = 'development';
    await expect(
      make({ key: 'secret', error: true }).validate('token', '1.2.3.4'),
    ).resolves.toBe(true);

    process.env.CAPTCHA_FAIL_OPEN = '0';
    await expect(
      make({ key: 'secret', error: true }).validate('token', '1.2.3.4'),
    ).resolves.toBe(false);

    process.env.NODE_ENV = 'production';
    process.env.CAPTCHA_FAIL_OPEN = '1';
    await expect(
      make({ key: 'secret', error: true }).validate('token', '1.2.3.4'),
    ).resolves.toBe(true);
  });

  // ⭐ №420: причина отказа должна доезжать до UI, а не тонуть в логах
  describe('failureHint (№420)', () => {
    it('домен не в списке хостов → понятная подсказка', async () => {
      const service = make({
        key: 'secret',
        response: { status: 'failed', message: 'Invalid hostname' },
      });
      await service.validate('token', '1.2.3.4');
      expect(service.failureHint()).toBe(
        'домен не разрешён в настройках SmartCaptcha',
      );
    });

    it('чужой серверный ключ → подсказка про ключ', async () => {
      const service = make({
        key: 'secret',
        response: { status: 'failed', message: 'Invalid input secret' },
      });
      await service.validate('token', '1.2.3.4');
      expect(service.failureHint()).toContain('серверный ключ');
    });

    it('неизвестный ответ Яндекса отдаётся как есть', async () => {
      const service = make({
        key: 'secret',
        response: { status: 'failed', message: 'Something odd' },
      });
      await service.validate('token', '1.2.3.4');
      expect(service.failureHint()).toBe('ответ Яндекса: Something odd');
    });

    it('успех сбрасывает причину', async () => {
      const service = make({ key: 'secret', response: { status: 'ok' } });
      await service.validate('token', '1.2.3.4');
      expect(service.lastFailure).toBeNull();
      expect(service.failureHint()).toBe('');
    });

    // ⭐ №420: «капча не проходит» часто = Amvera не дотянулась до Яндекса
    it('сетевой сбой: причина видна в подсказке', async () => {
      process.env.NODE_ENV = 'production';
      const service = make({ key: 'secret', error: true });
      await expect(service.validate('token', '1.2.3.4')).resolves.toBe(false);
      expect(service.failureHint()).toContain('не удалось спросить Яндекс');
      expect(service.failureHint()).toContain('network down');
    });

    it('HTTP-ошибка провайдера: статус и тело попадают в подсказку', async () => {
      const http = {
        get: jest.fn(() =>
          throwError(() => {
            const err = new Error('Request failed with status code 400') as Error & {
              response?: { status?: number; data?: unknown };
            };
            err.response = { status: 400, data: { message: 'Bad ip' } };
            return err;
          }),
        ),
      };
      const config = { get: jest.fn(() => 'secret') };
      const service = new CaptchaService(http as never, config as never);
      process.env.NODE_ENV = 'production';
      await expect(service.validate('token', '')).resolves.toBe(false);
      expect(service.failureHint()).toContain('HTTP 400');
      expect(service.failureHint()).toContain('Bad ip');
    });
  });
});
