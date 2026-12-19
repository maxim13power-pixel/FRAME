// backend/src/payments/payments.service.spec.ts
// ⭐ №464: онлайн-оплата тарифа — конфиг, создание (mock/ЮKassa), идемпотентность,
// mock-подтверждение, вебхук с перепроверкой статуса, защита от сокращения срока.
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Payment } from '@prisma/client';
import type { AdminService } from '../admin/admin.service';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { getPaymentsConfig } from './payments.config';
import { PaymentsService } from './payments.service';
import type { YookassaClient } from './yookassa.client';

const NOW = new Date('2026-12-19T12:00:00Z');

const paymentRow = (over: Partial<Payment> = {}): Payment =>
  ({
    id: 1,
    userId: 7,
    planCode: 'FOREMAN',
    months: 1,
    amount: 499,
    currency: 'RUB',
    status: 'PENDING',
    provider: 'MOCK',
    providerPaymentId: null,
    confirmationUrl: null,
    idempotencyKey: 'pay-key-0001',
    grantId: null,
    paidAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  }) as Payment;

const makeService = () => {
  const prisma = {
    plan: { findUnique: jest.fn() },
    payment: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    user: { findUnique: jest.fn() },
    subscriptionGrant: { findUnique: jest.fn() },
  };
  const audit = { log: jest.fn().mockResolvedValue({ id: 1 }) };
  const admin = {
    previewTariff: jest.fn(),
    setUserTariff: jest.fn().mockResolvedValue({ userId: 7 }),
  };
  const yookassa = {
    createPayment: jest.fn(),
    getPayment: jest.fn(),
    configured: jest.fn(),
  };
  const service = new PaymentsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    admin as unknown as AdminService,
    yookassa as unknown as YookassaClient,
  );
  return { service, prisma, audit, admin, yookassa };
};

const clearEnv = () => {
  delete process.env.PAYMENTS_ENABLED;
  delete process.env.PAYMENTS_PROVIDER;
  delete process.env.PAYMENTS_ALLOW_MOCK;
  delete process.env.YOOKASSA_SHOP_ID;
  delete process.env.YOOKASSA_SECRET_KEY;
  delete process.env.NODE_ENV;
};

const enableMock = () => {
  clearEnv();
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYMENTS_PROVIDER = 'mock';
};

const enableYookassa = () => {
  clearEnv();
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYMENTS_PROVIDER = 'yookassa';
  process.env.YOOKASSA_SHOP_ID = 'shop';
  process.env.YOOKASSA_SECRET_KEY = 'secret';
};

beforeEach(clearEnv);
afterAll(clearEnv);

describe('getPaymentsConfig (№464)', () => {
  it('по умолчанию выключено → кнопку «Оплатить» не показываем', () => {
    const cfg = getPaymentsConfig({} as NodeJS.ProcessEnv);
    expect(cfg.enabled).toBe(false);
    expect(cfg.available).toBe(false);
    expect(cfg.provider).toBe('mock');
  });

  it('mock в production запрещён без PAYMENTS_ALLOW_MOCK', () => {
    const strict = getPaymentsConfig({
      PAYMENTS_ENABLED: 'true',
      PAYMENTS_PROVIDER: 'mock',
      NODE_ENV: 'production',
    } as NodeJS.ProcessEnv);
    expect(strict.available).toBe(false);
    const allowed = getPaymentsConfig({
      PAYMENTS_ENABLED: 'true',
      PAYMENTS_PROVIDER: 'mock',
      NODE_ENV: 'production',
      PAYMENTS_ALLOW_MOCK: 'true',
    } as NodeJS.ProcessEnv);
    expect(allowed.available).toBe(true);
  });

  it('ЮKassa без ключей недоступна, с ключами — доступна', () => {
    const noKeys = getPaymentsConfig({
      PAYMENTS_ENABLED: 'true',
      PAYMENTS_PROVIDER: 'yookassa',
    } as NodeJS.ProcessEnv);
    expect(noKeys.available).toBe(false);
    const withKeys = getPaymentsConfig({
      PAYMENTS_ENABLED: 'true',
      PAYMENTS_PROVIDER: 'yookassa',
      YOOKASSA_SHOP_ID: 'shop',
      YOOKASSA_SECRET_KEY: 'secret',
    } as NodeJS.ProcessEnv);
    expect(withKeys.available).toBe(true);
    expect(withKeys.provider).toBe('yookassa');
  });
});

