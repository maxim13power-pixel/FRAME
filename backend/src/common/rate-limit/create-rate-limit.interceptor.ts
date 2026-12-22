// backend/src/common/rate-limit/create-rate-limit.interceptor.ts
// ⭐ №470: глобальный interceptor: смотрит на @RateLimitCreates() у метода.
// JWT-guard уже отработал (interceptor идёт после guards), поэтому userId есть.
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { CREATE_RATE_LIMIT_KEY } from './create-rate-limit.decorator';
import { CreateRateLimitService } from './create-rate-limit.service';

@Injectable()
export class CreateRateLimitInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly throttle: CreateRateLimitService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const limited = this.reflector.getAllAndOverride<boolean>(
      CREATE_RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!limited) return next.handle();

    const http = context.switchToHttp();
    const request = http.getRequest<{
      method?: string;
      user?: { userId?: number };
    }>();
    // Декор может стоять на классе — GET/PATCH не считаем, только создание.
    if (request.method !== 'POST') return next.handle();
    const userId = request.user?.userId;
    if (!userId) return next.handle();

    const decision = this.throttle.check(userId);
    if (!decision.allowed) {
      const response = http.getResponse<{
        setHeader: (name: string, value: string) => void;
      }>();
      response.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          code: 'CREATE_RATE_LIMITED',
          message: `Слишком часто. Попробуйте через ${decision.retryAfterSeconds} сек.`,
          retryAfterSeconds: decision.retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return next.handle();
  }
}
