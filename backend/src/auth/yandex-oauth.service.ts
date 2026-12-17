// backend/src/auth/yandex-oauth.service.ts
// ⭐ №419: вход через Яндекс ID (authorization code flow).
// Схема: /auth/oauth/yandex/start → Яндекс → /auth/oauth/yandex/callback (наш бэкенд).
// Код обменивается на токен ТОЛЬКО на сервере (client_secret не покидает бэкенд),
// после чего ставится обычная HttpOnly-cookie сессии FRAME.
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

export const YANDEX_PROVIDER = 'yandex';
const AUTH_URL = 'https://oauth.yandex.ru/authorize';
const TOKEN_URL = 'https://oauth.yandex.ru/token';
const PROFILE_URL = 'https://login.yandex.ru/info?format=json';
/** state живёт 10 минут — столько человек обычно тратит на вход. */
const STATE_TTL_MS = 10 * 60 * 1000;

export interface YandexProfile {
  providerUserId: string;
  email: string;
  fullName: string;
}

interface YandexUserInfo {
  id?: string | number;
  login?: string;
  default_email?: string;
  emails?: string[];
  real_name?: string;
  display_name?: string;
  first_name?: string;
}

@Injectable()
export class YandexOAuthService {
  private readonly logger = new Logger(YandexOAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** Настроен ли вход (все три переменные заданы). */
  get enabled(): boolean {
    return Boolean(
      process.env.YANDEX_OAUTH_CLIENT_ID?.trim() &&
        process.env.YANDEX_OAUTH_CLIENT_SECRET?.trim() &&
        process.env.YANDEX_OAUTH_REDIRECT_URI?.trim(),
    );
  }

  private config(): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    const clientId = process.env.YANDEX_OAUTH_CLIENT_ID?.trim();
    const clientSecret = process.env.YANDEX_OAUTH_CLIENT_SECRET?.trim();
    const redirectUri = process.env.YANDEX_OAUTH_REDIRECT_URI?.trim();
    const missing: string[] = [];
    if (!clientId) missing.push('YANDEX_OAUTH_CLIENT_ID');
    if (!clientSecret) missing.push('YANDEX_OAUTH_CLIENT_SECRET');
    if (!redirectUri) missing.push('YANDEX_OAUTH_REDIRECT_URI');
    if (missing.length > 0) {
      throw new ServiceUnavailableException(
        `Яндекс-вход не настроен: ${missing.join(', ')}`,
      );
    }
    return {
      clientId: clientId as string,
      clientSecret: clientSecret as string,
      redirectUri: redirectUri as string,
    };
  }

  private stateSecret(): string {
    return (
      process.env.OAUTH_STATE_SECRET?.trim() ||
      process.env.JWT_SECRET?.trim() ||
      'frame-dev'
    );
  }

  private signState(exp: number): string {
    return createHmac('sha256', this.stateSecret())
      .update(`${YANDEX_PROVIDER}|${exp}`)
      .digest('hex')
      .slice(0, 32);
  }

  /** stateless state: `exp.hmac` — защищает от подделки callback-запроса (CSRF). */
  createState(now: number = Date.now()): string {
    const exp = now + STATE_TTL_MS;
    return `${exp}.${this.signState(exp)}`;
  }

