// backend/src/admin/admin.guard.spec.ts
// ⭐ №457: /admin — только ADMIN. 401 без пользователя, 403 для остальных ролей.
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import type { PrismaService } from '../prisma/prisma.service';

const contextWith = (user?: { userId?: number; role?: string }) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

const makeGuard = (role: string | null) => {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(role === null ? null : { role }),
    },
  };
  return { guard: new AdminGuard(prisma as unknown as PrismaService), prisma };
};

describe('AdminGuard', () => {
  it('401: в запросе нет пользователя (нет сессии)', async () => {
    const { guard, prisma } = makeGuard('ADMIN');
    await expect(guard.canActivate(contextWith())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('401: пользователь из токена не найден в БД', async () => {
    const { guard } = makeGuard(null);
    await expect(
      guard.canActivate(contextWith({ userId: 5, role: 'ADMIN' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('403: обычный пользователь (FOREMAN)', async () => {
    const { guard } = makeGuard('FOREMAN');
    await expect(
      guard.canActivate(contextWith({ userId: 5, role: 'FOREMAN' })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('403: роль в токене устарела — смотрим свежую роль из БД', async () => {
    const { guard } = makeGuard('CUSTOMER');
    await expect(
      guard.canActivate(contextWith({ userId: 5, role: 'ADMIN' })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ADMIN: пропускает и проверяет роль по id из токена', async () => {
    const { guard, prisma } = makeGuard('ADMIN');
    await expect(
      guard.canActivate(contextWith({ userId: 7, role: 'ADMIN' })),
    ).resolves.toBe(true);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 7 },
      select: { role: true },
    });
  });
});
