// backend/src/captcha/captcha.service.ts
// ⭐ Серверная проверка Yandex SmartCaptcha
// Документация: https://yandex.cloud/ru/docs/smartcaptcha/concepts/validation

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom, timeout, catchError, Observable } from 'rxjs';
import { of } from 'rxjs';
import { AxiosResponse } from 'axios';

// ⭐ ПОЛНЫЙ интерфейс ответа Яндекса (по официальной документации)
// См. https://yandex.cloud/ru/docs/smartcaptcha/concepts/validation#response
interface SmartCaptchaResponse {
  status: 'ok' | 'failed';
  message?: string; // человекочитаемое сообщение об ошибке
  code?: number; // внутренний код ошибки Яндекса
  hostname?: string; // домен, на котором проверялась капча
}

// ⭐ Вспомогательный тип для RxJS: либо ответ Яндекса, либо null (fail-open)
type CaptchaValidationResult = AxiosResponse<SmartCaptchaResponse> | null;

@Injectable()
export class CaptchaService {
  // ⭐ Используем NestJS Logger, а не console.log
  private readonly logger = new Logger(CaptchaService.name);

  // 🔒 URL хардкодим НАМЕРЕННО — это публичный endpoint Яндекса,
  // не секрет. Делать его конфигурируемым = лишняя сложность без выгоды.
  // ⭐ №418: актуальный хост из документации (старый yandexcloud.net ещё отвечает,
  // но новый — канонический).
  private readonly VALIDATE_URL =
    'https://smartcaptcha.cloud.yandex.ru/validate';

  // ⭐ Timeout в миллисекундах (холодный TLS до Яндекса с Amvera бывает медленным)
  private readonly TIMEOUT_MS = 8000;

  /** ⭐ №420: детали сетевого сбоя (HTTP-статус/тело ответа/код ошибки) — для 400 и логов. */
  private lastTransportError: string | null = null;

