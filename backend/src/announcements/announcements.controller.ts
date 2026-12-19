// backend/src/announcements/announcements.controller.ts
// ⭐ №460: объявления для авторизованного пользователя (колокольчик на Главной).
import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnnouncementsService } from './announcements.service';

@Controller('announcements')
@UseGuards(JwtAuthGuard)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  /** GET /announcements/active — активные объявления + unread */
  @Get('active')
  active(@Req() req: { user: { userId: number } }) {
    return this.announcements.listActiveForUser(req.user.userId);
  }

  /** POST /announcements/read-all — прочитать все активные (колокольчик скрывается) */
  @Post('read-all')
  readAll(@Req() req: { user: { userId: number } }) {
    return this.announcements.markAllRead(req.user.userId);
  }

  /** POST /announcements/:id/read — прочитать одно */
  @Post(':id/read')
  read(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: { userId: number } },
  ) {
    return this.announcements.markRead(req.user.userId, id);
  }
}
