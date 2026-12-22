// backend/src/auth/auth.service.ts
import {
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { CaptchaService } from '../captcha';
import { EmailService, isTestRecipient } from './email.service'; // ⭐ P0-4 (⭐ №399: isTestRecipient)
import { ForgotPasswordDto } from './dto/forgot-password.dto'; // ⭐ P0-4
import { ResetPasswordDto } from './dto/reset-password.dto'; // ⭐ P0-4
import { ChangePasswordDto } from './dto/change-password.dto'; // ⭐ №215
import { passwordIssue } from './password-policy'; // ⭐ №215
import { LoginThrottleService } from './login-throttle.service'; // ⭐ №217
import { RequestCodeDto } from './dto/request-code.dto'; // ⭐ №122b
import { VerifyEmailDto } from './dto/verify.dto'; // ⭐ №122b
import * as crypto from 'crypto'; // ⭐ P0-4
import { AccessRole } from '@prisma/client'; // ⭐ №127 онбординг
import { DEMO_PROJECT_TEMPLATES, demoNameKey } from './demo-object-template'; // ⭐ №288
import { ensureWorkingCatalog } from '../price-list/working-catalog'; // ⭐ №274

// ⭐ №210: код подтверждения израсходован (двойной клик/повторная отправка формы).
// Текст вынесен наружу — его проверяет спека регистрации.
export const EMAIL_CODE_ALREADY_USED =
  'Код уже использован — аккаунт создан. Войдите в систему или запросите новый код.';

/** ⭐ №220: имя личной копии демо-справочника, которая создаётся при регистрации. */
// ⭐ №274/№279: при регистрации создаём ОДНУ личную базу — копию образца.
// Пользователь видит только её; системный образец в списке не показывается.
export const DEMO_CATALOG_COPY_NAME = 'Мой справочник';

@Injectable()
export class AuthService {
  constructor(
    private jwtService: JwtService,
    private prismaService: PrismaService,
    private captchaService: CaptchaService,
    private emailService: EmailService, // ⭐ P0-4
    private loginThrottle: LoginThrottleService, // ⭐ №217
  ) {}

  /**
   * ⭐ №217: вход с защитой от перебора.
   * Порядок: блокировка → капча (после 3 неудач) → проверка пароля → сброс счётчиков.
   * Сообщение об ошибке пароля остаётся общим («неверный телефон/email или пароль»),
   * чтобы нельзя было выяснить, существует ли аккаунт.
   */
  async loginWithGuard(input: {
    identifier: string;
    password: string;
    rememberMe?: boolean;
    captchaToken?: string;
    ip?: string;
  }) {
    const keys = this.loginThrottle.keys(input.ip, input.identifier);
    const state = this.loginThrottle.check(keys);

    if (state.locked) {
      throw new HttpException(
        {
          statusCode: 429,
          error: 'Too Many Requests',
          message: `Слишком много неудачных попыток входа. Попробуйте через ${Math.ceil(
            state.retryAfterSeconds / 60,
          )} мин.`,
          code: 'LOGIN_LOCKED',
          retryAfterSeconds: state.retryAfterSeconds,
        },
        429,
      );
    }

    if (state.captchaRequired) {
      // ⭐ Неудачная/отсутствующая капча — тоже неудачная попытка, иначе счётчик
      // «замирал» на 3 и блокировка после 5 не наступала бы никогда.
      const captchaOk = input.captchaToken
        ? await this.captchaService.validate(input.captchaToken, input.ip ?? '')
        : false;
      if (!captchaOk) {
        const after = this.loginThrottle.registerFailure(keys);
        // ⭐ №420: если Яндекс объяснил отказ (домен/ключ/токен) — показываем причину,
        // иначе владелец снова будет гадать, почему галочка «не проходит».
        const hint = input.captchaToken
          ? this.captchaService.failureHint()
          : '';
        throw new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message: input.captchaToken
            ? `Капча не пройдена. Попробуйте ещё раз${hint ? ` (${hint})` : ''}`
            : 'Подтвердите, что вы не робот, и повторите вход',
          code: 'CAPTCHA_REQUIRED',
          attemptsLeft: after.attemptsLeft,
          locked: after.locked,
        });
      }
    }

    const user = await this.validateUser(input.identifier, input.password);
    if (!user) {
      const after = this.loginThrottle.registerFailure(keys);
      throw new UnauthorizedException({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Неверный телефон/email или пароль',
        code: 'BAD_CREDENTIALS',
        attemptsLeft: after.attemptsLeft,
        captchaRequired: after.captchaRequired,
        locked: after.locked,
      });
    }

    this.loginThrottle.reset(keys);
    return this.login(user, input.rememberMe ?? false);
  }

  async validateUser(login: string, pass: string): Promise<any> {
    // ⭐ Фича: принимаем и email и телефон (удобно для пользователей)
    const isEmail = login.includes('@');
    const user = await this.prismaService.user.findFirst({
      where: isEmail ? { email: login } : { phone: login },
    });
    if (user && (await bcrypt.compare(pass, user.password))) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }

  async login(user: any, rememberMe: boolean = false) {
    // ⭐ Новая модель: в JWT только userId, email, phone, role (глобальная роль User).
    //    Доступ к объектам определяется через ObjectAccess (в object-access.guard.ts).
    const payload = {
      sub: user.id,
      email: user.email,
      phone: user.phone,
      role: user.role,
      // ⭐ №160: версия сессий — сравнивается в jwt.strategy.ts.
      // Старые токены (без tv) считаются версией 0 и живут до истечения.
      tv: user.tokenVersion ?? 0,
    };
    // ⭐ №160: 15 дней по умолчанию, 180 — с «Запомнить меня».
    // (365 — после внедрения refresh-токенов.)
    const expiresIn = rememberMe ? '180d' : '15d';
    const access_token = this.jwtService.sign(payload, { expiresIn });

    return {
      access_token,
      user: {
        id: user.id,
        name: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    };
  }

  /**
   * ⭐ №419: аккаунт, созданный через внешнюю авторизацию (Яндекс, позже VK).
   * Пароля у человека нет — храним случайный хеш; задать пароль можно через
   * «Забыли пароль?». Новому аккаунту, как и при обычной регистрации, создаём
   * демо-объект (ошибка онбординга не блокирует вход).
   */
  async loginOrCreateExternal(
    profile: { email: string; fullName?: string | null },
    rememberMe = false,
  ) {
    const email = profile.email.trim().toLowerCase();
    let user = await this.prismaService.user.findUnique({ where: { email } });
    let created = false;

    if (!user) {
      const hashedPassword = await bcrypt.hash(
        crypto.randomBytes(24).toString('hex'),
        10,
      );
      try {
        user = await this.prismaService.user.create({
          data: {
            email,
            password: hashedPassword,
            fullName:
              profile.fullName?.trim() ||
              email.split('@')[0] ||
              'Пользователь',
            role: 'FOREMAN',
          },
        });
        created = true;
      } catch (e: any) {
        if (e.code === 'P2002') {
          user = await this.prismaService.user.findUnique({ where: { email } });
        } else {
          throw e;
        }
      }
    }

    if (!user) {
      throw new ConflictException('Не удалось создать пользователя');
    }
    if (created) {
      await this.createDemoObject(user.id).catch((err) => {
        console.warn('Онбординг: не удалось создать демо-объект', err);
      });
    }
    return this.login(user, rememberMe);
  }

  /** ⭐ №419: профиль текущего пользователя (нужен фронту после OAuth-редиректа). */
  async getSessionUser(userId: number) {
    const user = await this.prismaService.user.findUnique({
      where: { id: userId },
    });
    if (!user) throw new UnauthorizedException('Пользователь не найден');
    return {
      id: user.id,
      name: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };
  }

  // ⭐ №160: «Выйти на всех устройствах» — инкремент tokenVersion делает
  // невалидными все ранее выданные JWT (включая текущий).
  async logoutAll(userId: number) {
    const user = await this.prismaService.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });
    return {
      message: 'Все сессии завершены',
      tokenVersion: user.tokenVersion,
    };
  }

  // ⭐ Регистрация: email ИЛИ телефон + пароль + имя.
  // Возвращаем JWT сразу — пользователь попадает в приложение без повторного логина.
  async register(dto: RegisterDto, ip: string) {
    // 1. Валидация: верификация по email
    if (!dto.email) {
      throw new BadRequestException('Укажите email для регистрации');
    }

    // ⭐ Шаг 77: проверка капчи (в dev опциональна для удобства)
    const isProd = process.env.NODE_ENV === 'production';
    if (isProd && !dto.captchaToken) {
      throw new BadRequestException('Капча обязательна');
    }
    if (dto.captchaToken) {
      const isValid = await this.captchaService.validate(dto.captchaToken, ip);
      if (!isValid) {
        // ⭐ №420: причина отказа от Яндекса — в тексте, чтобы не искать логи
        const hint = this.captchaService.failureHint();
        throw new BadRequestException(
          `Капча не пройдена. Попробуйте ещё раз.${hint ? ` (${hint})` : ''}`,
        );
      }
    }

    // 2. ⭐ №122b: НЕ создаём пользователя — проверяем занятость и отправляем код
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prismaService.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Этот email уже зарегистрирован');
    }

    const recent = await this.countRecentCodes(email);
    if (recent >= 3) {
      throw new HttpException('Слишком много запросов. Попробуйте через час.', 429);
    }

    const sent = await this.sendCode(email);
    return { message: 'Код отправлен на email', ...this.devCodePayload(sent) };
  }
  // ⭐ P0-4: Запрос восстановления пароля
  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.prismaService.user.findUnique({
      where: { email: dto.email },
    });

    // ⭐ Безопасность: ВСЕГДА возвращаем одинаковый ответ,
    // чтобы злоумышленник не мог узнать, зарегистрирован ли email в системе.
    const successMessage =
      'Если аккаунт с этим email существует, мы отправили ссылку для восстановления.';

    if (!user || !user.email) {
      return { message: successMessage };
    }

    // 1. Генерируем безопасный токен (64 hex символа = 256 бит энтропии)
    const plainToken = crypto.randomBytes(32).toString('hex');

    // 2. Аннулируем все предыдущие активные токены для этого юзера
    await this.prismaService.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    // 3. Создаём новый токен (действителен 1 час)
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 1);

    await this.prismaService.passwordResetToken.create({
      data: {
        token: plainToken,
        userId: user.id,
        expiresAt,
      },
    });

    // 4. Формируем ссылку и отправляем письмо
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5000';
    const resetLink = `${frontendUrl}/reset-password?token=${plainToken}`;

    await this.emailService.sendPasswordResetEmail(user.email, resetLink);

    return { message: successMessage };
  }

  // ⭐ P0-4: Сброс пароля по токену из письма
  async resetPassword(dto: ResetPasswordDto) {
    // Ищем активный и неистёкший токен
    const resetToken = await this.prismaService.passwordResetToken.findUnique({
      where: { token: dto.token },
    });

    const errorMessage = 'Неверная или истёкшая ссылка для восстановления.';

    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
      throw new BadRequestException(errorMessage);
    }

    // Хэшируем новый пароль
    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    // Транзакция: обновляем пароль и помечаем токен как использованный
    await this.prismaService.$transaction([
      this.prismaService.user.update({
        where: { id: resetToken.userId },
        // ⭐ №160: сброс пароля заодно завершает все активные сессии
        data: { password: hashedPassword, tokenVersion: { increment: 1 } },
      }),
      this.prismaService.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { usedAt: new Date() },
      }),
    ]);

    return { message: 'Пароль успешно изменён. Теперь вы можете войти.' };
  }

  // ⭐ №215: смена пароля из настроек. Требуем текущий пароль (защита от угона сессии),
  // новый проверяем общей политикой, инкрементим tokenVersion (другие устройства
  // разлогиниваются) и возвращаем СВЕЖИЙ токен — текущее устройство остаётся в системе.
  async changePassword(userId: number, dto: ChangePasswordDto) {
    const user = await this.prismaService.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('Пользователь не найден');
    }
    const currentOk = await bcrypt.compare(dto.currentPassword ?? '', user.password);
    if (!currentOk) {
      throw new BadRequestException('Текущий пароль указан неверно');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('Новый пароль совпадает с текущим — придумайте другой');
    }
    const issue = passwordIssue(dto.newPassword);
    if (issue) {
      throw new BadRequestException(issue);
    }
    const hashed = await bcrypt.hash(dto.newPassword, 10);
    const updated = await this.prismaService.user.update({
      where: { id: userId },
      data: { password: hashed, tokenVersion: { increment: 1 } },
    });
    // ⚠️ login() асинхронный — сначала await, иначе спред промиса потеряет токен
    const auth = await this.login(updated, false);
    return {
      ...auth,
      message: 'Пароль изменён. Остальные устройства вышли из аккаунта.',
    };
  }

  // ═══════ №122b: ВЕРИФИКАЦИЯ EMAIL ═══════

  private generateCode(): string {
    return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
  }

  private async countRecentCodes(email: string): Promise<number> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    return this.prismaService.verificationToken.count({
      where: { email, createdAt: { gte: oneHourAgo } },
    });
  }

  private async sendCode(
    email: string,
  ): Promise<{ code: string; emailSent: boolean }> {
    const code = this.generateCode();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const token = await this.prismaService.verificationToken.create({
      data: { email, code, expiresAt },
    });
    const isProd = process.env.NODE_ENV === 'production';
    const configured = this.emailService.isConfigured();
    const testRecipient = isTestRecipient(email);

    // Без SMTP или на тестовый адрес письмо не уходит: локально показываем devCode.
    // В production молчаливое «код отправлен» — тупик: пользователь ждёт письмо, которого нет.
    if (!configured || testRecipient) {
      if (isProd) {
        await this.removeVerificationToken(token.id);
        if (!configured) {
          throw new ServiceUnavailableException(
            'Почта временно недоступна. Попробуйте ещё раз позже или войдите через Яндекс ID.',
          );
        }
        throw new BadRequestException('Укажите настоящий email');
      }
      await this.emailService.sendVerificationCode(email, code);
      return { code, emailSent: false };
    }

    const delivered = await this.emailService.sendVerificationCode(email, code);
    if (!delivered) {
      // Неудачная попытка не должна съедать лимит «3 кода в час».
      await this.removeVerificationToken(token.id);
      if (isProd) {
        throw new ServiceUnavailableException(
          'Не удалось отправить письмо с кодом. Попробуйте ещё раз через минуту или войдите через Яндекс ID.',
        );
      }
      return { code, emailSent: false };
    }
    return { code, emailSent: true };
  }

  /** Убрать только что созданный код, если письмо не ушло (не тратим лимит запросов). */
  private async removeVerificationToken(id: number): Promise<void> {
    try {
      await this.prismaService.verificationToken.delete({ where: { id } });
    } catch {
      // лучшая попытка: ошибка очистки не должна подменять понятную ошибку отправки
    }
  }

  /** ⭐ №206: в dev без SMTP отдаём код в ответе, иначе зарегистрироваться нельзя */
  private devCodePayload(sent: { code: string; emailSent: boolean }) {
    const isProd = process.env.NODE_ENV === 'production';
    return !isProd && !sent.emailSent ? { devCode: sent.code } : {};
  }

  async requestCode(dto: RequestCodeDto) {
    const email = dto.email.trim().toLowerCase();
    const recent = await this.countRecentCodes(email);
    if (recent >= 3) {
      throw new HttpException('Слишком много запросов. Попробуйте через час.', 429);
    }
    const sent = await this.sendCode(email);
    return { message: 'Код отправлен на email', ...this.devCodePayload(sent) };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const email = dto.email.trim().toLowerCase();
    // Rate limit: максимум 5 попыток в час на email
    const recent = await this.countRecentCodes(email);
    if (recent >= 5) {
      throw new HttpException('Слишком много попыток. Попробуйте через час.', 429);
    }

    const token = await this.prismaService.verificationToken.findFirst({
      where: {
        email,
        code: dto.code,
        used: false,
        expiresAt: { gte: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!token) {
      // ⭐ №210: код уже израсходован (двойной клик / повторная отправка формы).
      // Раньше человек видел «Неверный или просроченный код» и считал, что
      // регистрация не сработала, хотя аккаунт уже создан.
      const usedToken = await this.prismaService.verificationToken.findFirst({
        where: { email, code: dto.code, used: true, expiresAt: { gte: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (usedToken) {
        throw new BadRequestException(EMAIL_CODE_ALREADY_USED);
      }
      throw new BadRequestException('Неверный или просроченный код');
    }

    await this.prismaService.verificationToken.update({
      where: { id: token.id },
      data: { used: true },
    });

    // ⭐ Создаём пользователя, если ещё нет
    let user = await this.prismaService.user.findUnique({ where: { email } });
    let isNew = false;
    if (!user) {
      const hashedPassword = await bcrypt.hash(
        dto.password || crypto.randomBytes(8).toString('hex'),
        10,
      );
      try {
        user = await this.prismaService.user.create({
          data: {
            email,
            password: hashedPassword,
            fullName: dto.fullName?.trim() || email.split('@')[0] || 'Пользователь',
            role: 'FOREMAN',
          },
        });
        isNew = true;
      } catch (e: any) {
        if (e.code === 'P2002') {
          user = await this.prismaService.user.findUnique({ where: { email } });
        } else {
          throw e;
        }
      }
    }

    if (!user) {
      throw new ConflictException('Не удалось создать пользователя');
    }

    // ⭐ №127: онбординг — новому пользователю создаём демо-объект со сметой.
    // Ошибка создания демо не должна блокировать регистрацию.
    if (isNew) {
      await this.createDemoObject(user.id).catch((err) => {
        console.warn('Онбординг: не удалось создать демо-объект', err);
      });
    }

    return this.login(user, false);
  }

  // ⭐ №127/№211: создаёт демо-объект «Квартира-образец» с 3 проектами (видами работ),
  // позициями, расценками ИЗ демо-справочника и частичным прогрессом — чтобы новый
  // прораб сразу видел, как FRAME выглядит на живом объекте, а не как пустой шаблон.
  private async createDemoObject(userId: number): Promise<void> {
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    // ⭐ №211: помощники для «живого» демо-объекта (даты фиксаций, деньги)
    const dayAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const r2 = (n: number) => Math.round(n * 100) / 100;

    // ⭐ №288: смета демо-объекта — константа модуля (её сверяет тест с образцом цен)
    const demoTemplate = DEMO_PROJECT_TEMPLATES;

    // ⭐ №211/№220: «пример» берём из системного справочника (ownerId = null), но юзеру
    // создаём ЛИЧНУЮ копию — её можно править под свои цены, не задевая остальных.
    const demoCatalog = await this.prismaService.priceCatalog.findFirst({
      where: { ownerId: null },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        items: {
          select: {
            id: true,
            name: true,
            article: true,
            unit: true,
            price: true,
            packSize: true, // ⭐ №318: объём упаковки (краски, мешки)
            kind: true,
            categoryId: true,
          },
        },
      },
    });
    // ⭐ №288: ключ сравнения терпимее — «3×1.5» и «3х1.5», «25мм» и «25 мм» это одна позиция.
    // Раньше из-за этого демо-позиции оставались без цены (в смете прочерки).
    const normName = demoNameKey;

    await this.prismaService.$transaction(async (tx) => {
      // ⭐ №274 (§117): ОДНА рабочая база на пользователя. Демо-справочник — образец,
      // копию делаем один раз; проекты ссылаются на неё, своих каталогов не создают.
      const sourceItems = demoCatalog?.items ?? [];
      let workingCatalogId: number;
      if (demoCatalog) {
        const copy = await tx.priceCatalog.create({
          data: {
            name: DEMO_CATALOG_COPY_NAME,
            ownerId: userId,
            kind: 'USER',
            isDefault: true,
            templateId: demoCatalog.id,
            templateVersion: 1,
          },
          select: { id: true },
        });
        workingCatalogId = copy.id;
        if (sourceItems.length > 0) {
          await tx.priceItem.createMany({
            data: sourceItems.map((i) => ({
              ownerId: userId,
              catalogId: copy.id,
              name: i.name,
              article: i.article,
              unit: i.unit,
              price: i.price,
              packSize: i.packSize, // ⭐ №318: упаковка переезжает в рабочую базу
              categoryId: i.categoryId,
              kind: i.kind,
            })),
          });
        }
      } else {
        workingCatalogId = (await ensureWorkingCatalog(tx, userId)).id;
      }

      // индексы названий строим один раз на всю рабочую базу
      const workingItems = await tx.priceItem.findMany({
        where: { catalogId: workingCatalogId },
        select: { id: true, name: true, price: true, packSize: true, kind: true },
      });
      const workByName = new Map<string, { id: number; price: number }>();
      const matByName = new Map<
        string,
        { id: number; price: number; packSize: number | null }
      >();
      for (const item of workingItems) {
        const entry = {
          id: item.id,
          price: Number(item.price),
          packSize: item.packSize,
        };
        if (item.kind === 'WORK') workByName.set(normName(item.name), entry);
        else matByName.set(normName(item.name), entry);
      }
      // расценки для демо-позиций — уже из ЛИЧНОЙ копии
      const object = await tx.object.create({
        data: {
          name: 'Квартира-образец, 68 м²',
          address: 'г. Москва, ул. Демонстрационная, д. 1, кв. 42',
          startDate: dayAgo(14),
          endDate: end,
          plannedEndDate: end,
          isDemo: true,
          note: 'Демо-объект для знакомства с FRAME. Можно удалить.',
          accesses: {
            create: { userId, role: AccessRole.CUSTOMER },
          },
        },
      });

      for (const p of demoTemplate) {
        // ⭐ №274: все демо-проекты работают с одной рабочей базой
        const project = await tx.project.create({
          data: {
            name: p.name,
            startDate: dayAgo(14),
            endDate: end,
            objectId: object.id,
            catalogId: workingCatalogId,
          },
        });
        for (const m of p.materials) {
          const work = workByName.get(normName(m.name));
          const mat = m.matItem ? matByName.get(normName(m.matItem)) : undefined;
          const used = Math.min(m.used, m.spec);
          // ⭐ №288: цена из справочника, иначе резервная из шаблона — прочерков в демо быть не должно
          const workPrice = work?.price ?? m.workPrice;
          // ⭐ №336: материалы в справочнике уже в единицах работы — цена за м²/м/шт,
          // пересчёт по упаковке и норме не нужен
          const matPrice = Number(mat?.price ?? m.matPrice ?? 0);
          const shifts = p.shifts;
          const material = await tx.material.create({
            data: {
              name: m.name,
              unit: m.unit,
              specQuantity: m.spec,
              totalUsed: used,
              // ⭐ №211: прогресс = факт / план, а не нули у всех проектов
              progressPercent: m.spec > 0 ? Math.round((used / m.spec) * 1000) / 10 : 0,
              priceItemId: work?.id ?? null,
              unitPrice: workPrice,
              totalCost: r2(used * workPrice),
              materialItemId: mat?.id ?? null,
              materialUnitPrice: matPrice,
              materialTotalCost: r2(used * matPrice),
              lastEntry: used > 0 ? used : null,
              lastEntryDate: used > 0 ? dayAgo(shifts[shifts.length - 1] ?? 0) : null,
              projectId: project.id,
            },
          });
          // ⭐ №211: фиксации — иначе «Посменная сводка» и графики пустые.
          // Объём бьём на две смены, чтобы демо-объект выглядел как рабочая документация.
          if (used > 0) {
            const firstShift = Math.round(used * 0.6 * 1000) / 1000;
            const parts = [
              { amount: firstShift, days: shifts[0] ?? 0 },
              { amount: Math.round((used - firstShift) * 1000) / 1000, days: shifts[1] ?? 0 },
            ].filter((part) => part.amount > 0);
            for (const part of parts) {
              await tx.materialFix.create({
                data: {
                  materialId: material.id,
                  amount: part.amount,
                  fixedAt: dayAgo(part.days),
                  userId,
                },
              });
            }
          }
        }
      }
    });
  }
}
