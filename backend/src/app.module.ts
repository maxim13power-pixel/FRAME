import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { ObjectsModule } from './objects/objects.module';
import { ProjectsModule } from './projects/projects.module';
import { MaterialsModule } from './materials/materials.module';
import { PriceListModule } from './price-list/price-list.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { AccessModule } from './access/access.module';
import { InviteModule } from './invite/invite.module';
import { RentalsModule } from './rentals/rentals.module'; // ⭐ Аренда
import { UsersModule } from './users/users.module'; // ⭐ Участники (сводный список)
import { WarehouseModule } from './warehouse/warehouse.module'; // ⭐ Склад
import { ReportsModule } from './reports/reports.module'; // ⭐ Отчёты (сметы/акты)
import { AnalyticsModule } from './analytics/analytics.module'; // ⭐ Срез 3: Аналитика
import { BrigadesModule } from './brigades/brigades.module'; // ⭐ Срез 4: Бригады
import { EstimateTemplatesModule } from './estimate-templates/estimate-templates.module'; // ⭐ №129
import { AuditModule } from './audit/audit.module'; // ⭐ №131
import { EstimateRecalcModule } from './estimate-recalc/estimate-recalc.module'; // ⭐ №170
import { AccessRequestModule } from './access-request/access-request.module'; // ⭐ №178
import { SnapshotsModule } from './snapshots/snapshots.module'; // ⭐ №194: снимок доступа
import { ImportsModule } from './imports/imports.module'; // ⭐ №202: импорт сметы из Excel
import { PhotosModule } from './photos/photos.module'; // ⭐ №227: фото-фиксация материалов
import { PriceListImportModule } from './price-list-import/price-list-import.module'; // ⭐ №273: импорт/выгрузка прайса
import { AlertsModule } from './common/alerts/alerts.module'; // ⭐ №396: алерты в Telegram
import { TelemetryModule } from './telemetry/telemetry.module'; // ⭐ №396: ошибки из браузера
import { BillingModule } from './billing/billing.module'; // ⭐ №404: тарифы и лимиты
import { AdminModule } from './admin/admin.module'; // ⭐ №457: админка MVP
import { AnnouncementsModule } from './announcements/announcements.module'; // ⭐ №460: объявления
import { PaymentsModule } from './payments/payments.module'; // ⭐ №464: онлайн-оплата тарифа
import { CreateRateLimitService } from './common/rate-limit/create-rate-limit.service'; // ⭐ №470
import { CreateRateLimitInterceptor } from './common/rate-limit/create-rate-limit.interceptor'; // ⭐ №470
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env', // явно укажем путь
    }),
    AuthModule,
    ObjectsModule,
    ProjectsModule,
    MaterialsModule,
    PriceListModule,
    DashboardModule,
    AccessModule,
    InviteModule,
    RentalsModule, // ⭐ Аренда
    UsersModule, // ⭐ Участники (сводный список)
    WarehouseModule, // ⭐ Склад
    ReportsModule, // ⭐ Отчёты (сметы/акты)
    AnalyticsModule, // ⭐ Срез 3: Аналитика
    BrigadesModule, // ⭐ Срез 4: Бригады
    EstimateTemplatesModule, // ⭐ №129: шаблоны смет
    AuditModule, // ⭐ №131: аудит-лог (global)
    EstimateRecalcModule, // ⭐ №170: пересчёт сметы по справочнику
    AccessRequestModule, // ⭐ №178: заявки на право создавать проекты
    SnapshotsModule, // ⭐ №194: снимок доступа (только чтение)
    ImportsModule, // ⭐ №202: импорт сметы из Excel
    PriceListImportModule, // ⭐ №273: импорт/выгрузка прайса
    PhotosModule, // ⭐ №227: фото-фиксация материалов
    AlertsModule, // ⭐ №396: алерты в Telegram (глобальный, без БД)
    TelemetryModule, // ⭐ №396: приём ошибок из браузера
    BillingModule, // ⭐ №404: тарифы и лимиты (этап 0 — чтение)
    AdminModule, // ⭐ №457: админка MVP (только ADMIN)
    AnnouncementsModule, // ⭐ №460: объявления для колокольчика
    PaymentsModule, // ⭐ №464: оплата тарифа (ЮKassa-ready, mock) — за флагом PAYMENTS_ENABLED
  ],
  controllers: [AppController],
  providers: [
    AppService,
    CreateRateLimitService,
    { provide: APP_INTERCEPTOR, useClass: CreateRateLimitInterceptor },
  ],
})
export class AppModule {}