  /**
   * ⭐ №418: что делать, если Яндекс недоступен/ответил ошибкой сети.
   * Раньше всегда «пропускаем» (fail-open) — в проде это означает, что при сетевом
   * сбое капча отключается целиком (регистрация без токена проходила).
   * Теперь: dev — пропускаем (удобно локально), prod — отказываем (fail-closed).
   * Переопределяется явно: CAPTCHA_FAIL_OPEN=1|0.
   */
  private get failOpen(): boolean {
    const raw = process.env.CAPTCHA_FAIL_OPEN?.trim();
    if (raw === '1') return true;
    if (raw === '0') return false;
    return process.env.NODE_ENV !== 'production';
  }

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  /**
   * ⭐ Публичный метод: валидация токена капчи.
   *
   * @param token — токен от Yandex SmartCaptcha widget
   * @param ip    — IP пользователя (ОБЯЗАТЕЛЕН по документации Яндекса)
   *
   * 🔒 ПОЧЕМУ IP НЕ ХЭШИРУЕМ:
   * Яндекс использует IP для anti-fraud анализа (проверка что запрос
   * пришёл с того же IP, с которого грузилась капча). Хэш не подойдёт —
   * Яндекс не сможет верифицировать. Это требование их API, не наше.
   * Мы логируем IP только в DEBUG-уровне (не в прод-логах).
   */
  async validate(token: string | undefined, ip: string): Promise<boolean> {
    // 1. Валидация входных данных ДО запроса
    if (!token || typeof token !== 'string' || token.trim().length === 0) {
      this.logger.warn('Попытка валидации пустого токена капчи');
      return false;
    }

    // 2. Читаем серверный ключ из env
    const secretKey = this.config.get<string>('SMARTCAPTCHA_SERVER_KEY');

    if (!secretKey) {
      this.logger.error(
        'SMARTCAPTCHA_SERVER_KEY не настроен в env. Капча отключена!',
      );
      // ⭐ №206: без серверного ключа регистрация была невозможна в dev —
      // пропускаем капчу вне продакшена, а в проде честно отказываем.
      if (process.env.NODE_ENV !== 'production') {
        this.logger.warn('Капча пропущена: dev-режим без SMARTCAPTCHA_SERVER_KEY');
        return true;
      }
      return false;
    }

    // 3. Формируем запрос
    const params = new URLSearchParams({
      secret: secretKey,
      token: token.trim(),
      ip: ip,
    });
    const requestUrl = `${this.VALIDATE_URL}?${params.toString()}`;

    try {
      // 4. HTTP-запрос с таймаутом и fail-open обработкой
      // 🔒 ЯВНАЯ типизация: Observable<CaptchaValidationResult> —
      // TypeScript теперь знает что catchError возвращает null, а не undefined
      const response: CaptchaValidationResult = await firstValueFrom(
        this.http
          .get<SmartCaptchaResponse>(requestUrl, {
            headers: { 'User-Agent': 'FRAME-App/1.0' },
          })
          .pipe(
            timeout(this.TIMEOUT_MS),
            // ⭐ catchError теперь возвращает Observable<CaptchaValidationResult>
            // of(null) имеет правильный тип, TypeScript доволен
            catchError((err: Error): Observable<CaptchaValidationResult> => {
              // ⭐ №420: сохраняем ПРИЧИНУ. Без этого «капча не проходит» не отличить
              // от «Amvera не видит Яндекс», «HTTP 400 из-за пустого IP» и «неверный ключ».
              const e = err as unknown as {
                code?: string;
                response?: { status?: number; data?: unknown };
              };
              const status = e.response?.status;
              const body = e.response?.data;
              const bodyText =
                typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
              this.lastTransportError = (
                status
                  ? `HTTP ${status} ${bodyText}`
                  : `${e.code ?? ''} ${err.message}`.trim()
              )
                .replace(/\s+/g, ' ')
                .slice(0, 300);
              this.logger.error(
                `Ошибка запроса к Yandex SmartCaptcha: ${this.lastTransportError}`,
                err.stack,
              );
              return of(null);
            }),
          ),
      );

      // 5. Разбираем результат
      // 🔒 Проверка на null с type narrowing: после if response !== null,
      // TypeScript знает что response — AxiosResponse<SmartCaptchaResponse>
      if (response === null) {
        // ⭐ №418: Яндекс недоступен. В проде НЕ пропускаем (fail-closed),
        // иначе капча превращается в фикцию при любом сетевом сбое.
        this.lastFailure = this.lastTransportError
          ? `transport: ${this.lastTransportError}`
          : 'yandex unavailable';
        if (this.failOpen) {
          this.logger.warn(
            'Fail-open: Яндекс SmartCaptcha недоступен, пропускаем пользователя',
          );
          return true;
        }
        this.logger.error(
          'Fail-closed: Яндекс SmartCaptcha недоступен, запрос отклонён',
        );
        return false;
      }

      if (!response.data) {
        this.logger.warn('Пустой ответ от Yandex SmartCaptcha');
        return false;
      }

      const data: SmartCaptchaResponse = response.data;

      if (data.status === 'ok') {
        // ⭐ DEBUG level — IP не попадёт в продакшен-логи
        this.lastFailure = null;
        this.logger.debug('Капча успешно пройдена');
        return true;
      }

      // status === 'failed' — капча не пройдена
      this.lastFailure = String(data.message ?? data.code ?? 'failed');
      this.logger.warn('Капча не пройдена', {
        yandexStatus: data.status,
        yandexMessage: data.message,
        yandexCode: data.code,
      });
      return false;
    } catch (error) {
      // 🔒 Финальная страховка: непредвиденная ошибка → по политике failOpen
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Непредвиденная ошибка в CaptchaService: ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );
      return this.failOpen;
    }
  }

  /** ⭐ №420: причина последнего отказа (message/code от Яндекса). Секретов не содержит. */
  lastFailure: string | null = null;

  /**
   * ⭐ №420: подсказка для 400. «Проверка не проходит» чаще всего означает не
   * «человек не человек», а рассинхрон настроек: домен не в списке хостов капчи
   * или серверный ключ из другого приложения SmartCaptcha.
   */
  failureHint(): string {
    const raw = (this.lastFailure ?? '').trim();
    if (!raw) return '';
    const low = raw.toLowerCase();
    if (low.startsWith('transport:')) {
      return `не удалось спросить Яндекс — ${raw.slice('transport:'.length).trim()}`;
    }
    if (low.includes('hostname') || low.includes('host')) {
      return 'домен не разрешён в настройках SmartCaptcha';
    }
    if (low.includes('secret')) {
      return 'проверьте серверный ключ SmartCaptcha';
    }
    if (low.includes('token')) {
      return 'токен капчи не принят, обновите страницу';
    }
    return `ответ Яндекса: ${raw}`;
  }
}
