// backend/src/admin/admin.service.spec.ts
// ⭐ №457: админка — сводка, список пользователей (без ПДн), ручная выдача тарифа.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminService, resolveEffectivePlan } from './admin.service';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';

const NOW = new Date('2026-12-18T12:00:00Z');

const makeService = () => {
  const prisma = {
    user: { count: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
    object: { count: jest.fn() },
    project: { count: jest.fn() },
    material: { count: jest.fn() },
    materialFix: { count: jest.fn(), groupBy: jest.fn() },
    materialPhoto: { count: jest.fn(), groupBy: jest.fn() },
    subscription: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    plan: { findMany: jest.fn(), findUnique: jest.fn() },
    objectAccess: { findMany: jest.fn() },
    auditLog: { groupBy: jest.fn() },
  };
  const audit = { log: jest.fn().mockResolvedValue({ id: 1 }) };
  const service = new AdminService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  return { service, prisma, audit };
};

describe('resolveEffectivePlan', () => {
  it('нет подписки → FREE', () => {
    expect(resolveEffectivePlan(null, NOW)).toBe('FREE');
  });

  it('grandfather — план навсегда, срок не важен', () => {
    expect(
      resolveEffectivePlan(
        {
          planCode: 'TEAM',
          status: 'ACTIVE',
          periodEnd: new Date('2020-01-01'),
          grandfather: true,
        },
        NOW,
      ),
    ).toBe('TEAM');
  });

  it('истёк срок → FREE', () => {
    expect(
      resolveEffectivePlan(
        {
          planCode: 'FOREMAN',
          status: 'ACTIVE',
          periodEnd: new Date('2026-01-01'),
          grandfather: false,
        },
        NOW,
      ),
    ).toBe('FREE');
  });

  it('CANCELED → FREE', () => {
    expect(
      resolveEffectivePlan(
        {
          planCode: 'TEAM',
          status: 'CANCELED',
          periodEnd: null,
          grandfather: false,
        },
        NOW,
      ),
    ).toBe('FREE');
  });

  it('активная оплаченная — её план', () => {
    expect(
      resolveEffectivePlan(
        {
          planCode: 'FOREMAN',
          status: 'ACTIVE',
          periodEnd: new Date('2027-01-01'),
          grandfather: false,
        },
        NOW,
      ),
    ).toBe('FOREMAN');
  });
});

describe('AdminService.getStats', () => {
  it('считает пользователей, сущности и действующие тарифы', async () => {
    const { service, prisma } = makeService();
    prisma.user.count
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5);
    prisma.object.count.mockResolvedValue(11);
    prisma.project.count.mockResolvedValue(12);
    prisma.material.count.mockResolvedValue(13);
    prisma.materialFix.count.mockResolvedValue(14);
    prisma.materialPhoto.count.mockResolvedValue(15);
    prisma.subscription.findMany.mockResolvedValue([
      {
        planCode: 'FOREMAN',
        status: 'ACTIVE',
        periodEnd: new Date('2027-01-01'),
        grandfather: false,
      },
      {
        planCode: 'TEAM',
        status: 'ACTIVE',
        periodEnd: new Date('2020-01-01'),
        grandfather: false,
      },
      {
        planCode: 'TEAM',
        status: 'ACTIVE',
        periodEnd: null,
        grandfather: true,
      },
      {
        planCode: 'FOREMAN',
        status: 'CANCELED',
        periodEnd: null,
        grandfather: false,
      },
    ]);
    prisma.plan.findMany.mockResolvedValue([
      { code: 'FREE', name: 'Старт' },
      { code: 'FOREMAN', name: 'Прораб' },
      { code: 'TEAM', name: 'Бригада' },
    ]);

    const stats = await service.getStats(NOW);
    expect(stats.users).toEqual({ total: 10, new7d: 2, new30d: 5 });
    expect(stats).toMatchObject({
      objects: 11,
      projects: 12,
      materials: 13,
      fixations: 14,
      photos: 15,
    });
    // 10 пользователей, 4 с подпиской: 6 без подписки + истёкшая + CANCELED = 8 FREE
    expect(stats.subscriptions.byPlan).toEqual([
      { code: 'FREE', name: 'Старт', count: 8 },
      { code: 'FOREMAN', name: 'Прораб', count: 1 },
      { code: 'TEAM', name: 'Бригада', count: 1 },
    ]);
    expect(prisma.user.count).toHaveBeenNthCalledWith(2, {
      where: {
        createdAt: { gte: new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000) },
      },
    });
  });
});

