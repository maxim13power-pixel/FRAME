// backend/src/admin/admin.controller.ts
// ⭐ №457: админка MVP. Все эндпоинты — только для глобальной роли ADMIN.
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnnouncementsService } from '../announcements/announcements.service';
import {
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from '../announcements/dto/announcement.dto';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';
import { PreviewTariffDto, SetTariffDto } from './dto/set-tariff.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly announcements: AnnouncementsService,
  ) {}

  /** GET /admin/stats — сколько пользователей, регистрации за 7/30 дней, активность, тарифы */
  @Get('stats')
  stats() {
    return this.admin.getStats();
  }

  /** GET /admin/users?search=&page=&attention= — пользователи (без паролей и токенов) */
  @Get('users')
  users(
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('attention') attention?: string,
  ) {
    return this.admin.listUsers({ search, page, attention });
  }

  /** GET /admin/limits?filter=over|near — «готовность к лимитам»: факт/лимит по всем аккаунтам. */
  @Get('limits')
  limits(@Query('filter') filter?: string) {
    return this.admin.getLimitsOverview({ filter });
  }

  /** POST /admin/users/:id/tariff/preview — предпросмотр «было → станет» */
  @Post('users/:id/tariff/preview')
  previewTariff(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: PreviewTariffDto,
  ) {
    return this.admin.previewTariff(id, dto);
  }

  /** POST /admin/users/:id/tariff — ручная выдача/продление/отмена тарифа */
  @Post('users/:id/tariff')
  setTariff(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: SetTariffDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.admin.setUserTariff(id, dto, req.user.userId);
  }

  /** GET /admin/announcements — все объявления (включая скрытые/истёкшие) */
  @Get('announcements')
  listAnnouncements() {
    return this.announcements.listAll();
  }

  /** POST /admin/announcements — опубликовать объявление */
  @Post('announcements')
  createAnnouncement(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: CreateAnnouncementDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.announcements.create(req.user.userId, dto);
  }

  /** PATCH /admin/announcements/:id — изменить объявление */
  @Patch('announcements/:id')
  updateAnnouncement(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: UpdateAnnouncementDto,
  ) {
    return this.announcements.update(id, dto);
  }

  /** DELETE /admin/announcements/:id — удалить объявление */
  @Delete('announcements/:id')
  removeAnnouncement(@Param('id', ParseIntPipe) id: number) {
    return this.announcements.remove(id);
  }
}
