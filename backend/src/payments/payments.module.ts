// backend/src/payments/payments.module.ts
// ⭐ №464: онлайн-оплата тарифа (ЮKassa-ready, mock-провайдер для тестов).
import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import {
  PaymentsController,
  PaymentsWebhookController,
} from './payments.controller';
import { PaymentsService } from './payments.service';
import { YookassaClient } from './yookassa.client';

@Module({
  imports: [AdminModule],
  controllers: [PaymentsController, PaymentsWebhookController],
  providers: [PaymentsService, YookassaClient],
  exports: [PaymentsService],
})
export class PaymentsModule {}