describe('AdminService.listUsers', () => {
  it('отдаёт пользователей без паролей/токенов: тариф, объекты, активность, пагинация', async () => {
    const { service, prisma } = makeService();
    prisma.user.count.mockResolvedValue(45);
    prisma.plan.findMany.mockResolvedValue([
      { code: 'FREE', name: 'Старт' },
      { code: 'TEAM', name: 'Бригада' },
    ]);
    prisma.user.findMany.mockResolvedValue([
      {
        id: 1,
        email: 'anna@example.com',
        fullName: 'Анна',
        role: 'FOREMAN',
        createdAt: NOW,
        subscription: {
          planCode: 'TEAM',
          status: 'ACTIVE',
          source: 'MANUAL',
          periodEnd: new Date('2027-12-01'),
          grandfather: false,
        },
      },
      {
        id: 2,
        email: 'boris@example.com',
        fullName: 'Борис',
        role: 'ADMIN',
        createdAt: NOW,
        subscription: null,
      },
    ]);
    prisma.objectAccess.findMany.mockResolvedValue([
      { userId: 1, objectId: 10 },
      { userId: 1, objectId: 11 },
    ]);
    prisma.materialFix.groupBy.mockResolvedValue([
      { userId: 1, _max: { createdAt: new Date('2026-12-10T09:00:00Z') } },
    ]);
    prisma.auditLog.groupBy.mockResolvedValue([
      { actorId: 2, _max: { createdAt: new Date('2026-12-15T10:00:00Z') } },
    ]);
    prisma.materialPhoto.groupBy.mockResolvedValue([
      { createdById: 1, _max: { createdAt: new Date('2026-12-12T11:00:00Z') } },
    ]);

    const res = await service.listUsers({ search: '  anna ', page: '3' });
    expect(res).toMatchObject({
      total: 45,
      page: 3,
      pageSize: 20,
      totalPages: 3,
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 40, take: 20 }),
    );
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    expect(prisma.user.findMany.mock.calls[0][0].where.OR[0]).toEqual({
      email: { contains: 'anna', mode: 'insensitive' },
    });
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      id: 1,
      email: 'anna@example.com',
      fullName: 'Анна',
      plan: {
        code: 'TEAM',
        name: 'Бригада',
        grandfather: false,
        status: 'ACTIVE',
      },
      objectsCount: 2,
    });
    // активность — самая свежая из фиксаций/аудита/фото
    expect(res.items[0].lastActivity).toEqual(new Date('2026-12-12T11:00:00Z'));
    expect(res.items[1]).toMatchObject({
      id: 2,
      plan: { code: 'FREE', name: 'Старт', periodEnd: null, status: 'ACTIVE' },
      objectsCount: 0,
    });
    expect(res.items[1].lastActivity).toEqual(new Date('2026-12-15T10:00:00Z'));
    for (const item of res.items) {
      expect(item).not.toHaveProperty('password');
      expect(item).not.toHaveProperty('tokenVersion');
      expect(item).not.toHaveProperty('phone');
      expect(item.plan).not.toHaveProperty('pdfUsed');
    }
  });

  it('мусорная страница → первая', async () => {
    const { service, prisma } = makeService();
    prisma.user.count.mockResolvedValue(0);
    prisma.user.findMany.mockResolvedValue([]);
    prisma.plan.findMany.mockResolvedValue([]);
    const res = await service.listUsers({ page: 'abc' });
    expect(res).toMatchObject({ page: 1, items: [], total: 0, totalPages: 1 });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 20 }),
    );
    // для пустой страницы доп. запросы активности не нужны
    expect(prisma.objectAccess.findMany).not.toHaveBeenCalled();
  });
});

