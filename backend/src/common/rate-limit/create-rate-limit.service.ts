// backend/src/common/rate-limit/create-rate-limit.service.ts
// ⭐ №470: защита от «сто раз в секунду» на кнопках создания.
// Лимит на пользователя: 10 действий в минуту, не больше 3 за 10 секунд.
// Состояние в памяти процесса — как у входа (№217): на Amvera один контейнер.
import { Injectable } from '@nestjs/common';

export const CREATE_RATE_LIMIT_WINDOW_MS = 60_000;
export const CREATE_RATE_LIMIT_MAX = 10;
export const CREATE_BURST_WINDOW_MS = 10_000;
export const CREATE_BURST_MAX = 3;
/** Защита от роста Map: после 10 000 пользователей с активными окнами чистим старые. */
const MAX_USERS = 10_000;

export interface CreateRateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

@Injectable()
export class CreateRateLimitService {
  private readonly hits = new Map<number, number[]>();

  /** Проверить и, если можно, занять место в окне. `now` — для тестов. */
  check(userId: number, now: number = Date.now()): CreateRateLimitDecision {
    const recent = (this.hits.get(userId) ?? []).filter(
      (at) => now - at < CREATE_RATE_LIMIT_WINDOW_MS,
    );
    const burst = recent.filter((at) => now - at < CREATE_BURST_WINDOW_MS);

    let retryMs = 0;
    if (recent.length >= CREATE_RATE_LIMIT_MAX) {
      retryMs = Math.max(
        retryMs,
        (recent[0] ?? now) + CREATE_RATE_LIMIT_WINDOW_MS - now,
      );
    }
    if (burst.length >= CREATE_BURST_MAX) {
      retryMs = Math.max(
        retryMs,
        (burst[0] ?? now) + CREATE_BURST_WINDOW_MS - now,
      );
    }
    if (retryMs > 0) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
      };
    }

    recent.push(now);
    this.hits.set(userId, recent);
    this.cleanup(now);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private cleanup(now: number): void {
    if (this.hits.size < MAX_USERS) return;
    for (const [userId, timestamps] of this.hits) {
      if (timestamps.every((at) => now - at >= CREATE_RATE_LIMIT_WINDOW_MS)) {
        this.hits.delete(userId);
      }
    }
  }
}
