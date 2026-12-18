// backend/src/admin/admin.guard.ts
// ⭐ №457: доступ к /admin — только глобальная роль ADMIN.
// Роль читаем из БД (а не только из JWT): назначение/снятие админа
// действует сразу, без перевыпуска токена.
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

interface AdminRequest {
  user?: { userId?: number; role?: string };
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const userId = request.user?.userId;
    if (!userId) {
      throw new UnauthorizedException('Требуется вход');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) {
      throw new UnauthorizedException('Пользователь не найден');
    }
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException('Доступ только для администратора');
    }
    return true;
  }
}
