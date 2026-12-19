// backend/src/admin/admin-tariff.spec.ts
// ⭐ №461: ручная выдача/продление/отмена тарифа — основание, база, guard, идемпотентность.
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import type { AuditService } from '../audit/audit.service';
import type { BillingService } from '../billing/billing.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PreviewTariffDto, SetTariffDto } from './dto/set-tariff.dto';

// 19.12.2026 12:00 МСК
const NOW = new Date('2026-12-19T09:00:00Z');

const makeService = () => {
  const prisma = {
    user: { findUnique: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    subscription: { findUnique: jest.fn(), upsert: jest.fn() },
    subscriptionGrant: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
    },
    plan: { findUnique: jest.fn() },
    objectAccess: { findMany: jest.fn() },
    materialFix: { groupBy: jest.fn() },
    materialPhoto: { groupBy: jest.fn() },
    auditLog: { groupBy: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((cb: (tx: unknown) => unknown) =>
    Promise.resolve(cb(prisma)),
  );
  const audit = { log: jest.fn().mockResolvedValue({ id: 1 }) };
  const billing = { mode: 'off', getUsage: jest.fn() };
  const service = new AdminService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    billing as unknown as BillingService,
  );
  return { service, prisma, audit };
};

const grantDto = (over: Record<string, unknown> = {}): SetTariffDto =>
  ({
    code: 'FOREMAN',
    reason: 'PAYMENT',
    duration: 1,
    durationUnit: 'MONTH',
    reasonNote: '№ 123',
    idempotencyKey: 'key-00000001',
    ...over,
  }) as unknown as SetTariffDto;

const PAID_SUB = {
  planCode: 'FOREMAN',
  status: 'ACTIVE',
  source: 'MANUAL',
  periodEnd: new Date('2027-01-31T20:59:59.999Z'),
  grandfather: false,
};

const mockContext = (
  prisma: ReturnType<typeof makeService>['prisma'],
  over: {
    user?: { id: number; email: string | null } | null;
    sub?: Record<string, unknown> | null;
    grant?: Record<string, unknown> | null;
    byKey?: Record<string, unknown> | null;
    planName?: string;
  } = {},
) => {
  prisma.user.findUnique.mockResolvedValue(
    over.user === undefined ? { id: 5, email: 'x@example.com' } : over.user,
  );
  prisma.subscription.findUnique.mockResolvedValue(over.sub ?? null);
  prisma.subscriptionGrant.findFirst.mockResolvedValue(over.grant ?? null);
  prisma.subscriptionGrant.findUnique.mockResolvedValue(over.byKey ?? null);
  prisma.subscriptionGrant.create.mockImplementation(
    ({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 10, ...data }),
  );
  prisma.subscription.upsert.mockResolvedValue({ id: 3, status: 'ACTIVE' });
  prisma.plan.findUnique.mockResolvedValue({ name: over.planName ?? 'Прораб' });
};

const expectConflictCode = async (promise: Promise<unknown>, code: string) => {
  let error: unknown;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConflictException);
  expect((error as ConflictException).getResponse()).toMatchObject({ code });
};

