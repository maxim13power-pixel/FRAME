// backend/src/admin/admin-limits.spec.ts
// ⭐ №463: «готовность к лимитам» — факт/лимит по аккаунтам, фильтры over/near, истёкший
// тариф считается по FREE, PDF — только в текущем месяце, лишних ПДн в ответе нет.
import { AdminService } from './admin.service';
import type { AuditService } from '../audit/audit.service';
import type { BillingService } from '../billing/billing.service';
import type { PrismaService } from '../prisma/prisma.service';

const NOW = new Date('2026-12-19T12:00:00Z'); // МСК 15:00, период 2026-12

const PLANS = [
  {
    code: 'FREE',
    name: 'Старт',
    maxObjects: 1,
    maxRows: 150,
    maxPhotos: 5,
    maxStorageMb: null,
    maxPdfPerMonth: 3,
    maxWriters: 0,
    maxViewers: 1,
  },
  {
    code: 'FOREMAN',
    name: 'Прораб',
    maxObjects: 3,
    maxRows: 1500,
    maxPhotos: null,
    maxStorageMb: 3072,
    maxPdfPerMonth: 30,
    maxWriters: 3,
    maxViewers: 5,
  },
  {
    code: 'TEAM',
    name: 'Бригада',
    maxObjects: 10,
    maxRows: 10_000,
    maxPhotos: null,
    maxStorageMb: 20_480,
    maxPdfPerMonth: 150,
    maxWriters: 10,
    maxViewers: 30,
  },
];

const usageOf = (over: Partial<Record<string, number>> = {}) => ({
  objects: 0,
  rows: 0,
  photos: 0,
  storageMb: 0,
  writers: 0,
  viewers: 0,
  pdfUsed: 0,
  ...over,
});

const makeService = (
  users: Array<{ id: number; email: string | null; fullName: string }>,
  subs: Array<Record<string, unknown>>,
  owners: number[],
  usages: Record<number, ReturnType<typeof usageOf>>,
  mode: 'off' | 'shadow' | 'on' = 'off',
) => {
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue(users) },
    subscription: { findMany: jest.fn().mockResolvedValue(subs) },
    plan: { findMany: jest.fn().mockResolvedValue(PLANS) },
    objectAccess: {
      groupBy: jest
        .fn()
        .mockResolvedValue(owners.map((userId) => ({ userId }))),
    },
  };
  const audit = { log: jest.fn() };
  const billing = {
    mode,
    getUsage: jest.fn((userId: number) =>
      Promise.resolve(usages[userId] ?? usageOf()),
    ),
  };
  const service = new AdminService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    billing as unknown as BillingService,
  );
  return { service, billing, prisma };
};

const sub = (over: Record<string, unknown> = {}) => ({
  userId: 1,
  planCode: 'FREE',
  status: 'ACTIVE',
  source: 'MANUAL',
  periodEnd: null,
  grandfather: false,
  pdfUsed: 0,
  pdfPeriod: null,
  ...over,
});

