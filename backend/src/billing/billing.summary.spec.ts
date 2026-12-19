// backend/src/billing/billing.summary.spec.ts
// ⭐ №462: лёгкая сводка тарифа для чипа и публичные тарифы для «Настроек».
import { BillingService } from './billing.service';

const NOW = new Date('2026-12-19T09:00:00Z');

const planRow = (over: Record<string, unknown> = {}) => ({
  code: 'FREE',
  name: 'Старт',
  priceMonthly: 0,
  maxObjects: 1,
  maxRows: 150,
  maxPhotos: 5,
  maxStorageMb: null,
  maxPdfPerMonth: 3,
  maxExportRows: 150,
  maxWriters: 0,
  maxViewers: 1,
  historyMonths: 3,
  isPublic: true,
  sortOrder: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const makeService = () => {
  const prisma = {
    subscription: { findUnique: jest.fn() },
    plan: { findUnique: jest.fn(), findMany: jest.fn() },
  };
  const service = new BillingService(
    prisma as unknown as import('../prisma/prisma.service').PrismaService,
  );
  return { service, prisma };
};

// ⭐ №464: признаки онлайн-оплаты в сводке зависят от env — в тестах фиксируем «выключено»
beforeEach(() => {
  delete process.env.PAYMENTS_ENABLED;
  delete process.env.PAYMENTS_PROVIDER;
  delete process.env.PAYMENTS_ALLOW_MOCK;
  delete process.env.NODE_ENV;
});

describe('BillingService.getSummary (№462)', () => {
  it('нет подписки → Старт, без срока и grandfather', async () => {
    const { service, prisma } = makeService();
    prisma.subscription.findUnique.mockResolvedValue(null);
    prisma.plan.findUnique.mockResolvedValue(planRow());
    const res = await service.getSummary(7, NOW);
    expect(res).toEqual({
      code: 'FREE',
      name: 'Старт',
      periodEnd: null,
      grandfather: false,
      status: 'ACTIVE',
      source: 'MANUAL',
      paymentsEnabled: false,
      paymentProvider: 'mock',
    });
  });

  it('активный оплаченный тариф → код/срок/статус/источник', async () => {
    const { service, prisma } = makeService();
    const periodEnd = new Date('2027-02-28T20:59:59.999Z');
    prisma.subscription.findUnique.mockResolvedValue({
      planCode: 'FOREMAN',
      status: 'ACTIVE',
      source: 'PAYMENT',
      periodEnd,
      grandfather: false,
    });
    prisma.plan.findUnique.mockResolvedValue(
      planRow({ code: 'FOREMAN', name: 'Прораб', priceMonthly: 499 }),
    );
    const res = await service.getSummary(7, NOW);
    expect(res).toEqual({
      code: 'FOREMAN',
      name: 'Прораб',
      periodEnd,
      grandfather: false,
      status: 'ACTIVE',
      source: 'PAYMENT',
      paymentsEnabled: false,
      paymentProvider: 'mock',
    });
  });

  it('истёкший срок → эффективный Старт, старый periodEnd не показываем', async () => {
    const { service, prisma } = makeService();
    prisma.subscription.findUnique.mockResolvedValue({
      planCode: 'FOREMAN',
      status: 'ACTIVE',
      source: 'MANUAL',
      periodEnd: new Date('2026-01-01T20:59:59.999Z'),
      grandfather: false,
    });
    prisma.plan.findUnique.mockResolvedValue(planRow());
    const res = await service.getSummary(7, NOW);
    expect(res).toMatchObject({
      code: 'FREE',
      name: 'Старт',
      periodEnd: null,
      grandfather: false,
    });
  });

  it('grandfather → бессрочно, срок null', async () => {
    const { service, prisma } = makeService();
    prisma.subscription.findUnique.mockResolvedValue({
      planCode: 'TEAM',
      status: 'ACTIVE',
      source: 'GRANDFATHER',
      periodEnd: null,
      grandfather: true,
    });
    prisma.plan.findUnique.mockResolvedValue(
      planRow({ code: 'TEAM', name: 'Бригада', priceMonthly: 1490 }),
    );
    const res = await service.getSummary(7, NOW);
    expect(res).toEqual({
      code: 'TEAM',
      name: 'Бригада',
      periodEnd: null,
      grandfather: true,
      status: 'ACTIVE',
      source: 'GRANDFATHER',
      paymentsEnabled: false,
      paymentProvider: 'mock',
    });
  });

  it('онлайн-оплата включена (mock, не production) → paymentsEnabled=true', async () => {
    process.env.PAYMENTS_ENABLED = 'true';
    process.env.PAYMENTS_PROVIDER = 'mock';
    const { service, prisma } = makeService();
    prisma.subscription.findUnique.mockResolvedValue(null);
    prisma.plan.findUnique.mockResolvedValue(planRow());
    const res = await service.getSummary(7, NOW);
    expect(res.paymentsEnabled).toBe(true);
    expect(res.paymentProvider).toBe('mock');
  });
});

describe('BillingService.listPublicPlans (№462)', () => {
  it('берёт только публичные тарифы в порядке sortOrder и не отдаёт служебные поля', async () => {
    const { service, prisma } = makeService();
    prisma.plan.findMany.mockResolvedValue([
      planRow(),
      planRow({
        code: 'FOREMAN',
        name: 'Прораб',
        priceMonthly: 499,
        sortOrder: 2,
        maxObjects: 5,
      }),
    ]);
    const res = await service.listPublicPlans();
    expect(prisma.plan.findMany).toHaveBeenCalledWith({
      where: { isPublic: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    expect(res).toHaveLength(2);
    expect(res[1]).toMatchObject({
      code: 'FOREMAN',
      name: 'Прораб',
      priceMonthly: 499,
      maxObjects: 5,
    });
    expect(res[0]).not.toHaveProperty('isPublic');
    expect(res[0]).not.toHaveProperty('sortOrder');
    expect(res[0]).not.toHaveProperty('createdAt');
  });
});
