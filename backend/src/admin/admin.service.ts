// backend/src/admin/admin.service.ts
// ⭐ №457: админка MVP — сводка, список пользователей, ручная выдача тарифа.
// Никаких паролей/токенов/телефонов наружу не отдаём.
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanCode, Prisma, Subscription } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { TARIFF_CODES } from './dto/set-tariff.dto';

export const ADMIN_USERS_PAGE_SIZE = 20;

type SubForResolve = Pick<
  Subscription,
  'planCode' | 'status' | 'periodEnd' | 'grandfather'
>;

/**
 * Действующий тариф строки подписки — те же правила, что в BillingService.resolvePlanCode:
 * grandfather — навсегда; истёкший срок или CANCELED — FREE.
 */
export function resolveEffectivePlan(
  sub: SubForResolve | null | undefined,
  now: Date,
): PlanCode {
  if (!sub) return 'FREE';
  if (sub.grandfather) return sub.planCode;
  if (sub.periodEnd && sub.periodEnd.getTime() < now.getTime()) return 'FREE';
  if (sub.status === 'CANCELED') return 'FREE';
  return sub.planCode;
}

function parsePage(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return Math.min(Math.trunc(raw), 10_000);
  }
  if (typeof raw !== 'string') return 1;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return 1;
  return Math.min(Math.trunc(value), 10_000);
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** GET /admin/stats — счётчики продукта и распределение действующих тарифов. */
  async getStats(now: Date = new Date()) {
    const since7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      usersTotal,
      usersNew7d,
      usersNew30d,
      objects,
      projects,
      materials,
      fixations,
      photos,
      subscriptions,
      plans,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: since7d } } }),
      this.prisma.user.count({ where: { createdAt: { gte: since30d } } }),
      this.prisma.object.count(),
      this.prisma.project.count(),
      this.prisma.material.count(),
      this.prisma.materialFix.count(),
      this.prisma.materialPhoto.count(),
      this.prisma.subscription.findMany({
        select: {
          planCode: true,
          status: true,
          periodEnd: true,
          grandfather: true,
        },
      }),
      this.prisma.plan.findMany({ select: { code: true, name: true } }),
    ]);

    const planNames = new Map<string, string>(
      plans.map((p) => [p.code, p.name]),
    );
    const counts: Record<PlanCode, number> = { FREE: 0, FOREMAN: 0, TEAM: 0 };
    // Пользователи без строки подписки фактически на Free.
    counts.FREE = Math.max(0, usersTotal - subscriptions.length);
    for (const sub of subscriptions) {
      counts[resolveEffectivePlan(sub, now)] += 1;
    }

    return {
      users: { total: usersTotal, new7d: usersNew7d, new30d: usersNew30d },
      objects,
      projects,
      materials,
      fixations,
      photos,
      subscriptions: {
        byPlan: TARIFF_CODES.map((code) => ({
          code,
          name: planNames.get(code) ?? code,
          count: counts[code],
        })),
      },
    };
  }

  /** GET /admin/users?search=&page= — страница пользователей с тарифом и активностью. */
  async listUsers(params: { search?: string; page?: unknown } = {}) {
    const now = new Date();
    const page = parsePage(params.page);
    const search = (params.search ?? '').trim();

    const where: Prisma.UserWhereInput = search
      ? {
          OR: [
            { email: { contains: search, mode: 'insensitive' } },
            { fullName: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};

    const [total, users, plans] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * ADMIN_USERS_PAGE_SIZE,
        take: ADMIN_USERS_PAGE_SIZE,
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          createdAt: true,
          subscription: {
            select: {
              planCode: true,
              status: true,
              source: true,
              periodEnd: true,
              grandfather: true,
            },
          },
        },
      }),
      this.prisma.plan.findMany({ select: { code: true, name: true } }),
    ]);

    const planNames = new Map<string, string>(
      plans.map((p) => [p.code, p.name]),
    );
    const ids = users.map((u) => u.id);

    const objectsByUser = new Map<number, number>();
    const lastActivity = new Map<number, Date>();

    if (ids.length > 0) {
      const [accesses, fixes, audits, photos] = await Promise.all([
        this.prisma.objectAccess.findMany({
          where: { userId: { in: ids }, role: 'CUSTOMER', revokedAt: null },
          select: { userId: true, objectId: true },
          distinct: ['userId', 'objectId'],
        }),
        this.prisma.materialFix.groupBy({
          by: ['userId'],
          where: { userId: { in: ids } },
          _max: { createdAt: true },
        }),
        this.prisma.auditLog.groupBy({
          by: ['actorId'],
          where: { actorId: { in: ids } },
          _max: { createdAt: true },
        }),
        this.prisma.materialPhoto.groupBy({
          by: ['createdById'],
          where: { createdById: { in: ids } },
          _max: { createdAt: true },
        }),
      ]);

      for (const access of accesses) {
        objectsByUser.set(
          access.userId,
          (objectsByUser.get(access.userId) ?? 0) + 1,
        );
      }
      const bump = (
        id: number | null | undefined,
        at: Date | null | undefined,
      ) => {
        if (id == null || !at) return;
        const prev = lastActivity.get(id);
        if (!prev || at.getTime() > prev.getTime()) lastActivity.set(id, at);
      };
      for (const row of fixes) bump(row.userId, row._max.createdAt);
      for (const row of audits) bump(row.actorId, row._max.createdAt);
      for (const row of photos) bump(row.createdById, row._max.createdAt);
    }

    const items = users.map((u) => {
      const sub = u.subscription;
      const planCode = resolveEffectivePlan(sub, now);
      return {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        createdAt: u.createdAt,
        plan: {
          code: planCode,
          name: planNames.get(planCode) ?? planCode,
          periodEnd: sub?.periodEnd ?? null,
          grandfather: sub?.grandfather ?? false,
          status: sub?.status ?? 'ACTIVE',
        },
        objectsCount: objectsByUser.get(u.id) ?? 0,
        lastActivity: lastActivity.get(u.id) ?? null,
      };
    });

    return {
      items,
      total,
      page,
      pageSize: ADMIN_USERS_PAGE_SIZE,
      totalPages: Math.max(1, Math.ceil(total / ADMIN_USERS_PAGE_SIZE)),
    };
  }

  /** POST /admin/users/:id/tariff — ручная выдача плана + запись в AuditLog. */
  async setUserTariff(
    userId: number,
    dto: { code: PlanCode; months?: number },
    actorUserId: number,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) {
      throw new NotFoundException('Пользователь не найден');
    }

    const code = dto.code;
    const months = dto.months;
    if (code !== 'FREE') {
      if (!months || !Number.isInteger(months) || months < 1 || months > 60) {
        throw new BadRequestException(
          'Укажите срок действия тарифа: от 1 до 60 месяцев',
        );
      }
    }

    let periodEnd: Date | null = null;
    if (code !== 'FREE') {
      const end = new Date();
      end.setMonth(end.getMonth() + (months as number));
      periodEnd = end;
    }

    const existing = await this.prisma.subscription.findUnique({
      where: { userId },
    });
    const before = existing
      ? {
          planCode: existing.planCode,
          status: existing.status,
          source: existing.source,
          periodEnd: existing.periodEnd,
          grandfather: existing.grandfather,
        }
      : null;

    const data = {
      planCode: code,
      status: 'ACTIVE' as const,
      source: 'MANUAL' as const,
      periodEnd,
      grandfather: false,
    };

    const subscription = await this.prisma.subscription.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });

    const plan = await this.prisma.plan.findUnique({
      where: { code },
      select: { name: true },
    });

    await this.audit.log(
      actorUserId,
      'subscription',
      userId,
      'tariff_change',
      before,
      {
        ...data,
        months: code === 'FREE' ? null : (months ?? null),
        email: user.email,
      },
    );

    return {
      userId: user.id,
      email: user.email,
      plan: {
        code,
        name: plan?.name ?? code,
        periodEnd,
        grandfather: false,
        status: subscription.status,
      },
      message: 'Тариф обновлён',
    };
  }
}