describe('PaymentsService — создание платежа (№464)', () => {
  it('оплата выключена → 503', async () => {
    const { service } = makeService();
    await expect(
      service.createPayment(7, {
        planCode: 'FOREMAN',
        months: 1,
        idempotencyKey: 'pay-key-0001',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('mock: сумма = цена × месяцы, статус PENDING, аудит payment_created', async () => {
    enableMock();
    const { service, prisma, admin, audit } = makeService();
    prisma.plan.findUnique.mockResolvedValue({
      code: 'FOREMAN',
      name: 'Прораб',
      priceMonthly: 499,
    });
    prisma.payment.findUnique.mockResolvedValue(null);
    admin.previewTariff.mockResolvedValue({
      needsConfirm: false,
      grandfatherWillBeRemoved: false,
    });
    prisma.payment.create.mockResolvedValue(
      paymentRow({ months: 3, amount: 1497 }),
    );

    const res = await service.createPayment(7, {
      planCode: 'FOREMAN',
      months: 3,
      idempotencyKey: 'pay-key-0001',
    });

    expect(res.amount).toBe(1497);
    expect(res.status).toBe('PENDING');
    expect(res.provider).toBe('MOCK');
    expect(prisma.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 7,
        planCode: 'FOREMAN',
        months: 3,
        amount: 1497,
        provider: 'MOCK',
        status: 'PENDING',
      }) as unknown,
    });
    expect(audit.log).toHaveBeenCalledWith(
      7,
      'payment',
      1,
      'payment_created',
      null,
      expect.objectContaining({ amount: 1497 }) as unknown,
    );
  });

  it('идемпотентность: тот же ключ и параметры → тот же платёж; другой тариф → 409', async () => {
    enableMock();
    const { service, prisma } = makeService();
    prisma.plan.findUnique.mockResolvedValue({
      code: 'FOREMAN',
      name: 'Прораб',
      priceMonthly: 499,
    });
    const existing = paymentRow();
    prisma.payment.findUnique.mockResolvedValue(existing);

    const same = await service.createPayment(7, {
      planCode: 'FOREMAN',
      months: 1,
      idempotencyKey: 'pay-key-0001',
    });
    expect(same.id).toBe(1);
    expect(prisma.payment.create).not.toHaveBeenCalled();

    prisma.plan.findUnique.mockResolvedValue({
      code: 'TEAM',
      name: 'Бригада',
      priceMonthly: 1490,
    });
    await expect(
      service.createPayment(7, {
        planCode: 'TEAM',
        months: 1,
        idempotencyKey: 'pay-key-0001',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('оплата не сокращает оплаченный период и не снимает бессрочный тариф', async () => {
    enableMock();
    const { service, prisma, admin } = makeService();
    prisma.plan.findUnique.mockResolvedValue({
      code: 'FOREMAN',
      name: 'Прораб',
      priceMonthly: 499,
    });
    prisma.payment.findUnique.mockResolvedValue(null);
    admin.previewTariff.mockResolvedValueOnce({
      needsConfirm: true,
      grandfatherWillBeRemoved: false,
    });
    await expect(
      service.createPayment(7, {
        planCode: 'FOREMAN',
        months: 1,
        idempotencyKey: 'pay-key-0001',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    admin.previewTariff.mockResolvedValueOnce({
      needsConfirm: false,
      grandfatherWillBeRemoved: true,
    });
    await expect(
      service.createPayment(7, {
        planCode: 'FOREMAN',
        months: 1,
        idempotencyKey: 'pay-key-0002',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('ЮKassa: сохраняет providerPaymentId и confirmationUrl; сбой провайдера → CANCELED', async () => {
    enableYookassa();
    const { service, prisma, admin, yookassa, audit } = makeService();
    prisma.plan.findUnique.mockResolvedValue({
      code: 'FOREMAN',
      name: 'Прораб',
      priceMonthly: 499,
    });
    prisma.payment.findUnique.mockResolvedValue(null);
    admin.previewTariff.mockResolvedValue({
      needsConfirm: false,
      grandfatherWillBeRemoved: false,
    });
    const created = paymentRow({ provider: 'YOOKASSA' });
    prisma.payment.create.mockResolvedValue(created);
    yookassa.createPayment.mockResolvedValue({
      id: 'yk-123',
      status: 'pending',
      confirmationUrl: 'https://yoomoney.ru/pay/yk-123',
    });
    prisma.payment.update.mockResolvedValue({
      ...created,
      providerPaymentId: 'yk-123',
      confirmationUrl: 'https://yoomoney.ru/pay/yk-123',
    });

    const res = await service.createPayment(7, {
      planCode: 'FOREMAN',
      months: 1,
      idempotencyKey: 'pay-key-0001',
    });
    expect(res.confirmationUrl).toBe('https://yoomoney.ru/pay/yk-123');
    expect(prisma.payment.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: {
        providerPaymentId: 'yk-123',
        confirmationUrl: 'https://yoomoney.ru/pay/yk-123',
      },
    });

    // сбой провайдера: платёж закрывается, ошибка пробрасывается
    prisma.payment.findUnique.mockResolvedValue(null);
    prisma.payment.create.mockResolvedValue(
      paymentRow({ id: 2, provider: 'YOOKASSA' }),
    );
    prisma.payment.update.mockResolvedValue(
      paymentRow({ id: 2, provider: 'YOOKASSA', status: 'CANCELED' }),
    );
    yookassa.createPayment.mockRejectedValue(new Error('boom'));
    await expect(
      service.createPayment(7, {
        planCode: 'FOREMAN',
        months: 1,
        idempotencyKey: 'pay-key-0002',
      }),
    ).rejects.toThrow('boom');
    expect(audit.log).toHaveBeenCalledWith(
      7,
      'payment',
      2,
      'payment_provider_failed',
      null,
      expect.objectContaining({ planCode: 'FOREMAN' }) as unknown,
    );
  });
});

describe('PaymentsService — mock-confirm и вебхук (№464)', () => {
  it('mock-confirm: PENDING → SUCCEEDED, тариф через setUserTariff (source=PAYMENT), grantId привязан', async () => {
    enableMock();
    const { service, prisma, admin } = makeService();
    const pending = paymentRow();
    prisma.payment.findFirst.mockResolvedValue(pending);
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });
    prisma.payment.findUnique.mockResolvedValue({
      ...pending,
      status: 'SUCCEEDED',
      paidAt: NOW,
    });
    prisma.user.findUnique.mockResolvedValue({ email: 'u@local.test' });
    prisma.subscriptionGrant.findUnique.mockResolvedValue({ id: 55 });
    prisma.payment.update.mockResolvedValue({
      ...pending,
      status: 'SUCCEEDED',
      grantId: 55,
    });

    const res = await service.confirmMock(7, 1);

    expect(res.status).toBe('SUCCEEDED');
    expect(admin.setUserTariff).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        code: 'FOREMAN',
        reason: 'PAYMENT',
        duration: 1,
        durationUnit: 'MONTH',
        idempotencyKey: 'payment-1',
        allowShorten: true,
      }) as unknown,
      7,
      expect.any(Date),
      { source: 'PAYMENT' },
    );
    expect(prisma.payment.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { grantId: 55 },
    });
  });

  it('mock-confirm: повтор на SUCCEEDED не выдаёт второй месяц', async () => {
    enableMock();
    const { service, prisma, admin } = makeService();
    prisma.payment.findFirst.mockResolvedValue(
      paymentRow({ status: 'SUCCEEDED', grantId: 55, paidAt: NOW }),
    );
    const res = await service.confirmMock(7, 1);
    expect(res.status).toBe('SUCCEEDED');
    expect(admin.setUserTariff).not.toHaveBeenCalled();
  });

  it('mock-confirm: при провайдере ЮKassa → 503, чужой платёж → 404', async () => {
    const { service, prisma } = makeService();
    enableYookassa();
    await expect(service.confirmMock(7, 1)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    enableMock();
    prisma.payment.findFirst.mockResolvedValue(null);
    await expect(service.confirmMock(7, 1)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('вебхук: при mock-провайдере игнорируется', async () => {
    enableMock();
    const { service, prisma } = makeService();
    const res = await service.handleYookassaWebhook({ object: { id: 'yk-1' } });
    expect(res).toEqual({ ok: true, ignored: true });
    expect(prisma.payment.findUnique).not.toHaveBeenCalled();
  });

  it('вебхук ЮKassa: перепроверяет статус, выдаёт тариф; повтор не даёт второй месяц', async () => {
    enableYookassa();
    const { service, prisma, admin, yookassa } = makeService();
    const pending = paymentRow({
      provider: 'YOOKASSA',
      providerPaymentId: 'yk-1',
    });
    const succeeded = { ...pending, status: 'SUCCEEDED' as const, paidAt: NOW };
    prisma.payment.findUnique
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(succeeded);
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.findUnique.mockResolvedValue({ email: 'u@local.test' });
    prisma.subscriptionGrant.findUnique.mockResolvedValue({ id: 55 });
    prisma.payment.update.mockResolvedValue({ ...succeeded, grantId: 55 });
    yookassa.getPayment.mockResolvedValue({
      id: 'yk-1',
      status: 'succeeded',
      paid: true,
    });

    const first = await service.handleYookassaWebhook({
      event: 'payment.succeeded',
      object: { id: 'yk-1', status: 'succeeded' },
    });
    expect(first).toEqual({ ok: true, status: 'SUCCEEDED' });
    expect(yookassa.getPayment).toHaveBeenCalledWith('yk-1');
    expect(admin.setUserTariff).toHaveBeenCalledTimes(1);

    // повторная доставка того же события: платёж уже SUCCEEDED — ничего не делаем
    yookassa.getPayment.mockClear();
    admin.setUserTariff.mockClear();
    prisma.payment.findUnique.mockResolvedValue({ ...succeeded, grantId: 55 });
    const second = await service.handleYookassaWebhook({
      event: 'payment.succeeded',
      object: { id: 'yk-1' },
    });
    expect(second).toEqual({ ok: true, status: 'SUCCEEDED' });
    expect(yookassa.getPayment).not.toHaveBeenCalled();
    expect(admin.setUserTariff).not.toHaveBeenCalled();
  });

  it('вебхук: неизвестный платёж/без id — ignored; canceled → CANCELED; pending — ждём', async () => {
    enableYookassa();
    const { service, prisma, yookassa, admin } = makeService();
    expect(await service.handleYookassaWebhook({})).toEqual({
      ok: true,
      ignored: true,
    });
    prisma.payment.findUnique.mockResolvedValue(null);
    expect(
      await service.handleYookassaWebhook({ object: { id: 'nope' } }),
    ).toEqual({
      ok: true,
      ignored: true,
    });

    const pending = paymentRow({
      provider: 'YOOKASSA',
      providerPaymentId: 'yk-2',
    });
    prisma.payment.findUnique.mockResolvedValue(pending);
    yookassa.getPayment.mockResolvedValue({
      id: 'yk-2',
      status: 'pending',
      paid: false,
    });
    expect(
      await service.handleYookassaWebhook({ object: { id: 'yk-2' } }),
    ).toEqual({
      ok: true,
      status: 'PENDING',
    });
    yookassa.getPayment.mockResolvedValue({
      id: 'yk-2',
      status: 'canceled',
      paid: false,
    });
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });
    expect(
      await service.handleYookassaWebhook({ object: { id: 'yk-2' } }),
    ).toEqual({
      ok: true,
      status: 'CANCELED',
    });
    expect(admin.setUserTariff).not.toHaveBeenCalled();
  });

  it('сбой выдачи после успешной оплаты: повтор досоздаёт грант (grantId пустой)', async () => {
    enableMock();
    const { service, prisma, admin } = makeService();
    const pending = paymentRow();
    prisma.payment.findFirst.mockResolvedValue(pending);
    // гонка: статус уже перевели, но грант не создан
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });
    prisma.payment.findUnique.mockResolvedValue({
      ...pending,
      status: 'SUCCEEDED',
      grantId: null,
    });
    prisma.user.findUnique.mockResolvedValue({ email: 'u@local.test' });
    prisma.subscriptionGrant.findUnique.mockResolvedValue({ id: 77 });
    prisma.payment.update.mockResolvedValue({
      ...pending,
      status: 'SUCCEEDED',
      grantId: 77,
    });

    const res = await service.confirmMock(7, 1);
    expect(res.status).toBe('SUCCEEDED');
    expect(admin.setUserTariff).toHaveBeenCalledTimes(1);
    expect(prisma.payment.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { grantId: 77 },
    });
  });
});
