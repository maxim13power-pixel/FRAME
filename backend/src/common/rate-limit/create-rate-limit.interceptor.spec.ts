// backend/src/common/rate-limit/create-rate-limit.interceptor.spec.ts
// ⭐ №470: interceptor читает @RateLimitCreates() и возвращает 429 с Retry-After.
import { CallHandler, ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { RateLimitCreates } from './create-rate-limit.decorator';
import { CreateRateLimitInterceptor } from './create-rate-limit.interceptor';
import type { CreateRateLimitService } from './create-rate-limit.service';

class TestController {
  @RateLimitCreates()
  create(this: void): string {
    return 'ok';
  }

  read(this: void): string {
    return 'ok';
  }
}

const contextFor = (
  handler: () => string,
  response: { setHeader: jest.Mock },
): ExecutionContext =>
  ({
    getHandler: () => handler,
    getClass: () => TestController,
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', user: { userId: 7 } }),
      getResponse: () => response,
    }),
  }) as unknown as ExecutionContext;

const next: CallHandler = { handle: () => of('ok') };

describe('CreateRateLimitInterceptor (№470)', () => {
  it('пропускает, пока сервис разрешает', () => {
    const check = jest
      .fn()
      .mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
    const throttle = {
      check,
    } as unknown as CreateRateLimitService;
    const interceptor = new CreateRateLimitInterceptor(
      new Reflector(),
      throttle,
    );
    const response = { setHeader: jest.fn() };

    const result = interceptor.intercept(
      contextFor(TestController.prototype.create, response),
      next,
    );

    expect(result).toBeDefined();
    expect(check).toHaveBeenCalledWith(7);
    expect(response.setHeader).not.toHaveBeenCalled();
  });

  it('на отказе бросает 429 и ставит Retry-After', () => {
    const check = jest
      .fn()
      .mockReturnValue({ allowed: false, retryAfterSeconds: 8 });
    const throttle = {
      check,
    } as unknown as CreateRateLimitService;
    const interceptor = new CreateRateLimitInterceptor(
      new Reflector(),
      throttle,
    );
    const response = { setHeader: jest.fn() };

    expect(() =>
      interceptor.intercept(
        contextFor(TestController.prototype.create, response),
        next,
      ),
    ).toThrow(HttpException);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '8');
  });

  it('метод без декоратора не проверяется', () => {
    const check = jest.fn();
    const throttle = {
      check,
    } as unknown as CreateRateLimitService;
    const interceptor = new CreateRateLimitInterceptor(
      new Reflector(),
      throttle,
    );

    interceptor.intercept(
      contextFor(TestController.prototype.read, { setHeader: jest.fn() }),
      next,
    );

    expect(check).not.toHaveBeenCalled();
  });
});
