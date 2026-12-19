// backend/src/announcements/announcements.service.spec.ts
// ⭐ №460: объявления — активные/прочитанные, отметки прочтения, CRUD админки и валидация.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AnnouncementsService } from './announcements.service';
import type { PrismaService } from '../prisma/prisma.service';

const NOW = new Date('2026-12-19T10:00:00Z');

const makeService = () => {
  const prisma = {
    announcement: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    announcementRead: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      createMany: jest.fn(),
      count: jest.fn(),
    },
  };
  const service = new AnnouncementsService(prisma as unknown as PrismaService);
  return { service, prisma };
};

describe('AnnouncementsService', () => {
  it('listActiveForUser: только активные по сроку + флаг read и unread', async () => {
    const { service, prisma } = makeService();
    const rows = [
      {
        id: 1,
        title: 'Новость 1',
        body: 'Текст 1',
        linkUrl: null,
        startsAt: NOW,
        expiresAt: null,
      },
      {
        id: 2,
        title: 'Новость 2',
        body: 'Текст 2',
        linkUrl: '/pricing',
        startsAt: NOW,
        expiresAt: null,
      },
    ];
    prisma.announcement.findMany.mockResolvedValue(rows);
    prisma.announcementRead.findMany.mockResolvedValue([{ announcementId: 1 }]);

    const res = await service.listActiveForUser(7, NOW);
    expect(res.unread).toBe(1);
    expect(res.items.map((i) => [i.id, i.read])).toEqual([
      [1, true],
      [2, false],
    ]);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const where = prisma.announcement.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ isActive: true, startsAt: { lte: NOW } });
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    expect(where.OR).toEqual([{ expiresAt: null }, { expiresAt: { gt: NOW } }]);
    expect(prisma.announcementRead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 7, announcementId: { in: [1, 2] } },
      }),
    );
  });

  it('listActiveForUser: пустой список не запрашивает прочтения', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findMany.mockResolvedValue([]);
    const res = await service.listActiveForUser(7, NOW);
    expect(res).toEqual({ items: [], unread: 0 });
    expect(prisma.announcementRead.findMany).not.toHaveBeenCalled();
  });

  it('markRead: 404 для несуществующего, иначе upsert (идемпотентно)', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findUnique.mockResolvedValue(null);
    await expect(service.markRead(7, 99)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    prisma.announcement.findUnique.mockResolvedValue({ id: 5 });
    await expect(service.markRead(7, 5)).resolves.toEqual({ ok: true });
    expect(prisma.announcementRead.upsert).toHaveBeenCalledWith({
      where: { announcementId_userId: { announcementId: 5, userId: 7 } },
      create: { announcementId: 5, userId: 7 },
      update: {},
    });
  });

  it('markAllRead: createMany активных с skipDuplicates; пусто → 0', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    prisma.announcementRead.createMany.mockResolvedValue({ count: 2 });
    await expect(service.markAllRead(7, NOW)).resolves.toEqual({
      ok: true,
      read: 2,
    });
    expect(prisma.announcementRead.createMany).toHaveBeenCalledWith({
      data: [
        { announcementId: 1, userId: 7 },
        { announcementId: 2, userId: 7 },
      ],
      skipDuplicates: true,
    });

    const empty = makeService();
    empty.prisma.announcement.findMany.mockResolvedValue([]);
    await expect(empty.service.markAllRead(7, NOW)).resolves.toEqual({
      ok: true,
      read: 0,
    });
    expect(empty.prisma.announcementRead.createMany).not.toHaveBeenCalled();
  });

  it('listAll: отдаёт readCount из _count', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findMany.mockResolvedValue([
      { id: 1, title: 'A', body: 'B', isActive: true, _count: { reads: 3 } },
    ]);
    const res = await service.listAll();
    expect(res).toEqual([
      { id: 1, title: 'A', body: 'B', isActive: true, readCount: 3 },
    ]);
  });

  it('create: чистит текст, принимает /path и https, ставит createdById', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.create.mockResolvedValue({ id: 10, title: 'Акция' });
    const res = await service.create(1, {
      title: '  Акция  ',
      body: '  Скидка на тариф  ',
      linkUrl: '/pricing',
    });
    expect(res).toMatchObject({ id: 10, readCount: 0 });
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const data = prisma.announcement.create.mock.calls[0][0].data as {
      startsAt?: Date;
      expiresAt?: Date | null;
    };
    expect(data).toMatchObject({
      title: 'Акция',
      body: 'Скидка на тариф',
      linkUrl: '/pricing',
      isActive: true,
      createdById: 1,
    });
    expect(data.startsAt).toBeInstanceOf(Date);
    expect(data.expiresAt).toBeNull();
  });

  it('create: отклоняет опасную ссылку, короткий текст и дату окончания раньше начала', async () => {
    const { service, prisma } = makeService();
    const base = { title: 'Новость', body: 'Текст новости' };
    await expect(
      service.create(1, { ...base, linkUrl: 'javascript:alert(1)' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(1, { ...base, linkUrl: '//evil.example' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(1, { title: ' a ', body: 'Текст новости' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(1, {
        ...base,
        startsAt: '2026-12-20T10:00:00Z',
        expiresAt: '2026-12-19T10:00:00Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.announcement.create).not.toHaveBeenCalled();
  });

  it('update: 404 для чужого id, иначе обновляет и отдаёт readCount', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findUnique.mockResolvedValue(null);
    await expect(
      service.update(99, { title: 'Новое имя' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    prisma.announcement.findUnique.mockResolvedValue({
      id: 5,
      startsAt: NOW,
      expiresAt: null,
    });
    prisma.announcement.update.mockResolvedValue({ id: 5, title: 'Новое имя' });
    prisma.announcementRead.count.mockResolvedValue(4);
    const res = await service.update(5, {
      title: ' Новое имя ',
      linkUrl: '',
      isActive: false,
    });
    expect(res).toMatchObject({ id: 5, readCount: 4 });
    expect(prisma.announcement.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { title: 'Новое имя', linkUrl: null, isActive: false },
    });
  });

  it('remove: 404 для несуществующего, иначе удаляет', async () => {
    const { service, prisma } = makeService();
    prisma.announcement.findUnique.mockResolvedValue(null);
    await expect(service.remove(99)).rejects.toBeInstanceOf(NotFoundException);
    prisma.announcement.findUnique.mockResolvedValue({ id: 5 });
    await expect(service.remove(5)).resolves.toEqual({ ok: true });
    expect(prisma.announcement.delete).toHaveBeenCalledWith({
      where: { id: 5 },
    });
  });
});
