// backend/src/common/rate-limit/create-rate-limit.service.spec.ts
// ⭐ №470: охлаждение кнопок создания — 10 в минуту, всплеск 3 за 10 секунд.
import { CreateRateLimitService } from './create-rate-limit.service';

describe('CreateRateLimitService (№470)', () => {
  it('пропускает 3 создания за 10 секунд, четвёртое — с Retry-After', () => {
    const throttle = new CreateRateLimitService();

    expect(throttle.check(7, 0).allowed).toBe(true);
    expect(throttle.check(7, 0).allowed).toBe(true);
    expect(throttle.check(7, 0).allowed).toBe(true);

    const denied = throttle.check(7, 0);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBe(10);

    // Через 10 секунд всплеск исчерпан, место снова есть.
    expect(throttle.check(7, 10_000).allowed).toBe(true);
  });

  it('лимит 10 в минуту: одиннадцатое создание — отказ до истечения окна', () => {
    const throttle = new CreateRateLimitService();
    for (const at of [0, 10_000, 20_000]) {
      expect(throttle.check(7, at).allowed).toBe(true);
      expect(throttle.check(7, at).allowed).toBe(true);
      expect(throttle.check(7, at).allowed).toBe(true);
    }
    expect(throttle.check(7, 30_000).allowed).toBe(true);

    const denied = throttle.check(7, 30_000);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBe(30);
  });

  it('лимит считается отдельно по пользователям', () => {
    const throttle = new CreateRateLimitService();
    expect(throttle.check(7, 0).allowed).toBe(true);
    expect(throttle.check(7, 0).allowed).toBe(true);
    expect(throttle.check(7, 0).allowed).toBe(true);
    expect(throttle.check(8, 0).allowed).toBe(true);
  });

  it('отказ не занимает место и не продлевает окно', () => {
    const throttle = new CreateRateLimitService();
    for (let i = 0; i < 3; i += 1) {
      expect(throttle.check(7, 0).allowed).toBe(true);
    }
    expect(throttle.check(7, 1_000).allowed).toBe(false);
    expect(throttle.check(7, 9_999).allowed).toBe(false);
    expect(throttle.check(7, 10_000).allowed).toBe(true);
  });
});
