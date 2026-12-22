// backend/src/billing/billing.controller.spec.ts
// ⭐ №469: лендингу нужен публичный список тарифов, но остальные методы биллинга
// обязаны остаться под JWT. Проверяем именно контракт guard-метаданных.
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BillingController } from './billing.controller';

const guardsOf = (method: keyof BillingController): unknown[] | undefined =>
  Reflect.getMetadata(
    GUARDS_METADATA,
    BillingController.prototype[method] as object,
  ) as unknown[] | undefined;

describe('BillingController — доступ к эндпоинтам', () => {
  it('GET /billing/plans публичный (нужен гостю на лендинге)', () => {
    expect(guardsOf('plans')).toBeUndefined();
  });

  it.each(['me', 'summary', 'authorizePdf'] as const)(
    '%s остаётся под JwtAuthGuard',
    (method) => {
      expect(guardsOf(method)).toContain(JwtAuthGuard);
    },
  );
});
