import {
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
  ValidationPipe,
  Request,
  Res,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import type { Response as ExpressResponse } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto'; // ⭐ P0-4
import { ResetPasswordDto } from './dto/reset-password.dto'; // ⭐ P0-4
import { RequestCodeDto } from './dto/request-code.dto'; // ⭐ №122b
import { VerifyEmailDto } from './dto/verify.dto'; // ⭐ №122b
import { ChangePasswordDto } from './dto/change-password.dto'; // ⭐ №215
import { clearSessionCookie, setSessionCookie } from './session-cookie';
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
    const sessionExpiresAt = setSessionCookie(
      response,
      result.access_token,
      dto.rememberMe,
    );
    return { user: result.user, sessionExpiresAt };
  }

  // req.ip учитывает X-Forwarded-For только после настройки доверенной цепочки прокси.
  private clientIp(request: ExpressRequest): string {
    return request.ip ?? request.socket.remoteAddress ?? '';
  }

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
    const sessionExpiresAt = setSessionCookie(response, result.access_token);
    return {
      user: result.user,
      sessionExpiresAt,
      message: result.message,
    };
  }

  // ⭐ Регистрация нового пользователя
  @Post('register')
  async register(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: RegisterDto,
    @Request() request: ExpressRequest,
  ) {
    // IP нужен для серверной проверки SmartCaptcha и берётся из настроенного доверенного прокси.
    return this.authService.register(dto, this.clientIp(request));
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
    @Res({ passthrough: true }) response: ExpressResponse,
  ) {
    const result = await this.authService.verifyEmail(dto);
    const sessionExpiresAt = setSessionCookie(response, result.access_token);
    return { user: result.user, sessionExpiresAt };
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