  verifyState(state: string | undefined, now: number = Date.now()): void {
    if (!state) throw new BadRequestException('Нет параметра state');
    const [expRaw, sig] = state.split('.');
    const exp = Number(expRaw);
    if (!Number.isFinite(exp) || !sig) {
      throw new BadRequestException('Некорректный state');
    }
    const expected = this.signState(exp);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Некорректный state');
    }
    if (exp < now) {
      throw new BadRequestException('Вход устарел, попробуйте снова');
    }
  }

  /** URL, на который отправляем браузер пользователя. */
  authorizeUrl(state: string): string {
    const { clientId, redirectUri } = this.config();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
    });
    return `${AUTH_URL}?${params.toString()}`;
  }

  private async postForm(
    url: string,
    form: Record<string, string>,
  ): Promise<unknown> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      this.logger.error(
        `Яндекс OAuth: ${url} → ${res.status} ${text.slice(0, 200)}`,
      );
      throw new UnauthorizedException('Яндекс не подтвердил вход');
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new UnauthorizedException('Яндекс вернул неожиданный ответ');
    }
  }

  /** Обмен кода авторизации на access_token. */
  async exchangeCode(code: string): Promise<string> {
    const { clientId, clientSecret } = this.config();
    const data = (await this.postForm(TOKEN_URL, {
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
    })) as { access_token?: string; error?: string };
    if (!data.access_token) {
      this.logger.error(
        `Яндекс OAuth: нет access_token (${data.error ?? 'unknown'})`,
      );
      throw new UnauthorizedException('Яндекс не выдал токен');
    }
    return data.access_token;
  }

  /** Профиль пользователя: id, подтверждённый email и имя. */
  async fetchProfile(accessToken: string): Promise<YandexProfile> {
    const res = await fetch(PROFILE_URL, {
      headers: { Authorization: `OAuth ${accessToken}` },
    });
    if (!res.ok) {
      throw new UnauthorizedException('Не удалось получить профиль Яндекса');
    }
    const info = (await res.json()) as YandexUserInfo;
    const id = info.id != null ? String(info.id) : '';
    const email = (info.default_email || info.emails?.[0] || '')
      .trim()
      .toLowerCase();
    if (!id || !email) {
      // Без email связать аккаунт нельзя, а придумывать его — плохо.
      throw new BadRequestException(
        'Яндекс не передал email. Разрешите доступ к почте и попробуйте снова',
      );
    }
    const fullName =
      info.real_name?.trim() ||
      info.display_name?.trim() ||
      info.first_name?.trim() ||
      info.login?.trim() ||
      email.split('@')[0];
    return { providerUserId: id, email, fullName };
  }

  /**
   * Вход по профилю: сначала связка provider+id, затем совпадение по email
   * (связываем), иначе создаём аккаунт. Возвращает сессию FRAME.
   */
  async loginWithProfile(
    profile: YandexProfile,
    rememberMe = false,
  ): Promise<{
    access_token: string;
    user: { id: number; [key: string]: unknown };
  }> {
    const link = await this.prisma.oAuthAccount.findUnique({
      where: {
        provider_providerUserId: {
          provider: YANDEX_PROVIDER,
          providerUserId: profile.providerUserId,
        },
      },
      select: { userId: true },
    });
    if (link) {
      const user = await this.prisma.user.findUnique({
        where: { id: link.userId },
      });
      // ⭐ №422: аккаунт мог быть удалён — запись обезличена (email = null), а связка
      // осталась. Такой вход считаем новым аккаунтом, а не «Удалённым пользователем».
      if (user && user.email) {
        return this.auth.login(user, rememberMe);
      }
      await this.prisma.oAuthAccount.deleteMany({
        where: {
          provider: YANDEX_PROVIDER,
          providerUserId: profile.providerUserId,
        },
      });
    }

    // Аккаунт с таким email уже есть (регистрировался паролем) — связываем.
    const existing = await this.prisma.user.findUnique({
      where: { email: profile.email },
    });
    if (existing) {
      await this.linkAccount(existing.id, profile.providerUserId);
      return this.auth.login(existing, rememberMe);
    }

    const session = await this.auth.loginOrCreateExternal(
      { email: profile.email, fullName: profile.fullName },
      rememberMe,
    );
    await this.linkAccount(session.user.id, profile.providerUserId);
    return session;
  }

  private async linkAccount(
    userId: number,
    providerUserId: string,
  ): Promise<void> {
    try {
      await this.prisma.oAuthAccount.create({
        data: {
          provider: YANDEX_PROVIDER,
          providerUserId,
          userId,
        },
      });
    } catch (error) {
      // Параллельный callback уже создал связку — это не ошибка.
      if ((error as { code?: string }).code !== 'P2002') throw error;
    }
  }
}

