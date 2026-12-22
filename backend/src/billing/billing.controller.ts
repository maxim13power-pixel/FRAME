// backend/src/billing/billing.controller.ts
// ⭐ №404/№405: тариф, счётчики и авторизация экспорта. Ничего не удаляет.
import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BillingService } from './billing.service';
import { AuthorizePdfDto } from './dto/authorize-pdf.dto';

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /** GET /billing/me — тариф, лимиты, использовано/осталось (для плашек и апселла) */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() req: { user: { userId: number } }) {
    return this.billing.getSnapshot(req.user.userId);
  }

  /** ⭐ №462: лёгкая сводка тарифа для чипа в меню (без usage) */
  @Get('summary')
  @UseGuards(JwtAuthGuard)
  summary(@Req() req: { user: { userId: number } }) {
    return this.billing.getSummary(req.user.userId);
  }

  /** ⭐ №469: публичные тарифы — нужны и гостю на лендинге, поэтому без JWT. */
  @Get('plans')
  plans() {
    return this.billing.listPublicPlans();
  }

  /**
   * ⭐ №405: разрешение на PDF-экспорт (payload-bound токен, idempotency по содержимому).
   * См. `docs/PRICING.md` §8.2: повтор того же документа не списывает, другой — новое списание.
   */
  @Post('exports/pdf/authorize')
  @UseGuards(JwtAuthGuard)
  authorizePdf(
    @Req() req: { user: { userId: number } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: AuthorizePdfDto,
  ) {
    return this.billing.authorizePdfExport(req.user.userId, dto);
  }
}
