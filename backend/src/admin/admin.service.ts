// backend/src/admin/admin.service.ts
// ⭐ №457/№461: админка — сводка, пользователи, ручная выдача/продление/отмена тарифа.
// Никаких паролей/токенов/телефонов наружу не отдаём.
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  GrantBase,
  GrantDurationUnit,
  GrantReason,
  PlanCode,
  Prisma,
  Subscription,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { BillingService, periodKey } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  PreviewTariffDto,
  SetTariffDto,
  TARIFF_CODES,
} from './dto/set-tariff.dto';
import {
  TariffDurationUnit,
  TariffReason,
  TariffState,
  canBaseExpire,
  computeNewPeriodEnd,
  defaultBase,
  diffMskDays,
  isActivePaidPlan,
  remainingDays,
} from './tariff-rules';

export const ADMIN_USERS_PAGE_SIZE = 20;

const PAID_PLANS: PlanCode[] = ['FOREMAN', 'TEAM'];
const ATTENTION_VALUES = [
  'expiring7',
  'expiring14',
  'expiring30',
  'expired',
  'noObjects',
  'inactive14',
  'inactive30',
] as const;
export type AttentionFilter = (typeof ATTENTION_VALUES)[number];

/** ⭐ №463: метрики лимитов в том же порядке, что и в отчёте «готовность к лимитам». */
export const LIMIT_METRICS = [
  'objects',
  'rows',
  'photos',
  'storageMb',
  'pdf',
  'writers',
  'viewers',
] as const;
export type LimitMetric = (typeof LIMIT_METRICS)[number];
export type LimitsFilter = 'all' | 'over' | 'near';

export interface AdminLimitsItem {
  userId: number;
  email: string | null;
  fullName: string;
  plan: {
    code: PlanCode;
    name: string;
    periodEnd: Date | null;
    grandfather: boolean;
    status: string;
  };
  usage: Record<LimitMetric, number>;
  limits: Record<LimitMetric, number | null>;
  over: LimitMetric[];
  near: LimitMetric[];
  maxPercent: number;
}

const LIMITS_CHUNK = 8;