describe('AdminService tariff (№461)', () => {
  it('404 для неизвестного пользователя', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, { user: null });
    await expect(
      service.setUserTariff(99, grantDto(), 1, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('валидация основания/единиц/срока/комментария', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma);
    await expect(
      service.setUserTariff(5, grantDto({ reason: undefined }), 1, NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setUserTariff(
        5,
        grantDto({ reason: 'SUPPORT', durationUnit: 'MONTH', duration: 7 }),
        1,
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setUserTariff(
        5,
        grantDto({ reason: 'SUPPORT', durationUnit: 'DAY', duration: 15 }),
        1,
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setUserTariff(5, grantDto({ reasonNote: '   ' }), 1, NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.subscriptionGrant.create).not.toHaveBeenCalled();
  });

  it('Оплата 3 мес.: срок — конец дня МСК, аудит с основанием', async () => {
    const { service, prisma, audit } = makeService();
    mockContext(prisma);
    const res = await service.setUserTariff(
      5,
      grantDto({ duration: 3 }),
      1,
      NOW,
    );
    expect(res.plan).toMatchObject({
      code: 'FOREMAN',
      name: 'Прораб',
      grandfather: false,
      status: 'ACTIVE',
      reason: 'PAYMENT',
    });
    expect(res.plan.periodEnd).toEqual(new Date('2027-03-19T20:59:59.999Z'));
    expect(prisma.subscriptionGrant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          reason: 'PAYMENT',
          duration: 3,
          durationUnit: 'MONTH',
          base: 'NOW',
          idempotencyKey: 'key-00000001',
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      1,
      'subscription',
      5,
      'tariff_change',
      null,
      expect.objectContaining({ reason: 'PAYMENT', base: 'NOW' }),
    );
  });

  it('продление оплаченного: 31.01 + 1 мес → 28.02 (EXPIRE по умолчанию)', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
    });
    const res = await service.setUserTariff(5, grantDto(), 1, NOW);
    expect(res.base).toBe('EXPIRE');
    expect(res.plan.periodEnd).toEqual(new Date('2027-02-28T20:59:59.999Z'));
  });

  it('подарок (Поддержка 7 дн.) поверх оплаты стекуется от periodEnd', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
    });
    const res = await service.setUserTariff(
      5,
      grantDto({
        reason: 'SUPPORT',
        duration: 7,
        durationUnit: 'DAY',
        reasonNote: 'инцидент',
        idempotencyKey: 'key-support-01',
      }),
      1,
      NOW,
    );
    expect(res.base).toBe('EXPIRE');
    expect(res.plan.periodEnd).toEqual(new Date('2027-02-07T20:59:59.999Z'));
  });

  it('пилот → оплата: база NOW, сокращение требует подтверждения', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PILOT', reasonNote: null },
    });
    await expectConflictCode(
      service.setUserTariff(5, grantDto(), 1, NOW),
      'SHORTEN_REQUIRED',
    );
    expect(prisma.subscriptionGrant.create).not.toHaveBeenCalled();
  });

  it('сокращение подтверждается allowShorten + email (без учёта регистра)', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
    });
    const res = await service.setUserTariff(
      5,
      grantDto({
        base: 'NOW',
        allowShorten: true,
        confirmEmail: 'X@EXAMPLE.COM',
      }),
      1,
      NOW,
    );
    expect(res.base).toBe('NOW');
    expect(res.plan.periodEnd).toEqual(new Date('2027-01-19T20:59:59.999Z'));
  });

  it('FREE поверх оплаты: typed-confirm, отдельный аудит отмены, сгоревшие дни', async () => {
    const { service, prisma, audit } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
      planName: 'Старт',
    });
    const dto = {
      code: 'FREE',
      reasonNote: 'возврат',
      idempotencyKey: 'key-free-0001',
    } as SetTariffDto;
    await expectConflictCode(
      service.setUserTariff(5, dto, 1, NOW),
      'CANCEL_CONFIRM_REQUIRED',
    );
    const res = await service.setUserTariff(
      5,
      { ...dto, allowShorten: true, confirmEmail: 'x@example.com' },
      1,
      NOW,
    );
    expect(res).toMatchObject({
      action: 'CANCEL',
      plan: {
        code: 'FREE',
        name: 'Старт',
        periodEnd: null,
        grandfather: false,
      },
    });
    expect(prisma.subscriptionGrant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          planCode: 'FREE',
          reason: null,
          duration: null,
          base: null,
          newPeriodEnd: null,
          reasonNote: 'возврат',
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      1,
      'subscription',
      5,
      'tariff_cancel',
      expect.objectContaining({ planCode: 'FOREMAN' }),
      expect.objectContaining({
        planCode: 'FREE',
        action: 'CANCEL',
        reasonNote: 'возврат',
        burnedDays: 43,
      }),
    );
  });

  it('идемпотентность: тот же ключ+payload → тот же результат, другой payload → 409', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma);
    let createdData: Record<string, unknown> | undefined;
    prisma.subscriptionGrant.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        createdData = data;
        return Promise.resolve({ id: 10, ...data });
      },
    );
    const first = await service.setUserTariff(5, grantDto(), 1, NOW);
    expect(first.idempotent).toBeUndefined();

    prisma.subscriptionGrant.findUnique.mockResolvedValue({
      id: 10,
      ...createdData,
    });
    prisma.subscription.upsert.mockClear();
    prisma.subscriptionGrant.create.mockClear();
    const second = await service.setUserTariff(5, grantDto(), 1, NOW);
    expect(second).toMatchObject({ idempotent: true });
    expect(prisma.subscription.upsert).not.toHaveBeenCalled();
    expect(prisma.subscriptionGrant.create).not.toHaveBeenCalled();

    await expectConflictCode(
      service.setUserTariff(5, grantDto({ duration: 2 }), 1, NOW),
      'IDEMPOTENCY_MISMATCH',
    );
  });

  it('preview: подарок поверх оплаты — EXPIRE + предупреждение о пилоте > 2 мес', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
    });
    const preview = await service.previewTariff(
      5,
      {
        code: 'FOREMAN',
        reason: 'PILOT',
        duration: 3,
        durationUnit: 'MONTH',
      } as PreviewTariffDto,
      NOW,
    );
    expect(preview.base).toBe('EXPIRE');
    expect(preview.needsConfirm).toBe(false);
    expect(preview.newPeriodEnd).toEqual(new Date('2027-04-30T20:59:59.999Z'));
    expect(preview.warnings.join(' ')).toContain('больше 2 месяцев');
  });

  it('preview: FREE поверх оплаты — needsConfirm и потерянные дни', async () => {
    const { service, prisma } = makeService();
    mockContext(prisma, {
      sub: PAID_SUB,
      grant: { planCode: 'FOREMAN', reason: 'PAYMENT', reasonNote: '№ 1' },
    });
    const preview = await service.previewTariff(
      5,
      { code: 'FREE', reasonNote: 'возврат' } as PreviewTariffDto,
      NOW,
    );
    expect(preview).toMatchObject({
      action: 'CANCEL',
      needsConfirm: true,
      lostDays: 43,
      newPeriodEnd: null,
    });
    expect(preview.warnings.length).toBeGreaterThan(0);
  });
});
