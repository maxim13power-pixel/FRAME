// backend/src/billing/billing.service.spec.ts
// ⭐ №404: тарифы и счётчики (этап 0). Enforcement не проверяем — его включает этап 1.
import { BillingService, periodKey } from './billing.service';

const plan = (over: Record<string, unknown> = {}) => ({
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

const sub = (over: Record<string, unknown> = {}) => ({
  id: 1,
  userId: 7,
  planCode: 'FOREMAN',
  status: 'ACTIVE',
  source: 'PAYMENT',
  periodEnd: null,
  grandfather: false,
  pdfUsed: 0,
  pdfPeriod: null,
  seatsPaid: 0,
  storageAddonMb: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const makeService = (prisma: Record<string, any>) => new BillingService(prisma as any);

describe('BillingService (этап 0)', () => {
  describe('periodKey', () => {
    it('возвращает YYYY-MM в МСК', () => {
      // 2026-11-30T22:30Z = 01.12 01:30 МСК → уже декабрь
      expect(periodKey(new Date('2026-11-30T22:30:00Z'))).toBe('2026-12');
      expect(periodKey(new Date('2026-11-30T20:30:00Z'))).toBe('2026-11');
    });
  });

  describe('resolvePlanCode', () => {
    const service = makeService({});

    it('без подписки — Free', () => {
      expect(service.resolvePlanCode(null)).toBe('FREE');
    });

    it('grandfather — платный план навсегда, срок не важен', () => {
      expect(
        service.resolvePlanCode(
          sub({ grandfather: true, planCode: 'TEAM', periodEnd: new Date('2020-01-01') }) as any,
        ),
      ).toBe('TEAM');
    });

    it('истёк период — Free, данные не трогаем', () => {
      expect(
        service.resolvePlanCode(sub({ periodEnd: new Date('2026-01-01') }) as any, new Date('2026-11-26')),
      ).toBe('FREE');
    });

    it('активная подписка — её план', () => {
      expect(
        service.resolvePlanCode(sub({ periodEnd: new Date('2027-01-01') }) as any, new Date('2026-11-26')),
      ).toBe('FOREMAN');
    });

    it('отменённая подписка — Free', () => {
      expect(service.resolvePlanCode(sub({ status: 'CANCELED' }) as any)).toBe('FREE');
    });
  });

  describe('pdfUsed', () => {
    const service = makeService({});

    it('счётчик другого месяца читается как 0 (ленивый сброс)', () => {
      const now = new Date('2026-11-26T10:00:00Z');
      expect(service.pdfUsed(sub({ pdfUsed: 9, pdfPeriod: '2026-10' }) as any, now)).toBe(0);
      expect(service.pdfUsed(sub({ pdfUsed: 9, pdfPeriod: periodKey(now) }) as any, now)).toBe(9);
    });

    it('без подписки — 0', () => {
      expect(service.pdfUsed(null)).toBe(0);
    });
  });

  describe('getUsage', () => {
    it('считает по объектам, где пользователь владелец (первый CUSTOMER), а не со-админ', async () => {
      const prisma = {
        object: {
          findMany: jest.fn().mockResolvedValue([
            { id: 10, accesses: [{ userId: 7 }] },
            { id: 11, accesses: [{ userId: 7 }] },
            // ⭐ №470: объект, где пользователь 7 — второй CUSTOMER, в квоту не входит
            { id: 12, accesses: [{ userId: 99 }] },
          ]),
        },
        objectAccess: {
          findMany: jest.fn().mockResolvedValue([
            { userId: 7, role: 'CUSTOMER' },
            { userId: 8, role: 'FOREMAN' },
            { userId: 8, role: 'FOREMAN' },
            { userId: 9, role: 'VIEWER' },
          ]),
        },
        material: { count: jest.fn().mockResolvedValue(120) },
        materialPhoto: {
          aggregate: jest.fn().mockResolvedValue({ _count: { _all: 4 }, _sum: { sizeBytes: 4 * 1024 * 1024 } }),
        },
      };
      const service = makeService(prisma);

      const usage = await service.getUsage(7, sub({ pdfUsed: 2, pdfPeriod: periodKey() }) as any);

      expect(usage.objects).toBe(2);
      expect(usage.rows).toBe(120);
      expect(usage.photos).toBe(4);
      expect(usage.storageMb).toBe(4);
      expect(usage.writers).toBe(1); // прораб 8 (дубль схлопнут)
      expect(usage.viewers).toBe(1); // наблюдатель 9
      expect(usage.pdfUsed).toBe(2);
      expect(prisma.material.count).toHaveBeenCalledWith({
        where: { project: { objectId: { in: [10, 11] } } },
      });
      expect(prisma.objectAccess.findMany).toHaveBeenCalledTimes(1);
    });

    it('объём считается вместе с миниатюрами (⭐ №410)', async () => {
      const prisma = {
        object: {
          findMany: jest.fn().mockResolvedValue([{ id: 10, accesses: [{ userId: 7 }] }]),
        },
        objectAccess: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        material: { count: jest.fn().mockResolvedValue(0) },
        materialPhoto: {
          aggregate: jest.fn().mockResolvedValue({
            _count: { _all: 20 },
            _sum: { sizeBytes: 1978703, thumbBytes: 208050 },
          }),
        },
      };

      const usage = await makeService(prisma).getUsage(7, null);

      // 1 978 703 + 208 050 = 2 186 753 Б ≈ 2,09 МБ → 2 МБ
      expect(usage.storageMb).toBe(2);
      expect(prisma.materialPhoto.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          _sum: { sizeBytes: true, thumbBytes: true },
        }),
      );
    });

    it('без объектов не ходит в БД за строками и фото', async () => {
      const prisma = {
        object: { findMany: jest.fn().mockResolvedValue([]) },
        objectAccess: { findMany: jest.fn() },
        material: { count: jest.fn() },
        materialPhoto: { aggregate: jest.fn() },
      };
      const service = makeService(prisma);

      const usage = await service.getUsage(42, null);

      expect(usage).toEqual({ objects: 0, rows: 0, photos: 0, storageMb: 0, writers: 0, viewers: 0, pdfUsed: 0 });
      expect(prisma.material.count).not.toHaveBeenCalled();
      expect(prisma.materialPhoto.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('getSnapshot', () => {
    it('считает остатки по лимитам и берёт план из БД', async () => {
      const prisma = {
        subscription: { findUnique: jest.fn().mockResolvedValue(sub({ pdfUsed: 1, pdfPeriod: periodKey() })) },
        plan: {
          findUnique: jest.fn().mockResolvedValue(
            plan({
              code: 'FOREMAN',
              maxObjects: 5,
              maxRows: 5000,
              maxPhotos: null,
              maxStorageMb: 3072,
              maxPdfPerMonth: 200,
              maxWriters: 3,
              maxViewers: 5,
            }),
          ),
        },
        object: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1, accesses: [{ userId: 7 }] },
            { id: 2, accesses: [{ userId: 7 }] },
          ]),
        },
        objectAccess: {
          findMany: jest.fn().mockResolvedValue([
            { userId: 8, role: 'FOREMAN' },
            { userId: 9, role: 'VIEWER' },
          ]),
        },
        material: { count: jest.fn().mockResolvedValue(4500) },
        materialPhoto: {
          aggregate: jest.fn().mockResolvedValue({ _count: { _all: 10 }, _sum: { sizeBytes: 100 * 1024 * 1024 } }),
        },
      };
      const service = makeService(prisma);

      const snap = await service.getSnapshot(7);

      expect(snap.plan.code).toBe('FOREMAN');
      expect(snap.left.objects).toBe(3);
      expect(snap.left.rows).toBe(500);
      expect(snap.left.photos).toBeNull(); // лимита по штукам на платном нет
      expect(snap.left.storageMb).toBe(2972);
      expect(snap.left.pdf).toBe(199);
      expect(snap.left.writers).toBe(2);
      expect(snap.left.viewers).toBe(4);
      expect(snap.enforced).toBe(false); // этап 0: ничего не блокируем
    });
  });

  describe('consumePdfExport', () => {
    it('атомарно списывает: возвращает used/left при успехе', async () => {
      const prisma = {
        subscription: { findUnique: jest.fn().mockResolvedValue(sub({ pdfUsed: 5, pdfPeriod: '2026-10' })) },
        plan: { findUnique: jest.fn().mockResolvedValue(plan({ code: 'FOREMAN', maxPdfPerMonth: 200 })) },
        $queryRaw: jest.fn().mockResolvedValue([{ pdfUsed: 1 }]),
      };
      const service = makeService(prisma);

      const res = await service.consumePdfExport(7, new Date('2026-11-26T10:00:00Z'));

      expect(res).toEqual({ allowed: true, used: 1, limit: 200, left: 199 });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      // обычного read-modify-write больше нет — только один атомарный UPDATE
      expect((prisma.subscription as any).update).toBeUndefined();
    });

    it('при исчерпанном лимите UPDATE не обновляет строки → allowed=false', async () => {
      const prisma = {
        subscription: {
          findUnique: jest
            .fn()
            // 1-й вызов — до списания, 2-й — чтобы вернуть актуальное used
            .mockResolvedValueOnce(sub({ pdfUsed: 3, pdfPeriod: periodKey() }))
            .mockResolvedValueOnce(sub({ pdfUsed: 3, pdfPeriod: periodKey() })),
        },
        plan: { findUnique: jest.fn().mockResolvedValue(plan({ code: 'FREE', maxPdfPerMonth: 3 })) },
        $queryRaw: jest.fn().mockResolvedValue([]),
      };
      const service = makeService(prisma);

      const res = await service.consumePdfExport(7, new Date());

      expect(res).toEqual({ allowed: false, used: 3, limit: 3, left: 0 });
    });

    it('без подписки — null (лимит Free считает вызывающий)', async () => {
      const service = makeService({ subscription: { findUnique: jest.fn().mockResolvedValue(null) } });
      expect(await service.consumePdfExport(7)).toBeNull();
    });
  });

  describe('authorizePdfExport (№405/№406)', () => {
    // лимиты проверяем в on; в off/shadow счётчик уже двигается, но запрета нет (№470)
    beforeEach(() => {
      process.env.BILLING_ENFORCE = 'on';
    });
    afterEach(() => {
      delete process.env.BILLING_ENFORCE;
    });

    const freePlan = plan({ code: 'FREE', priceMonthly: 0, maxPdfPerMonth: 3, maxExportRows: 150 });
    const teamPlan = plan({ code: 'TEAM', priceMonthly: 1490, maxPdfPerMonth: 1000, maxExportRows: 10000 });

    /** prisma-мок: доступ, владелец объекта, версия данных, подписка, транзакция */
    const makePrisma = (over: Record<string, any> = {}) => {
      const prisma: any = {
        project: { findUnique: jest.fn().mockResolvedValue({ objectId: 10 }) },
        objectAccess: {
          findFirst: jest
            .fn()
            // 1-й вызов — доступ актора, 2-й — владелец объекта (CUSTOMER)
            .mockResolvedValueOnce({ id: 1 })
            .mockResolvedValueOnce({ userId: 7 }),
        },
        material: {
          aggregate: jest
            .fn()
            .mockResolvedValue({ _count: { _all: 3 }, _max: { updatedAt: new Date('2026-11-26T09:00:00Z') } }),
        },
        subscription: {
          findUnique: jest
            .fn()
            .mockResolvedValue(sub({ userId: 7, planCode: 'FREE', pdfUsed: 0, pdfPeriod: null })),
          create: jest.fn(),
        },
        plan: { findUnique: jest.fn().mockResolvedValue(freePlan) },
        pdfExportAuthorization: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        $queryRaw: jest.fn(),
        $transaction: jest.fn((cb: any) => cb(prisma)),
        ...over,
      };
      return prisma;
    };

    const input = { projectId: 5, materialIds: [9, 3] };

    it('нет доступа к проекту → NO_ACCESS, ничего не списываем', async () => {
      const prisma = makePrisma();
      prisma.objectAccess.findFirst.mockReset();
      prisma.objectAccess.findFirst.mockResolvedValue(null);
      const res = await makeService(prisma).authorizePdfExport(99, input);
      expect(res.allowed).toBe(false);
      expect(res.code).toBe('NO_ACCESS');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('лимит строк документа считается по серверу, а не по клиенту', async () => {
      const prisma = makePrisma();
      prisma.material.aggregate.mockResolvedValue({ _count: { _all: 500 }, _max: { updatedAt: new Date() } });
      const res = await makeService(prisma).authorizePdfExport(7, input);
      expect(res.allowed).toBe(false);
      expect(res.code).toBe('LIMIT_EXPORT_ROWS');
      expect(res.maxRows).toBe(150);
      expect(res.rows).toBe(500);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('первый документ: столбление + списание в одной транзакции, токен выдан', async () => {
      const prisma = makePrisma();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 1 }]) // INSERT (столб)
        .mockResolvedValueOnce([{ pdfUsed: 1 }]); // UPDATE (списание)
      const res = await makeService(prisma).authorizePdfExport(7, input);

      expect(res.allowed).toBe(true);
      expect(res.reused).toBe(false);
      expect(res.used).toBe(1);
      expect(res.left).toBe(2);
      expect(res.rows).toBe(3);
      expect(res.accountId).toBe(7);
      expect(res.token).toMatch(/^\d+\.[0-9a-f]{16}\.[0-9a-f]{64}$/);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('повтор того же документа → reused, без второго списания', async () => {
      const prisma = makePrisma();
      prisma.subscription.findUnique.mockResolvedValue(
        sub({ userId: 7, planCode: 'FREE', pdfUsed: 1, pdfPeriod: periodKey() }),
      );
      prisma.$queryRaw.mockResolvedValueOnce([]); // INSERT … DO NOTHING → уже авторизован
      const res = await makeService(prisma).authorizePdfExport(7, input);

      expect(res.allowed).toBe(true);
      expect(res.reused).toBe(true);
      expect(res.used).toBe(1);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1); // списания не было
    });

    it('лимит PDF: транзакция откатывается (столб не остаётся)', async () => {
      const prisma = makePrisma();
      prisma.subscription.findUnique.mockResolvedValue(
        sub({ userId: 7, planCode: 'FREE', pdfUsed: 3, pdfPeriod: periodKey() }),
      );
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 2 }]) // столб вставлен
        .mockResolvedValueOnce([]); // списание не прошло
      const res = await makeService(prisma).authorizePdfExport(7, input);

      expect(res.allowed).toBe(false);
      expect(res.code).toBe('LIMIT_PDF');
      expect(res.left).toBe(0);
    });

    it('прораб печатает проект владельца — списывается квота владельца', async () => {
      const prisma = makePrisma({
        objectAccess: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({ id: 2 }) // доступ прораба (userId 8)
            .mockResolvedValueOnce({ userId: 7 }), // владелец объекта
        },
        subscription: {
          findUnique: jest
            .fn()
            .mockResolvedValue(sub({ userId: 7, planCode: 'TEAM', pdfUsed: 0, pdfPeriod: periodKey() })),
          create: jest.fn(),
        },
        plan: { findUnique: jest.fn().mockResolvedValue(teamPlan) },
      });
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([{ pdfUsed: 1 }]);

      const res = await makeService(prisma).authorizePdfExport(8, input);

      expect(res.allowed).toBe(true);
      expect(res.accountId).toBe(7); // квота владельца, не прораба
      expect(res.limit).toBe(1000);
      expect(res.maxRows).toBe(10000);
    });

    it('off: не блокирует, но считает фактическую выгрузку', async () => {
      delete process.env.BILLING_ENFORCE;
      const prisma = makePrisma();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ pdfUsed: 1 }]);
      const res = await makeService(prisma).authorizePdfExport(7, input);

      expect(res.allowed).toBe(true);
      expect(res.used).toBe(1);
      expect(res.reused).toBe(false);
      expect(res.token).toBeDefined();
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('shadow: считает и не блокирует даже сверх лимита', async () => {
      process.env.BILLING_ENFORCE = 'shadow';
      const prisma = makePrisma();
      // 200 строк при лимите 150 — в shadow пропускаем, но счётчик двигаем
      prisma.material.aggregate.mockResolvedValue({ _count: { _all: 200 }, _max: { updatedAt: new Date() } });
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ pdfUsed: 1 }]);
      const res = await makeService(prisma).authorizePdfExport(7, input);

      expect(res.allowed).toBe(true);
      expect(res.rows).toBe(200);
      expect(res.used).toBe(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });
});