function parseAttention(raw?: string): AttentionFilter | null {
  const value = (raw ?? '').trim();
  return (ATTENTION_VALUES as readonly string[]).includes(value)
    ? (value as AttentionFilter)
    : null;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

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
    private readonly billing: BillingService,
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

  /** ID пользователей, у которых была активность (фиксация/аудит/фото) после cutoff. */
  private async activeUserIdsSince(cutoff: Date): Promise<Set<number>> {
    const [fixes, audits, photos] = await Promise.all([
      this.prisma.materialFix.groupBy({
        by: ['userId'],
        where: { createdAt: { gte: cutoff }, userId: { not: null } },
      }),
      this.prisma.auditLog.groupBy({
        by: ['actorId'],
        where: { createdAt: { gte: cutoff } },
      }),
      this.prisma.materialPhoto.groupBy({
        by: ['createdById'],
        where: { createdAt: { gte: cutoff }, createdById: { not: null } },
      }),
    ]);
    const ids = new Set<number>();
    for (const row of fixes) if (row.userId != null) ids.add(row.userId);
    for (const row of audits) ids.add(row.actorId);
    for (const row of photos)
      if (row.createdById != null) ids.add(row.createdById);
    return ids;
  }

  /** Условие фильтра «Требует внимания». */
  private attentionWhere(
    filter: AttentionFilter,
    now: Date,
    active14: Set<number>,
    active30: Set<number>,
  ): Prisma.UserWhereInput {
    const paidSub = {
      grandfather: false,
      status: { not: 'CANCELED' as const },
      planCode: { in: PAID_PLANS },
    };
    switch (filter) {
      case 'expiring7':
        return {
          subscription: {
            ...paidSub,
            periodEnd: { gt: now, lte: addDays(now, 7) },
          },
        };
      case 'expiring14':
        return {
          subscription: {
            ...paidSub,
            periodEnd: { gt: now, lte: addDays(now, 14) },
          },
        };
      case 'expiring30':
        return {
          subscription: {
            ...paidSub,
            periodEnd: { gt: now, lte: addDays(now, 30) },
          },
        };
      case 'expired':
        return { subscription: { ...paidSub, periodEnd: { lte: now } } };
      case 'noObjects':
        return {
          objectAccesses: { none: { role: 'CUSTOMER', revokedAt: null } },
        };
      case 'inactive14':
        return { id: { notIn: [...active14] } };
      default:
        return { id: { notIn: [...active30] } };
    }
  }

  /** GET /admin/users?search=&page=&attention= — страница пользователей с тарифом и активностью. */
  async listUsers(
    params: { search?: string; page?: unknown; attention?: string } = {},
  ) {
    const now = new Date();
    const page = parsePage(params.page);
    const search = (params.search ?? '').trim();
    const attention = parseAttention(params.attention);

    const active14 = await this.activeUserIdsSince(addDays(now, -14));
    const active30 = await this.activeUserIdsSince(addDays(now, -30));

    const conditions: Prisma.UserWhereInput[] = [];
    if (search) {
      conditions.push({
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          { fullName: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (attention) {
      conditions.push(this.attentionWhere(attention, now, active14, active30));
    }
    const where: Prisma.UserWhereInput =
      conditions.length === 0
        ? {}
        : conditions.length === 1
          ? conditions[0]
          : { AND: conditions };

    const attentionCounts = await Promise.all(
      ATTENTION_VALUES.map(
        async (f) =>
          [
            f,
            await this.prisma.user.count({
              where: this.attentionWhere(f, now, active14, active30),
            }),
          ] as const,
      ),
    );
    const attentionMap = Object.fromEntries(attentionCounts) as Record<
      AttentionFilter,
      number
    >;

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

    const latestGrants = new Map<
      number,
      {
        planCode: PlanCode;
        reason: GrantReason | null;
        reasonNote: string | null;
      }
    >();
    if (ids.length > 0) {
      const grants = await this.prisma.subscriptionGrant.findMany({
        where: { userId: { in: ids } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          userId: true,
          planCode: true,
          reason: true,
          reasonNote: true,
        },
      });
      for (const grant of grants) {
        if (!latestGrants.has(grant.userId))
          latestGrants.set(grant.userId, grant);
      }
    }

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
      const grant = latestGrants.get(u.id);
      const planReason =
        planCode !== 'FREE' && grant && grant.planCode === planCode
          ? grant.reason
          : null;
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
          reason: planReason,
          reasonNote: planReason ? (grant?.reasonNote ?? null) : null,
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
      attention: attentionMap,
    };
  }

  /**
   * ⭐ №463: «готовность к лимитам» — факт/лимит по аккаунтам, которые что-то используют или
   * находятся на платном тарифе. Считается ТЕМИ ЖЕ функциями, что и продукт
   * (`BillingService.getUsage`, `resolveEffectivePlan`), поэтому отчёт не разъезжается с реальным
   * enforcement. Только агрегаты: ни паролей, ни токенов, ни телефонов.
   */
  async getLimitsOverview(
    params: { filter?: string } = {},
    now: Date = new Date(),
  ) {
    const filter: LimitsFilter =
      params.filter === 'over' || params.filter === 'near'
        ? params.filter
        : 'all';

    const [users, subs, plans, ownedRows] = await Promise.all([
      this.prisma.user.findMany({
        select: { id: true, email: true, fullName: true },
      }),
      this.prisma.subscription.findMany(),
      this.prisma.plan.findMany(),
      this.prisma.objectAccess.groupBy({
        by: ['userId'],
        where: {
          role: 'CUSTOMER',
          revokedAt: null,
          object: { isArchived: false },
        },
      }),
    ]);
    const freePlan = plans.find((p) => p.code === 'FREE');
    if (!freePlan) throw new NotFoundException('Тарифы не заполнены');
    const planByCode = new Map(plans.map((p) => [p.code, p]));
    const subByUser = new Map(subs.map((s) => [s.userId, s]));
    const owners = new Set(ownedRows.map((row) => row.userId));
    const currentPeriod = periodKey(now);

    const candidates = users
      .map((u) => {
        const sub = subByUser.get(u.id) ?? null;
        const planCode = resolveEffectivePlan(sub, now);
        const pdfUsed =
          sub && sub.pdfPeriod === currentPeriod ? sub.pdfUsed : 0;
        return { u, sub, planCode, pdfUsed };
      })
      .filter(
        ({ u, planCode, pdfUsed }) =>
          owners.has(u.id) || planCode !== 'FREE' || pdfUsed > 0,
      );

    const items: AdminLimitsItem[] = [];
    for (let i = 0; i < candidates.length; i += LIMITS_CHUNK) {
      const chunk = candidates.slice(i, i + LIMITS_CHUNK);
      const computed = await Promise.all(
        chunk.map(async ({ u, sub, planCode }) => {
          const plan = planByCode.get(planCode) ?? freePlan;
          const raw = await this.billing.getUsage(u.id, sub);
          const usage: Record<LimitMetric, number> = {
            objects: raw.objects,
            rows: raw.rows,
            photos: raw.photos,
            storageMb: raw.storageMb,
            pdf: raw.pdfUsed,
            writers: raw.writers,
            viewers: raw.viewers,
          };
          const limits: Record<LimitMetric, number | null> = {
            objects: plan.maxObjects,
            rows: plan.maxRows,
            photos: plan.maxPhotos,
            storageMb: plan.maxStorageMb,
            pdf: plan.maxPdfPerMonth,
            writers: plan.maxWriters,
            viewers: plan.maxViewers,
          };
          const over: LimitMetric[] = [];
          const near: LimitMetric[] = [];
          let maxPercent = 0;
          for (const metric of LIMIT_METRICS) {
            const limit = limits[metric];
            if (limit == null) continue;
            const used = usage[metric];
            const percent =
              limit > 0 ? Math.round((used / limit) * 100) : used > 0 ? 100 : 0;
            if (percent > maxPercent) maxPercent = percent;
            if (used > limit) over.push(metric);
            else if (percent >= 80) near.push(metric);
          }
          const item: AdminLimitsItem = {
            userId: u.id,
            email: u.email,
            fullName: u.fullName,
            plan: {
              code: planCode,
              name: plan.name,
              periodEnd: sub?.periodEnd ?? null,
              grandfather: Boolean(sub?.grandfather),
              status: sub?.status ?? 'ACTIVE',
            },
            usage,
            limits,
            over,
            near,
            maxPercent,
          };
          return item;
        }),
      );
      items.push(...computed);
    }

    items.sort((a, b) => {
      const aOver = a.over.length > 0 ? 0 : 1;
      const bOver = b.over.length > 0 ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      if (b.maxPercent !== a.maxPercent) return b.maxPercent - a.maxPercent;
      return (a.email ?? '').localeCompare(b.email ?? '');
    });

    const counts = {
      total: items.length,
      over: items.filter((item) => item.over.length > 0).length,
      near: items.filter(
        (item) => item.over.length === 0 && item.near.length > 0,
      ).length,
      ok: items.filter(
        (item) => item.over.length === 0 && item.near.length === 0,
      ).length,
    };
    const visible =
      filter === 'over'
        ? items.filter((item) => item.over.length > 0)
        : filter === 'near'
          ? items.filter(
              (item) => item.over.length === 0 && item.near.length > 0,
            )
          : items;

    return {
      mode: this.billing.mode,
      filter,
      now,
      counts,
      items: visible,
    };
  }

  /** Контекст пользователя для расчёта/выдачи тарифа. */
  private async getTariffContext(userId: number, now: Date) {
    const [user, sub, latestGrant] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true },
      }),
      this.prisma.subscription.findUnique({ where: { userId } }),
      this.prisma.subscriptionGrant.findFirst({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { planCode: true, reason: true, reasonNote: true },
      }),
    ]);
    if (!user) throw new NotFoundException('Пользователь не найден');
    const effectivePlan = resolveEffectivePlan(
      sub,
      now,
    ) as TariffState['effectivePlan'];
    const basisReason =
      latestGrant && latestGrant.planCode === effectivePlan
        ? (latestGrant.reason as TariffReason | null)
        : null;
    const state: TariffState = {
      effectivePlan,
      grandfather: Boolean(sub?.grandfather) && effectivePlan !== 'FREE',
      periodEnd: sub?.periodEnd ?? null,
      basisReason,
    };
    return { user, sub, latestGrant, state };
  }

  private buildTariffPlan(
    ctx: Awaited<ReturnType<AdminService['getTariffContext']>>,
    dto: PreviewTariffDto,
    now: Date,
  ) {
    return dto.code === 'FREE'
      ? this.buildFreePlan(ctx, dto, now)
      : this.buildPaidPlan(ctx, dto, now);
  }

  private buildFreePlan(
    ctx: Awaited<ReturnType<AdminService['getTariffContext']>>,
    dto: PreviewTariffDto,
    now: Date,
  ) {
    if (
      dto.reason !== undefined ||
      dto.duration !== undefined ||
      dto.durationUnit !== undefined ||
      dto.base !== undefined
    ) {
      throw new BadRequestException(
        'Для тарифа «Старт» (отмена) основание, срок и база не указываются',
      );
    }
    const note = (dto.reasonNote ?? '').trim();
    if (note.length < 3) {
      throw new BadRequestException(
        'Укажите причину отмены (минимум 3 символа)',
      );
    }
    if (note.length > 120) {
      throw new BadRequestException('Причина: не больше 120 символов');
    }
    const state = ctx.state;
    const activePaid = isActivePaidPlan(state, now);
    const grandfatherWillBeRemoved =
      state.grandfather && state.effectivePlan !== 'FREE';
    const remaining = remainingDays(state.periodEnd, now);
    const warnings: string[] = [];
    if (activePaid) {
      warnings.push(
        `Старт сейчас: сгорит ${remaining} дн. оплаченного тарифа ${state.effectivePlan}`,
      );
    }
    if (grandfatherWillBeRemoved) {
      warnings.push('Бессрочный тариф (grandfather) будет снят');
    }
    return {
      action: 'CANCEL' as const,
      code: 'FREE' as const,
      reason: null,
      reasonNote: note,
      duration: null,
      durationUnit: null,
      base: null,
      baseDate: null,
      newPeriodEnd: null,
      remainingDays: remaining,
      lostDays: activePaid ? remaining : 0,
      willShorten: activePaid,
      grandfatherWillBeRemoved,
      needsConfirm: activePaid || grandfatherWillBeRemoved,
      warnings,
    };
  }

  private buildPaidPlan(
    ctx: Awaited<ReturnType<AdminService['getTariffContext']>>,
    dto: PreviewTariffDto,
    now: Date,
  ) {
    const code = dto.code;
    const reason = dto.reason;
    if (!reason) throw new BadRequestException('Укажите основание выдачи');
    const unit: TariffDurationUnit = reason === 'SUPPORT' ? 'DAY' : 'MONTH';
    if (dto.durationUnit !== unit) {
      throw new BadRequestException(
        reason === 'SUPPORT'
          ? 'Для основания «Поддержка» срок указывается в днях'
          : 'Для этого основания срок указывается в месяцах',
      );
    }
    const duration = dto.duration;
    if (!duration || !Number.isInteger(duration)) {
      throw new BadRequestException('Укажите срок действия тарифа');
    }
    const maxDuration = reason === 'SUPPORT' ? 14 : 60;
    if (duration < 1 || duration > maxDuration) {
      throw new BadRequestException(
        reason === 'SUPPORT'
          ? 'Для «Поддержки» срок от 1 до 14 дней'
          : 'Срок: от 1 до 60 месяцев',
      );
    }
    const note = (dto.reasonNote ?? '').trim();
    if ((reason === 'PAYMENT' || reason === 'COMPENSATION') && !note) {
      throw new BadRequestException(
        reason === 'PAYMENT'
          ? 'Для основания «Оплата» укажите № платежа / договорённость'
          : 'Для основания «Компенсация» укажите, за что / кто согласовал',
      );
    }
    if (note.length > 120) {
      throw new BadRequestException('Комментарий: не больше 120 символов');
    }

    const state = ctx.state;
    const activePaid = isActivePaidPlan(state, now);
    const grandfatherWillBeRemoved =
      state.grandfather && state.effectivePlan !== 'FREE';
    const remaining = remainingDays(state.periodEnd, now);
    const defaultBaseValue = defaultBase(state, code, reason, now);
    const base = dto.base ?? defaultBaseValue;
    if (base === 'EXPIRE' && !canBaseExpire(state, code, now)) {
      throw new BadRequestException(
        'Продление от даты окончания недоступно — выберите «от сегодня»',
      );
    }
    const baseDate = base === 'EXPIRE' ? (state.periodEnd as Date) : now;
    const newPeriodEnd = computeNewPeriodEnd(baseDate, duration, unit);
    const willShorten =
      activePaid &&
      state.periodEnd != null &&
      newPeriodEnd.getTime() < state.periodEnd.getTime();
    const lostDays =
      willShorten && state.periodEnd
        ? Math.max(1, diffMskDays(newPeriodEnd, state.periodEnd))
        : 0;

    const warnings: string[] = [];
    if (grandfatherWillBeRemoved) {
      warnings.push('Бессрочный тариф (grandfather) будет снят');
    }
    if (activePaid && code !== state.effectivePlan) {
      warnings.push(
        `Смена тарифа: остаток ${remaining} дн. тарифа ${state.effectivePlan} не переносится`,
      );
    }
    if (willShorten) {
      warnings.push(
        `Срок уменьшится на ${lostDays} дн. — потребуется подтверждение`,
      );
    } else if (base === 'NOW' && activePaid && code === state.effectivePlan) {
      warnings.push(
        `База «от сегодня»: остаток ${remaining} дн. не учитывается`,
      );
    }
    if (reason === 'PILOT' && duration > 2) {
      warnings.push('Для пилота срок больше 2 месяцев — проверьте');
    }

    return {
      action: 'GRANT' as const,
      code,
      reason,
      reasonNote: note || null,
      duration,
      durationUnit: unit as GrantDurationUnit,
      base: base as GrantBase,
      baseDate,
      newPeriodEnd,
      remainingDays: remaining,
      lostDays,
      willShorten,
      grandfatherWillBeRemoved,
      needsConfirm: willShorten || grandfatherWillBeRemoved,
      warnings,
    };
  }

  private tariffPayloadHash(userId: number, dto: SetTariffDto): string {
    const canonical = JSON.stringify({
      userId,
      code: dto.code,
      reasonNote: (dto.reasonNote ?? '').trim() || null,
      duration: dto.duration ?? null,
      durationUnit: dto.durationUnit ?? null,
      reason: dto.reason ?? null,
      base: dto.base ?? null,
    });
    return createHash('sha256').update(canonical).digest('hex');
  }

  private async tariffResponse(
    ctx: Awaited<ReturnType<AdminService['getTariffContext']>>,
    grant: {
      planCode: PlanCode;
      reason: GrantReason | null;
      duration: number | null;
      durationUnit: GrantDurationUnit | null;
      base: GrantBase | null;
      newPeriodEnd: Date | null;
    },
    idempotent: boolean,
  ) {
    const plan = await this.prisma.plan.findUnique({
      where: { code: grant.planCode },
      select: { name: true },
    });
    return {
      userId: ctx.user.id,
      email: ctx.user.email,
      action: grant.planCode === 'FREE' ? 'CANCEL' : 'GRANT',
      plan: {
        code: grant.planCode,
        name: plan?.name ?? grant.planCode,
        periodEnd: grant.newPeriodEnd,
        grandfather: false,
        status: 'ACTIVE' as const,
        reason: grant.reason,
      },
      reason: grant.reason,
      duration: grant.duration,
      durationUnit: grant.durationUnit,
      base: grant.base,
      message:
        grant.planCode === 'FREE'
          ? 'Тариф сброшен на «Старт»'
          : 'Тариф обновлён',
      ...(idempotent ? { idempotent: true } : {}),
    };
  }

  /** POST /admin/users/:id/tariff/preview — предпросмотр «было → станет» без записи. */
  async previewTariff(
    userId: number,
    dto: PreviewTariffDto,
    now: Date = new Date(),
  ) {
    const ctx = await this.getTariffContext(userId, now);
    const plan = this.buildTariffPlan(ctx, dto, now);
    const canExpire =
      dto.code !== 'FREE' && canBaseExpire(ctx.state, dto.code, now);
    const defaultBaseValue =
      dto.code !== 'FREE' && dto.reason
        ? defaultBase(ctx.state, dto.code, dto.reason, now)
        : null;
    return {
      userId: ctx.user.id,
      current: {
        code: ctx.state.effectivePlan,
        periodEnd: ctx.state.periodEnd,
        grandfather: ctx.state.grandfather,
        basisReason: ctx.state.basisReason,
      },
      canExpire,
      defaultBase: defaultBaseValue,
      ...plan,
    };
  }

  /** POST /admin/users/:id/tariff — ручная выдача/продление/отмена тарифа. */
  async setUserTariff(
    userId: number,
    dto: SetTariffDto,
    actorUserId: number,
    now: Date = new Date(),
    options: { source?: 'MANUAL' | 'PAYMENT' } = {},
  ) {
    const ctx = await this.getTariffContext(userId, now);
    const plan = this.buildTariffPlan(ctx, dto, now);
    const payloadHash = this.tariffPayloadHash(userId, dto);

    const existingGrant = await this.prisma.subscriptionGrant.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existingGrant) {
      if (existingGrant.payloadHash !== payloadHash) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'IDEMPOTENCY_MISMATCH',
          message: 'Ключ идемпотентности уже использован с другими параметрами',
        });
      }
      return this.tariffResponse(ctx, existingGrant, true);
    }

    if (plan.needsConfirm) {
      const confirmTarget = (ctx.user.email ?? String(ctx.user.id))
        .trim()
        .toLowerCase();
      const confirmed =
        dto.allowShorten === true &&
        (dto.confirmEmail ?? '').trim().toLowerCase() === confirmTarget;
      if (!confirmed) {
        const grandfatherOnly =
          plan.grandfatherWillBeRemoved && !plan.willShorten;
        const code =
          plan.action === 'CANCEL'
            ? 'CANCEL_CONFIRM_REQUIRED'
            : grandfatherOnly
              ? 'GRANDFATHER_REMOVAL'
              : 'SHORTEN_REQUIRED';
        const message =
          plan.action === 'CANCEL'
            ? `Старт сейчас: сгорит ${plan.lostDays} дн. — введите email пользователя для подтверждения`
            : grandfatherOnly
              ? 'Бессрочный тариф (grandfather) будет снят — введите email пользователя для подтверждения'
              : `Срок уменьшится на ${plan.lostDays} дн. — введите email пользователя для подтверждения`;
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code,
          message,
          lostDays: plan.lostDays,
          currentPeriodEnd: ctx.state.periodEnd,
          newPeriodEnd: plan.newPeriodEnd,
          requiresEmailConfirm: true,
        });
      }
    }

    const existing = ctx.sub;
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
      planCode: plan.code,
      status: 'ACTIVE' as const,
      source: options.source ?? ('MANUAL' as const),
      periodEnd: plan.newPeriodEnd,
      grandfather: false,
    };
    const grantData = {
      userId,
      planCode: plan.code,
      duration: plan.duration,
      durationUnit: plan.durationUnit,
      reason: plan.reason,
      reasonNote: plan.reasonNote,
      base: plan.base,
      previousPlanCode: existing?.planCode ?? null,
      previousPeriodEnd: existing?.periodEnd ?? null,
      newPeriodEnd: plan.newPeriodEnd,
      idempotencyKey: dto.idempotencyKey,
      payloadHash,
      createdById: actorUserId,
    };

    let created: {
      grant: Awaited<ReturnType<PrismaService['subscriptionGrant']['create']>>;
      sub: Subscription;
    };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const grant = await tx.subscriptionGrant.create({ data: grantData });
        const sub = await tx.subscription.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
        });
        return { grant, sub };
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'P2002') {
        const again = await this.prisma.subscriptionGrant.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (again && again.payloadHash === payloadHash) {
          return this.tariffResponse(ctx, again, true);
        }
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'IDEMPOTENCY_MISMATCH',
          message: 'Ключ идемпотентности уже использован с другими параметрами',
        });
      }
      throw error;
    }

    await this.audit.log(
      actorUserId,
      'subscription',
      userId,
      plan.action === 'CANCEL' ? 'tariff_cancel' : 'tariff_change',
      before,
      {
        ...data,
        action: plan.action,
        reason: plan.reason,
        reasonNote: plan.reasonNote,
        duration: plan.duration,
        durationUnit: plan.durationUnit,
        base: plan.base,
        baseDate: plan.baseDate,
        newPeriodEnd: plan.newPeriodEnd,
        lostDays: plan.lostDays,
        burnedDays: plan.action === 'CANCEL' ? plan.lostDays : undefined,
        idempotencyKey: dto.idempotencyKey,
        email: ctx.user.email,
      },
    );

    const result = await this.tariffResponse(ctx, created.grant, false);
    return {
      ...result,
      plan: { ...result.plan, status: created.sub.status },
    };
  }
}
