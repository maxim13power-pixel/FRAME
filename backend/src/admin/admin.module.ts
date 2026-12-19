// backend/src/admin/admin.module.ts
// ⭐ №457: админка MVP (сводка, пользователи, ручная выдача тарифа).
import { Module } from '@nestjs/common';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { BillingModule } from '../billing/billing.module';
import { AdminController } from './admin.controller';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';

@Module({
  imports: [AnnouncementsModule, BillingModule],
  controllers: [AdminController],
  providers: [AdminService, AdminGuard],
  exports: [AdminService],
})
export class AdminModule {}
