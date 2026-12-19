// backend/src/payments/payments.controller.ts
// ⭐ №464: пользовательские роуты оплаты (JWT) и публичный вебхук ЮKassa (без JWT).
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentsService } from './payments.service';

@Controller('billing/payments')
@UseGuards(JwtAuthGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** POST /billing/payments — создать платёж за тариф (userId только из сессии) */
  @Post()
  create(
    @Req() req: { user: { userId: number } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: CreatePaymentDto,
  ) {
    return this.payments.createPayment(req.user.userId, dto);
  }

  /** GET /billing/payments/my — мои последние платежи */
  @Get('my')
  my(@Req() req: { user: { userId: number } }) {
    return this.payments.listMyPayments(req.user.userId);
  }

  /** POST /billing/payments/:id/mock-confirm — тестовое подтверждение (только PAYMENTS_PROVIDER=mock) */
  @Post(':id/mock-confirm')
  @HttpCode(200)
  mockConfirm(
    @Req() req: { user: { userId: number } },
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.payments.confirmMock(req.user.userId, id);
  }
}

@Controller('billing/webhooks')
export class PaymentsWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  /** POST /billing/webhooks/yookassa — уведомление провайдера об оплате */
  @Post('yookassa')
  @HttpCode(200)
  yookassa(@Body() body: Record<string, unknown>) {
    return this.payments.handleYookassaWebhook(body);
  }
}
