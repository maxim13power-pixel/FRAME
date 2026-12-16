import {
  Body,
  Controller,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  ValidationPipe,
  Request,
} from '@nestjs/common';
import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express';
import {
  clearSessionCookie,
  clientIpFromRequest,
  setSessionCookie,
} from './session-cookie';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto'; // ⭐ P0-4
import { ResetPasswordDto } from './dto/reset-password.dto'; // ⭐ P0-4
import { RequestCodeDto } from './dto/request-code.dto'; // ⭐ №122b
import { VerifyEmailDto } from './dto/verify.dto'; // ⭐ №122b
import { ChangePasswordDto } from './dto/change-password.dto'; // ⭐ №215
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  async login(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: LoginDto,
    @Request() request: ExpressRequest,
    @Res({ passthrough: true }) response: ExpressResponse,
  ) {
    // ⭐ Поддерживаем и phone, и email (согласно PROJECT_STATUS_v9.md)
    const identifier = dto.phone || dto.email;
    if (!identifier) {
      throw new UnauthorizedException('Укажите телефон или email');
    }
    // ⭐ №217: вход идёт через защиту от перебора (капча после 3 неудач, блок после 5)
    const result = await this.authService.loginWithGuard({
      identifier,
      password: dto.password,
      rememberMe: dto.rememberMe,
      captchaToken: dto.captchaToken,
      ip: this.clientIp(request),
    });
    // ⭐ №413: cookie-сессия для браузера. access_token в ответе оставляем до
    // перевода фронта на cookie (dual-mode), иначе сломаем текущий клиент и скрипты.
    const sessionExpiresAt = setSessionCookie(
      response,
      result.access_token,
      dto.rememberMe,
    );
    return { ...result, sessionExpiresAt };
  }

  /** ⭐ №217/№413: IP клиента с учётом доверенного прокси (см. session-cookie.ts). */
  private clientIp(request: ExpressRequest): string {
    return clientIpFromRequest(request);
  }

  /** ⭐ №413: выход — гасим cookie даже если токен уже истёк (идемпотентно). */
  @Post('logout')
  logout(@Res({ passthrough: true }) response: ExpressResponse) {
    clearSessionCookie(response);
    return { message: 'Вы вышли из системы' };
  }

  // ⭐ №160: «Выйти на всех устройствах» — отзывает все выданные JWT
  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  async logoutAll(
    @Req() req,
    @Res({ passthrough: true }) response: ExpressResponse,
  ) {
    const result = await this.authService.logoutAll(req.user.userId);
    // ⭐ №413: вместе с отзывом токенов гасим и cookie-сессию
    clearSessionCookie(response);
    return result;
  }

  // ⭐ №215: смена пароля из настроек (текущий пароль обязателен)
  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: ChangePasswordDto,
    @Req() req,
    @Res({ passthrough: true }) response: ExpressResponse,
  ) {
    const result = await this.authService.changePassword(req.user.userId, dto);
    // ⭐ №415: смена пароля инкрементит tokenVersion, старый токен (и cookie) умирают —
    // сразу выдаём новую cookie, иначе пользователь вылетит на следующем запросе.
    const sessionExpiresAt = setSessionCookie(response, result.access_token);
    return { ...result, sessionExpiresAt };
  }

  // ⭐ Регистрация нового пользователя
  @Post('register')
  async register(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: RegisterDto,
    @Request() request: ExpressRequest,
  ) {
    // ⭐ Шаг 77/№413: IP клиента для SmartCaptcha — через общий хелпер (учитывает
    // доверенный прокси, если задан TRUST_PROXY_HOPS).
    return this.authService.register(dto, clientIpFromRequest(request));
  }

  // ⭐ №122b: запрос кода верификации email (повторная отправка)
  @Post('request-code')
  async requestCode(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: RequestCodeDto,
  ) {
    return this.authService.requestCode(dto);
  }

  // ⭐ №122b: подтверждение email кодом → создание пользователя + JWT
  @Post('verify')
  async verifyEmail(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: VerifyEmailDto,
  ) {
    return this.authService.verifyEmail(dto);
  }

  // ⭐ P0-4: Запрос ссылки на восстановление пароля
  @Post('forgot-password')
  async forgotPassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: ForgotPasswordDto,
  ) {
    return this.authService.forgotPassword(dto);
  }

  // ⭐ P0-4: Сброс пароля по токену из письма
  @Post('reset-password')
  async resetPassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: ResetPasswordDto,
  ) {
    return this.authService.resetPassword(dto);
  }
}
