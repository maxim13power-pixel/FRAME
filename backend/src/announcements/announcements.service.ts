// backend/src/announcements/announcements.service.ts
// ⭐ №460: объявления (колокольчик на Главной) + прочтения пользователями + CRUD для админки.
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/announcement.dto';

const PUBLIC_LIMIT = 20;

/** Ссылка: пусто → null; внутренний путь /... или http(s)://; остальное запрещено. */
export function normalizeAnnouncementLink(
  raw: string | null | undefined,
): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.protocol === 'http:' || url.protocol === 'https:')
        return url.toString();
    } catch {
      // ниже — ошибка
    }
  }
  throw new BadRequestException(
    'Ссылка: внутренний путь (/...) или http(s)://',
  );
}

function parseDateOrThrow(
  raw: string | null | undefined,
  field: string,
): Date | null {
  if (raw == null || raw === '') return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Некорректная дата: ${field}`);
  }
  return date;
}

function cleanText(
  raw: string,
  field: string,
  min: number,
  max: number,
): string {
  const value = raw.trim();
  if (value.length < min || value.length > max) {
    throw new BadRequestException(
      `${field}: длина от ${min} до ${max} символов`,
    );
  }
  return value;
}

function assertDates(startsAt: Date, expiresAt: Date | null) {
  if (expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
    throw new BadRequestException(
      'Дата окончания должна быть позже даты начала',
    );
  }
}

const publicWhere = (now: Date) => ({
  isActive: true,
  startsAt: { lte: now },
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

@Injectable()
export class AnnouncementsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Активные объявления для пользователя + счётчик непрочитанных. */
  async listActiveForUser(userId: number, now: Date = new Date()) {
    const items = await this.prisma.announcement.findMany({
      where: publicWhere(now),
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      take: PUBLIC_LIMIT,
      select: {
        id: true,
        title: true,
        body: true,
        linkUrl: true,
        startsAt: true,
        expiresAt: true,
      },
    });
    const ids = items.map((item) => item.id);
    const reads = ids.length
      ? await this.prisma.announcementRead.findMany({
          where: { userId, announcementId: { in: ids } },
          select: { announcementId: true },
        })
      : [];
    const readIds = new Set(reads.map((r) => r.announcementId));
    const mapped = items.map((item) => ({
      ...item,
      read: readIds.has(item.id),
    }));
    return {
      items: mapped,
      unread: mapped.filter((item) => !item.read).length,
    };
  }

  /** Отметить одно объявление прочитанным (идемпотентно). */
  async markRead(userId: number, announcementId: number) {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id: announcementId },
      select: { id: true },
    });
    if (!announcement) throw new NotFoundException('Объявление не найдено');
    await this.prisma.announcementRead.upsert({
      where: { announcementId_userId: { announcementId, userId } },
      create: { announcementId, userId },
      update: {},
    });
    return { ok: true };
  }

  /** Отметить все активные объявления прочитанными. */
  async markAllRead(userId: number, now: Date = new Date()) {
    const active = await this.prisma.announcement.findMany({
      where: publicWhere(now),
      select: { id: true },
    });
    if (active.length === 0) return { ok: true, read: 0 };
    const result = await this.prisma.announcementRead.createMany({
      data: active.map((a) => ({ announcementId: a.id, userId })),
      skipDuplicates: true,
    });
    return { ok: true, read: result.count };
  }

  /** Список для админки (включая выключенные и истёкшие) + число прочтений. */
  async listAll() {
    const rows = await this.prisma.announcement.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { _count: { select: { reads: true } } },
    });
    return rows.map(({ _count, ...row }) => ({
      ...row,
      readCount: _count.reads,
    }));
  }

  async create(actorUserId: number, dto: CreateAnnouncementDto) {
    const title = cleanText(dto.title, 'Заголовок', 3, 120);
    const body = cleanText(dto.body, 'Текст', 3, 2000);
    const linkUrl = normalizeAnnouncementLink(dto.linkUrl);
    const startsAt = parseDateOrThrow(dto.startsAt, 'startsAt') ?? new Date();
    const expiresAt = parseDateOrThrow(dto.expiresAt, 'expiresAt');
    assertDates(startsAt, expiresAt);
    const row = await this.prisma.announcement.create({
      data: {
        title,
        body,
        linkUrl,
        startsAt,
        expiresAt,
        isActive: dto.isActive ?? true,
        createdById: actorUserId,
      },
    });
    return { ...row, readCount: 0 };
  }

  async update(id: number, dto: UpdateAnnouncementDto) {
    const existing = await this.prisma.announcement.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Объявление не найдено');

    const data: {
      title?: string;
      body?: string;
      linkUrl?: string | null;
      startsAt?: Date;
      expiresAt?: Date | null;
      isActive?: boolean;
    } = {};

    if (dto.title !== undefined)
      data.title = cleanText(dto.title, 'Заголовок', 3, 120);
    if (dto.body !== undefined)
      data.body = cleanText(dto.body, 'Текст', 3, 2000);
    if (dto.linkUrl !== undefined)
      data.linkUrl = normalizeAnnouncementLink(dto.linkUrl);
    if (dto.startsAt !== undefined) {
      data.startsAt =
        parseDateOrThrow(dto.startsAt, 'startsAt') ?? existing.startsAt;
    }
    if (dto.expiresAt !== undefined)
      data.expiresAt = parseDateOrThrow(dto.expiresAt, 'expiresAt');
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    const nextStartsAt = data.startsAt ?? existing.startsAt;
    const nextExpiresAt =
      data.expiresAt !== undefined ? data.expiresAt : existing.expiresAt;
    assertDates(nextStartsAt, nextExpiresAt);

    const row = await this.prisma.announcement.update({ where: { id }, data });
    const readCount = await this.prisma.announcementRead.count({
      where: { announcementId: id },
    });
    return { ...row, readCount };
  }

  async remove(id: number) {
    const existing = await this.prisma.announcement.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Объявление не найдено');
    await this.prisma.announcement.delete({ where: { id } });
    return { ok: true };
  }
}
