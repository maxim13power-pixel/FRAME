// backend/src/auth/email.service.ts
// ⭐ P0-4: Сервис отправки писем по SMTP
// ⭐ №209: переезд Railway → Amvera — почта теперь Яндекс 360 (Brevo из РФ не работает).
//          Основные имена переменных: SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM.
//          Старые BREVO_* поддерживаются как алиас, чтобы не сломать уже настроенные стенды.
import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

/** ⭐ №399: адреса *@local.test — тестовые. Реальную почту на них не отправляем (иначе регрессия
 *  и smoke будут бомбить SMTP письмами на несуществующие домены и получат отказ/лимит). */
export const isTestRecipient = (email: string | null | undefined): boolean =>
  /@local\.test$/i.test((email || '').trim());

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter;
  private readonly fromEmail: string;

  /** Отображаемое имя в заголовке From; адрес остаётся ровно SMTP_FROM. */
  private fromHeader(): string {
    return this.fromEmail.includes('<')
      ? this.fromEmail
      : `FRAME <${this.fromEmail}>`;
  }

  /**
   * ⭐ №471: письма — автоматические. RFC 3834-заголовки не дают автоответчикам
   * и фильтрам принять код за переписку; ссылка на сайт и поддержку в футере
   * помогают репутации отправителя. Это не замена DMARC — запись _dmarc всё ещё
   * обязательна (см. docs/AMVERA.md).
   */
  private autoHeaders(): Record<string, string> {
    return {
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
    };
  }

  private footerText(): string[] {
    return [
      '',
      'FRAME — сметы и факт на объекте',
      'https://frame-app.ru',
      'Поддержка: support@frame-app.ru',
      'Это автоматическое письмо, отвечать на него не нужно.',
    ];
  }

  private footerHtml(): string {
    return `
      <p style="color: #999; font-size: 12px; margin-top: 24px;">
        <a href="https://frame-app.ru" style="color: #1976d2;">FRAME</a> — сметы и факт на объекте.<br/>
        Поддержка: <a href="mailto:support@frame-app.ru" style="color: #1976d2;">support@frame-app.ru</a>.<br/>
        Это автоматическое письмо, отвечать на него не нужно.
      </p>
    `;
  }

  constructor() {
    // №209: сначала новые SMTP_*, затем устаревшие BREVO_*
    const host = process.env.SMTP_HOST || process.env.BREVO_SMTP_HOST;
    const port =
      Number(process.env.SMTP_PORT || process.env.BREVO_SMTP_PORT) || 587;
    const user = process.env.SMTP_USER || process.env.BREVO_SMTP_USER;
    const pass = process.env.SMTP_PASS || process.env.BREVO_SMTP_PASS;

    // Адрес отправителя: у Яндекса он должен совпадать с ящиком, под которым идёт SMTP-логин
    this.fromEmail =
      process.env.SMTP_FROM ||
      process.env.BREVO_FROM_EMAIL ||
      // ⭐ №423: если SMTP_FROM не задан — берём сам ящик, а не выдуманный домен
      // (был 'noreply@frame.app' — домен без дефиса, письма ловили бы DMARC-фильтры)
      user ||
      'noreply@frame-app.ru';

    if (!host || !user || !pass) {
      this.logger.warn('⚠️ SMTP не настроен — письма отправляться не будут');
      this.logger.warn(
        'Добавь в env: SMTP_HOST, SMTP_USER, SMTP_PASS (и SMTP_PORT/SMTP_FROM при необходимости)',
      );
      this.transporter = null as any;
      return;
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user,
        pass,
      },
      // ⭐ №399: без таймаутов «зависший» SMTP держал отправку до 2 минут (а алерты ждут её),
      // и ошибка всплывала поздно. 8 секунд на соединение/приветствие, 15 — на сокет.
      connectionTimeout: Number(process.env.SMTP_CONNECTION_TIMEOUT || 8000),
      greetingTimeout: Number(process.env.SMTP_GREETING_TIMEOUT || 8000),
      socketTimeout: Number(process.env.SMTP_SOCKET_TIMEOUT || 15000),
    });
  }

  // ⭐ №399: жёсткий предохранитель на отправку. Даже если сеть «висит» (DPI/провайдер),
  // HTTP-запрос не должен ждать минутами: не дольше SMTP_SEND_TIMEOUT (по умолчанию 10 с).
  private async sendWithTimeout<T>(send: () => Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`SMTP не ответил за ${ms} мс`)), ms);
    });
    try {
      return await Promise.race([send(), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private sendTimeoutMs(): number {
    const value = Number(process.env.SMTP_SEND_TIMEOUT || 10000);
    return Number.isFinite(value) && value > 0 ? value : 10000;
  }

  /** Отправка с таймаутом: сеть может «висеть», а запрос ждать не должен. */
  private async send(payload: Parameters<nodemailer.Transporter['sendMail']>[0]): Promise<unknown> {
    return this.sendWithTimeout(() => this.transporter.sendMail(payload), this.sendTimeoutMs());
  }

  // ⭐ №206: настроен ли SMTP — нужно, чтобы в dev показать код подтверждения
  isConfigured(): boolean {
    return !!this.transporter;
  }

  // ⭐ HOTFIX: XSS-экранирование для безопасности
  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  async sendPasswordResetEmail(
    email: string,
    resetLink: string,
  ): Promise<boolean> {
    if (!this.transporter || isTestRecipient(email)) {
      this.logger.warn(`[DEV MODE] Письмо для ${email}: ${resetLink}`);
      return true;
    }

    // ⭐ Экранируем ссылку для защиты от XSS
    const escapedLink = this.escapeHtml(resetLink);

    try {
      await this.send({
        from: this.fromHeader(),
        to: email,
        subject: 'Восстановление пароля — Frame',
        headers: this.autoHeaders(),
        text: [
          'Восстановление пароля во FRAME',
          '',
          'Чтобы установить новый пароль, перейдите по ссылке:',
          resetLink,
          '',
          'Ссылка действительна 1 час.',
          'Если вы не запрашивали сброс пароля, проигнорируйте это письмо.',
          ...this.footerText(),
        ].join('\n'),
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #1976d2;">Восстановление пароля</h2>
          <p>Вы запросили сброс пароля для аккаунта FRAME.</p>
          <p>Нажмите на ссылку ниже, чтобы установить новый пароль:</p>
          <a href="${escapedLink}" style="display: inline-block; padding: 12px 24px; background-color: #1976d2; color: white; text-decoration: none; border-radius: 4px; margin: 16px 0;">
            Сбросить пароль
          </a>
          <p style="color: #666; font-size: 14px;">Ссылка действительна 1 час.</p>
          <p style="color: #999; font-size: 12px;">Если вы не запрашивали сброс пароля, проигнорируйте это письмо.</p>
          ${this.footerHtml()}
        </div>
      `,
      });
      this.logger.log(`✅ Письмо отправлено на ${email}`);
      return true;
    } catch (error) {
      this.logger.error(`❌ Ошибка отправки письма на ${email}`, error);
      return false;
    }
  }

  // ⭐ №396: произвольное письмо — резервный канал алертов, если Telegram недоступен из сети.
  // В dev без SMTP пишет текст в лог (как и остальные письма) — так проверка не требует почты.
  async sendAlertEmail(
    to: string,
    subject: string,
    text: string,
  ): Promise<boolean> {
    if (!this.transporter || isTestRecipient(to)) {
      this.logger.warn(`[DEV MODE] Алерт для ${to}: ${subject}\n${text}`);
      return true;
    }

    try {
      await this.send({
        from: this.fromHeader(),
        to,
        subject,
        headers: this.autoHeaders(),
        text,
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 700px; margin: 0 auto;">
          <h2 style="color: #c62828;">${this.escapeHtml(subject)}</h2>
          <pre style="white-space: pre-wrap; font-size: 13px; background: #f5f5f5; padding: 12px; border-radius: 4px;">${this.escapeHtml(text)}</pre>
        </div>
      `,
      });
      this.logger.log(`✅ Алерт отправлен на ${to}`);
      return true;
    } catch (error) {
      this.logger.error(`❌ Ошибка отправки алерта на ${to}`, error);
      return false;
    }
  }

  // ⭐ №122b: отправка 6-значного кода верификации email
  async sendVerificationCode(email: string, code: string): Promise<boolean> {
    if (!this.transporter || isTestRecipient(email)) {
      this.logger.warn(`[DEV MODE] Код верификации для ${email}: ${code}`);
      return true;
    }

    try {
      await this.send({
        from: this.fromHeader(),
        to: email,
        subject: 'Код подтверждения — Frame',
        headers: this.autoHeaders(),
        text: [
          'Подтверждение email во FRAME',
          '',
          `Ваш код подтверждения: ${code}`,
          '',
          'Код действителен 15 минут.',
          'Если вы не регистрировались в FRAME, проигнорируйте это письмо.',
          ...this.footerText(),
        ].join('\n'),
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #1976d2;">Подтверждение email</h2>
          <p>Ваш код подтверждения:</p>
          <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #1976d2; margin: 16px 0;">
            ${this.escapeHtml(code)}
          </p>
          <p style="color: #666; font-size: 14px;">Код действителен 15 минут.</p>
          <p style="color: #999; font-size: 12px;">Если вы не регистрировались в FRAME, проигнорируйте это письмо.</p>
          ${this.footerHtml()}
        </div>
      `,
      });
      this.logger.log(`✅ Код верификации отправлен на ${email}`);
      return true;
    } catch (error) {
      this.logger.error(`❌ Ошибка отправки кода на ${email}`, error);
      return false;
    }
  }
}
