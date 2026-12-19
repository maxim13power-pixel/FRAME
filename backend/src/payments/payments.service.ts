// backend/src/payments/payments.service.ts
// ⭐ №464: онлайн-оплата тарифа (ЮKassa-ready). Выдача тарифа после оплаты идёт через
// AdminService.setUserTariff (reason=PAYMENT, source=PAYMENT, идемпотентность по grant-ключу),
// поэтому правила сроков/guard/аудита — те же, что у ручной выдачи (№461).
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  Payment,
  PaymentProvider,
  PaymentStatus,
  PlanCode,
} from '@prisma/client';
import { AdminService } from '../admin/admin.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePaymentDto, PAYABLE_PLAN_CODES } from './dto/create-payment.dto';
import { getPaymentsConfig, paymentsReturnUrl } from './payments.config';
import { YookassaClient } from './yookassa.client';

export interface PaymentView {
  id: number;
  planCode: PlanCode;
  months: number;
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: PaymentProvider;
  confirmationUrl: string | null;
  paidAt: Date | null;
  createdAt: Date;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly admin: AdminService,
    private readonly yookassa: YookassaClient,
  ) {}

  private toView(payment: Payment): PaymentView {
    return {
      id: payment.id,
      planCode: payment.planCode,
      months: payment.months,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      provider: payment.provider,
      confirmationUrl: payment.confirmationUrl,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
    };
  }

  /** POST /billing/payments — создать платёж (идемпотентно по idempotencyKey). */
  async createPayment(
    userId: number,
    dto: CreatePaymentDto,
  ): Promise<PaymentView> {
    const cfg = getPaymentsConfig();
    if (!cfg.enabled) {
      throw new ServiceUnavailableException('Онлайн-оплата ещё не подключена');
    }
    if (!(PAYABLE_PLAN_CODES as readonly string[]).includes(dto.planCode)) {
      throw new BadRequestException('Этот тариф нельзя оплатить');
    }
    if (cfg.provider === 'mock' && !cfg.mockAllowed) {
      throw new ServiceUnavailableException('Тестовая оплата недоступна');
    }

    const plan = await this.prisma.plan.findUnique({
      where: { code: dto.planCode },
    });
    if (!plan || plan.priceMonthly <= 0) {
      throw new BadRequestException('Тариф не продаётся');
    }
    const amount = plan.priceMonthly * dto.months;

    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) {
      const same =
        existing.userId === userId &&
        existing.planCode === dto.planCode &&
        existing.months === dto.months &&
        existing.amount === amount;
      if (!same) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'IDEMPOTENCY_MISMATCH',
          message: 'Ключ идемпотентности уже использован с другими параметрами',
        });
      }
      return this.toView(existing);
    }

    // Оплата не должна сюрпризом сократить оплаченный период или снять бессрочный тариф.
    const preview = await this.admin.previewTariff(userId, {
      code: dto.planCode,
      reason: 'PAYMENT',
      duration: dto.months,
      durationUnit: 'MONTH',
      reasonNote: 'Онлайн-оплата',
    });
    if (preview.grandfatherWillBeRemoved) {
      throw new ConflictException(
        'У вас бессрочный тариф — оплата не требуется',
      );
    }
    if (preview.needsConfirm) {
      throw new ConflictException(
        'Этот тариф или срок сократит текущий оплаченный период — выберите другой тариф или срок',
      );
    }

    const provider: PaymentProvider =
      cfg.provider === 'yookassa' ? 'YOOKASSA' : 'MOCK';
    let payment: Payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          userId,
          planCode: dto.planCode,
          months: dto.months,
          amount,
          currency: 'RUB',
          status: 'PENDING',
          provider,
          idempotencyKey: dto.idempotencyKey,
        },
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'P2002') {
        const again = await this.prisma.payment.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (
          again &&
          again.userId === userId &&
          again.planCode === dto.planCode &&
          again.months === dto.months
        ) {
          return this.toView(again);
        }
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'IDEMPOTENCY_MISMATCH',
          message: 'Ключ идемпотентности уже использован',
        });
      }
      throw error;
    }

    if (cfg.provider === 'yookassa') {
      try {
        const created = await this.yookassa.createPayment({
          amount,
          currency: 'RUB',
          description: `FRAME: тариф «${plan.name}» на ${dto.months} мес.`,
          idempotencyKey: dto.idempotencyKey,
          returnUrl: paymentsReturnUrl(),
          metadata: { paymentId: String(payment.id), userId: String(userId) },
        });
        payment = await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            providerPaymentId: created.id,
            confirmationUrl: created.confirmationUrl,
          },
        });
      } catch (error: unknown) {
        await this.prisma.payment
          .update({ where: { id: payment.id }, data: { status: 'CANCELED' } })
          .catch(() => undefined);
        await this.audit.log(
          userId,
          'payment',
          payment.id,
          'payment_provider_failed',
          null,
          {
            planCode: payment.planCode,
            months: payment.months,
            amount: payment.amount,
          },
        );
        throw error;
      }
    }

    await this.audit.log(
      userId,
      'payment',
      payment.id,
      'payment_created',
      null,
      {
        planCode: payment.planCode,
        months: payment.months,
        amount: payment.amount,
        provider,
      },
    );
    return this.toView(payment);
  }

  /** GET /billing/payments/my — последние платежи пользователя. */
  async listMyPayments(userId: number): Promise<PaymentView[]> {
    const payments = await this.prisma.payment.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
    });
    return payments.map((payment) => this.toView(payment));
  }

  /** POST /billing/payments/:id/mock-confirm — тестовая оплата (только mock-провайдер). */
  async confirmMock(userId: number, paymentId: number): Promise<PaymentView> {
    const cfg = getPaymentsConfig();
    if (!cfg.enabled || cfg.provider !== 'mock' || !cfg.mockAllowed) {
      throw new ServiceUnavailableException(
        'Тестовое подтверждение оплаты недоступно',
      );
    }
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, userId },
    });
    if (!payment) throw new NotFoundException('Платёж не найден');
    if (payment.status === 'SUCCEEDED') return this.toView(payment);
    if (payment.status !== 'PENDING') {
      throw new BadRequestException('Платёж уже закрыт');
    }
    return this.markSucceeded(payment, new Date());
  }

  /**
   * POST /billing/webhooks/yookassa — уведомление ЮKassa. Телу не доверяем: перепроверяем статус
   * запросом к API. Повтор вебхука не даёт второй месяц (payment SUCCEEDED + grant-ключ).
   */
  async handleYookassaWebhook(
    payload: unknown,
  ): Promise<{ ok: true; ignored?: boolean; status?: PaymentStatus }> {
    const cfg = getPaymentsConfig();
    if (cfg.provider !== 'yookassa') return { ok: true, ignored: true };

    const object =
      (payload as { object?: { id?: unknown } } | null)?.object ?? {};
    const providerPaymentId = typeof object.id === 'string' ? object.id : '';
    if (!providerPaymentId) return { ok: true, ignored: true };

    const payment = await this.prisma.payment.findUnique({
      where: { providerPaymentId },
    });
    if (!payment) return { ok: true, ignored: true };
    if (payment.status !== 'PENDING')
      return { ok: true, status: payment.status };

    const verified = await this.yookassa.getPayment(providerPaymentId);
    if (verified.status === 'succeeded' && verified.paid) {
      const view = await this.markSucceeded(payment, new Date());
      return { ok: true, status: view.status };
    }
    if (verified.status === 'canceled') {
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'CANCELED' },
      });
      return { ok: true, status: 'CANCELED' };
    }
    return { ok: true, status: 'PENDING' };
  }

  /** Атомарно PENDING → SUCCEEDED (один раз), затем выдача тарифа через №461. */
  private async markSucceeded(
    payment: Payment,
    now: Date,
  ): Promise<PaymentView> {
    const updated = await this.prisma.payment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: { status: 'SUCCEEDED', paidAt: now },
    });
    const fresh = await this.prisma.payment.findUnique({
      where: { id: payment.id },
    });
    if (!fresh) throw new NotFoundException('Платёж не найден');

    if (updated.count === 0) {
      // Повтор (двойной клик / повтор вебхука). Если грант не успел создаться — досоздаём:
      // setUserTariff идемпотентен по ключу `payment-<id>`, второй месяц не начислится.
      if (fresh.status === 'SUCCEEDED' && fresh.grantId == null) {
        return this.grantForPayment(fresh, now);
      }
      return this.toView(fresh);
    }

    await this.audit.log(
      fresh.userId,
      'payment',
      fresh.id,
      'payment_succeeded',
      null,
      {
        planCode: fresh.planCode,
        months: fresh.months,
        amount: fresh.amount,
        currency: fresh.currency,
        provider: fresh.provider,
      },
    );
    return this.grantForPayment(fresh, now);
  }

  /** Выдача тарифа за оплаченный платёж (та же логика сроков/guard/аудита, что в админке). */
  private async grantForPayment(
    payment: Payment,
    now: Date,
  ): Promise<PaymentView> {
    const user = await this.prisma.user.findUnique({
      where: { id: payment.userId },
      select: { email: true },
    });
    const grantKey = `payment-${payment.id}`;
    await this.admin.setUserTariff(
      payment.userId,
      {
        code: payment.planCode,
        reason: 'PAYMENT',
        duration: payment.months,
        durationUnit: 'MONTH',
        reasonNote: `Онлайн-оплата №${payment.id}`,
        idempotencyKey: grantKey,
        allowShorten: true,
        confirmEmail: user?.email ?? String(payment.userId),
      },
      payment.userId,
      now,
      { source: 'PAYMENT' },
    );
    const grant = await this.prisma.subscriptionGrant.findUnique({
      where: { idempotencyKey: grantKey },
      select: { id: true },
    });
    const linked = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { grantId: grant?.id ?? null },
    });
    return this.toView(linked);
  }
}
