// backend/src/invite/invite-cleanup.spec.ts
// ⭐ №468: истёкшие/исчерпанные ссылки не должны висеть в «Активных ссылках».
// nanoid v6 — ESM-модуль: jest его не трансформирует, подменяем фабрикой.
jest.mock('nanoid', () => ({ nanoid: () => 'test-token' }));

import { InviteService } from './invite.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('InviteService — автоудаление неактивных ссылок', () => {
  const prisma = {
    objectAccess: { findFirst: jest.fn() },
    inviteToken: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  let service: InviteService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new InviteService(prisma as unknown as PrismaService);
    prisma.objectAccess.findFirst.mockResolvedValue({
      id: 1,
      role: 'CUSTOMER',
      revokedAt: null,
    });
    prisma.inviteToken.deleteMany.mockResolvedValue({ count: 0 });
  });

  it('возвращает только действующие, а истёкшие/исчерпанные удаляет', async () => {
    const now = Date.now();
    prisma.inviteToken.findMany.mockResolvedValue([
      { id: 1, expiresAt: new Date(now + 60_000), maxUses: null, usesCount: 0 },
      { id: 2, expiresAt: new Date(now - 60_000), maxUses: null, usesCount: 0 },
      {
        id: 3,
        expiresAt: new Date(now + 60_000),
        maxUses: 1,
        usesCount: 1,
      },
      { id: 4, expiresAt: null, maxUses: 3, usesCount: 2 },
    ]);

    const result = await service.getInviteLinks(10, 7);

    expect(result.map((link) => link.id)).toEqual([1, 4]);
    expect(prisma.inviteToken.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [2, 3] } },
    });
    expect(prisma.inviteToken.deleteMany).toHaveBeenCalledWith({
      where: { objectId: 10, isActive: false },
    });
  });

  it('ссылка без срока и без лимита считается действующей', async () => {
    prisma.inviteToken.findMany.mockResolvedValue([
      { id: 5, expiresAt: null, maxUses: null, usesCount: 42 },
    ]);

    const result = await service.getInviteLinks(10, 7, 3);

    expect(result.map((link) => link.id)).toEqual([5]);
    expect(prisma.inviteToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { objectId: 10, projectId: 3, isActive: true },
      }),
    );
    // Истёкших/исчерпанных нет, но старые отозванные всё равно подчищаем.
    expect(prisma.inviteToken.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.inviteToken.deleteMany).toHaveBeenCalledWith({
      where: { objectId: 10, projectId: 3, isActive: false },
    });
  });
});
