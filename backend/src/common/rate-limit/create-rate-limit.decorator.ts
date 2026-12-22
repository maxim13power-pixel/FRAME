// backend/src/common/rate-limit/create-rate-limit.decorator.ts
// ⭐ №470: помечаем методы-создания, которые защищает общий лимитер.
import { SetMetadata } from '@nestjs/common';

export const CREATE_RATE_LIMIT_KEY = 'frame:create-rate-limit';

/**
 * Охлаждение для действий создания (объект, проект, бригада и т.п.).
 * Лимит общий на пользователя: 10 действий в минуту, не больше 3 за 10 секунд.
 */
export const RateLimitCreates = () => SetMetadata(CREATE_RATE_LIMIT_KEY, true);