describe('AdminService.setUserTariff', () => {
  it('404 для неизвестного пользователя', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      service.setUserTariff(99, { code: 'FOREMAN', months: 1 }, 1),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('400: платный тариф без срока или со сроком вне 1…60', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue({ id: 5, email: 'x@example.com' });
    await expect(
      service.setUserTariff(5, { code: 'TEAM' }, 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setUserTariff(5, { code: 'TEAM', months: 61 }, 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.subscription.upsert).not.toHaveBeenCalled();
  });

  it('выдаёт платный тариф со сроком и пишет AuditLog', async () => {
    const { service, prisma, audit } = makeService();
    prisma.user.findUnique.mockResolvedValue({ id: 5, email: 'x@example.com' });
    prisma.subscription.findUnique.mockResolvedValue(null);
    prisma.subscription.upsert.mockResolvedValue({ id: 3, status: 'ACTIVE' });
    prisma.plan.findUnique.mockResolvedValue({ name: 'Прораб' });

    const before = new Date();
    const res = await service.setUserTariff(
      5,
      { code: 'FOREMAN', months: 3 },
      1,
    );
    const after = new Date();

    expect(res).toMatchObject({
      userId: 5,
      email: 'x@example.com',
      plan: {
        code: 'FOREMAN',
        name: 'Прораб',
        grandfather: false,
        status: 'ACTIVE',
      },
    });
    const end = res.plan.periodEnd as Date;
    expect(end).toBeInstanceOf(Date);
    const min = new Date(before);
    min.setMonth(min.getMonth() + 3);
    const max = new Date(after);
    max.setMonth(max.getMonth() + 3);
    expect(end.getTime()).toBeGreaterThanOrEqual(min.getTime() - 1000);
    expect(end.getTime()).toBeLessThanOrEqual(max.getTime() + 1000);

    expect(prisma.subscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 5 },
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        update: expect.objectContaining({
          planCode: 'FOREMAN',
          source: 'MANUAL',
          status: 'ACTIVE',
          grandfather: false,
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      1,
      'subscription',
      5,
      'tariff_change',
      null,
      expect.objectContaining({
        planCode: 'FOREMAN',
        months: 3,
        email: 'x@example.com',
      }),
    );
  });

  it('FREE снимает срок и grandfather, снимок «до» уходит в аудит', async () => {
    const { service, prisma, audit } = makeService();
    prisma.user.findUnique.mockResolvedValue({ id: 5, email: 'x@example.com' });
    prisma.subscription.findUnique.mockResolvedValue({
      planCode: 'TEAM',
      status: 'ACTIVE',
      source: 'GRANDFATHER',
      periodEnd: null,
      grandfather: true,
    });
    prisma.subscription.upsert.mockResolvedValue({ id: 3, status: 'ACTIVE' });
    prisma.plan.findUnique.mockResolvedValue({ name: 'Старт' });

    const res = await service.setUserTariff(5, { code: 'FREE' }, 1);
    expect(res.plan).toMatchObject({
      code: 'FREE',
      name: 'Старт',
      periodEnd: null,
      grandfather: false,
    });
    expect(prisma.subscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          planCode: 'FREE',
          status: 'ACTIVE',
          source: 'MANUAL',
          periodEnd: null,
          grandfather: false,
        },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      1,
      'subscription',
      5,
      'tariff_change',
      {
        planCode: 'TEAM',
        status: 'ACTIVE',
        source: 'GRANDFATHER',
        periodEnd: null,
        grandfather: true,
      },
      expect.objectContaining({ planCode: 'FREE', months: null }),
    );
  });
});