describe('AdminService.getLimitsOverview (№463)', () => {
  it('превышение лимита FREE попадает в over, maxPercent > 100, сортировка сверху', async () => {
    const { service } = makeService(
      [
        { id: 1, email: 'over@local.test', fullName: 'Перебор' },
        { id: 2, email: 'ok@local.test', fullName: 'Норма' },
      ],
      [sub({ userId: 1 }), sub({ userId: 2 })],
      [1, 2],
      {
        1: usageOf({ objects: 1, rows: 160 }),
        2: usageOf({ objects: 1, rows: 10 }),
      },
    );

    const res = await service.getLimitsOverview({}, NOW);

    expect(res.counts).toEqual({ total: 2, over: 1, near: 1, ok: 0 });
    expect(res.items[0].email).toBe('over@local.test');
    expect(res.items[0].over).toEqual(['rows']);
    expect(res.items[0].maxPercent).toBe(107);
    expect(res.items[0].limits.rows).toBe(150);
    expect(res.items[0].usage.rows).toBe(160);
  });

  it('≥80% без превышения — near; фильтр near показывает только их', async () => {
    const { service } = makeService(
      [
        { id: 1, email: 'a@local.test', fullName: 'Почти' },
        { id: 2, email: 'b@local.test', fullName: 'Полный' },
      ],
      [sub({ userId: 1 }), sub({ userId: 2 })],
      [1, 2],
      {
        1: usageOf({ rows: 130 }),
        2: usageOf({ objects: 1, rows: 151 }),
      },
    );

    const res = await service.getLimitsOverview({ filter: 'near' }, NOW);

    expect(res.counts).toEqual({ total: 2, over: 1, near: 1, ok: 0 });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].email).toBe('a@local.test');
    expect(res.items[0].over).toEqual([]);
    expect(res.items[0].near).toContain('rows');
    expect(res.items[0].maxPercent).toBe(87);
  });

  it('фильтр over отдаёт только превысивших', async () => {
    const { service } = makeService(
      [
        { id: 1, email: 'a@local.test', fullName: 'Почти' },
        { id: 2, email: 'b@local.test', fullName: 'Полный' },
      ],
      [sub({ userId: 1 }), sub({ userId: 2 })],
      [1, 2],
      {
        1: usageOf({ rows: 130 }),
        2: usageOf({ objects: 2, rows: 10 }),
      },
    );

    const res = await service.getLimitsOverview({ filter: 'over' }, NOW);

    expect(res.items).toHaveLength(1);
    expect(res.items[0].email).toBe('b@local.test');
    expect(res.items[0].over).toEqual(['objects']);
  });

  it('истёкший платный тариф считается по лимитам FREE', async () => {
    const { service } = makeService(
      [{ id: 1, email: 'old@local.test', fullName: 'Истёкший' }],
      [
        sub({
          userId: 1,
          planCode: 'FOREMAN',
          periodEnd: new Date('2026-12-01T00:00:00Z'),
        }),
      ],
      [1],
      { 1: usageOf({ objects: 1, rows: 160 }) },
    );

    const res = await service.getLimitsOverview({}, NOW);

    expect(res.items[0].plan.code).toBe('FREE');
    expect(res.items[0].limits.rows).toBe(150);
    expect(res.items[0].over).toEqual(['rows']);
  });

  it('активный платный тариф даёт свои лимиты и проходит без over', async () => {
    const { service } = makeService(
      [{ id: 1, email: 'paid@local.test', fullName: 'Оплатил' }],
      [
        sub({
          userId: 1,
          planCode: 'FOREMAN',
          periodEnd: new Date('2027-01-31T20:59:59Z'),
        }),
      ],
      [1],
      { 1: usageOf({ objects: 2, rows: 160, storageMb: 3000 }) },
    );

    const res = await service.getLimitsOverview({}, NOW);

    expect(res.items[0].plan.code).toBe('FOREMAN');
    expect(res.items[0].limits.rows).toBe(1500);
    expect(res.items[0].limits.photos).toBeNull();
    expect(res.items[0].over).toEqual([]);
    expect(res.items[0].near).toContain('storageMb');
    expect(res.items[0].maxPercent).toBe(98); // 3000/3072 МБ
  });

  it('PDF-экспорты считаются только в текущем периоде (МСК)', async () => {
    const { service } = makeService(
      [
        { id: 1, email: 'cur@local.test', fullName: 'Текущий' },
        { id: 2, email: 'prev@local.test', fullName: 'Прошлый' },
      ],
      [
        sub({ userId: 1, pdfUsed: 3, pdfPeriod: '2026-12' }),
        sub({ userId: 2, pdfUsed: 9, pdfPeriod: '2026-11' }),
      ],
      [2],
      { 1: usageOf({ pdfUsed: 3 }), 2: usageOf({}) },
    );

    const res = await service.getLimitsOverview({}, NOW);

    const cur = res.items.find((i) => i.email === 'cur@local.test');
    const prev = res.items.find((i) => i.email === 'prev@local.test');
    expect(cur?.usage.pdf).toBe(3);
    expect(cur?.over).toEqual([]);
    expect(cur?.near).toContain('pdf'); // 3 из 3 = 100%, но не превышено
    expect(prev?.usage.pdf).toBe(0);
  });

  it('пользователи без объектов, без платного тарифа и без PDF в отчёт не попадают', async () => {
    const { service, billing } = makeService(
      [
        { id: 1, email: 'empty@local.test', fullName: 'Пустой' },
        { id: 2, email: 'owner@local.test', fullName: 'Владелец' },
      ],
      [sub({ userId: 1 })],
      [2],
      { 2: usageOf({ objects: 1 }) },
    );

    const res = await service.getLimitsOverview({}, NOW);

    expect(res.items).toHaveLength(1);
    expect(res.items[0].email).toBe('owner@local.test');
    expect(billing.getUsage).toHaveBeenCalledTimes(1);
  });

  it('в ответе нет паролей/токенов/телефонов, только агрегаты; mode пробрасывается', async () => {
    const { service } = makeService(
      [{ id: 1, email: 'u@local.test', fullName: 'Юзер' }],
      [sub({ userId: 1 })],
      [1],
      { 1: usageOf({ objects: 1 }) },
      'shadow',
    );

    const res = await service.getLimitsOverview({}, NOW);
    const item = res.items[0];

    expect(res.mode).toBe('shadow');
    expect(Object.keys(item).sort()).toEqual(
      [
        'email',
        'fullName',
        'limits',
        'maxPercent',
        'near',
        'over',
        'plan',
        'usage',
        'userId',
      ].sort(),
    );
    const serialized = JSON.stringify(res);
    expect(serialized).not.toMatch(/password|token|phone/i);
  });
});
