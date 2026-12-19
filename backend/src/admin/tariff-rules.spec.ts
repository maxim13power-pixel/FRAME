// backend/src/admin/tariff-rules.spec.ts
// ⭐ №461: календарная арифметика МСК, кламп месяцев, формула базы и guard-условия.
import {
  canBaseExpire,
  computeNewPeriodEnd,
  defaultBase,
  diffMskDays,
  isActivePaidPlan,
  remainingDays,
  type TariffState,
} from './tariff-rules';

// 19.12.2026 12:00 МСК
const NOW = new Date('2026-12-19T09:00:00Z');

const state = (over: Partial<TariffState> = {}): TariffState => ({
  effectivePlan: 'FREE',
  grandfather: false,
  periodEnd: null,
  basisReason: null,
  ...over,
});

const paid = (over: Partial<TariffState> = {}): TariffState =>
  state({
    effectivePlan: 'FOREMAN',
    periodEnd: new Date('2027-01-31T20:59:59.999Z'),
    basisReason: 'PAYMENT',
    ...over,
  });

describe('tariff-rules: даты МСК', () => {
  it('31.01 + 1 календарный месяц → 28.02 (кламп, не 03.03)', () => {
    const end = computeNewPeriodEnd(
      new Date('2027-01-31T10:00:00Z'),
      1,
      'MONTH',
    );
    expect(end).toEqual(new Date('2027-02-28T20:59:59.999Z'));
  });

  it('високосный год: 31.01.2028 + 1 месяц → 29.02.2028', () => {
    const end = computeNewPeriodEnd(
      new Date('2028-01-31T10:00:00Z'),
      1,
      'MONTH',
    );
    expect(end).toEqual(new Date('2028-02-29T20:59:59.999Z'));
  });

  it('кламп применяется к дате, потом нормализуется в конец дня МСК 23:59:59.999', () => {
    const end = computeNewPeriodEnd(
      new Date('2027-01-31T20:59:59.999Z'),
      1,
      'MONTH',
    );
    expect(end.toISOString()).toBe('2027-02-28T20:59:59.999Z');
  });

  it('дни: 19.12 + 7 дн. → 26.12 23:59:59.999 МСК', () => {
    const end = computeNewPeriodEnd(NOW, 7, 'DAY');
    expect(end).toEqual(new Date('2026-12-26T20:59:59.999Z'));
  });

  it('остаток и разница считаются по календарным дням МСК', () => {
    expect(remainingDays(new Date('2027-01-31T20:59:59.999Z'), NOW)).toBe(43);
    expect(remainingDays(new Date('2026-12-19T20:59:59.999Z'), NOW)).toBe(1);
    expect(remainingDays(new Date('2026-12-18T20:59:59.999Z'), NOW)).toBe(0);
    expect(
      diffMskDays(
        new Date('2027-01-18T20:59:59.999Z'),
        new Date('2027-01-31T20:59:59.999Z'),
      ),
    ).toBe(13);
  });
});

describe('tariff-rules: база по умолчанию', () => {
  it('Оплата того же активного оплаченного тарифа → EXPIRE', () => {
    expect(defaultBase(paid(), 'FOREMAN', 'PAYMENT', NOW)).toBe('EXPIRE');
  });

  it('пилот→оплата (текущее основание PILOT) → NOW', () => {
    expect(
      defaultBase(paid({ basisReason: 'PILOT' }), 'FOREMAN', 'PAYMENT', NOW),
    ).toBe('NOW');
  });

  it('подарок поверх активной оплаты → EXPIRE (оплаченные дни не сгорают)', () => {
    expect(defaultBase(paid(), 'FOREMAN', 'SUPPORT', NOW)).toBe('EXPIRE');
    expect(defaultBase(paid(), 'FOREMAN', 'PILOT', NOW)).toBe('EXPIRE');
  });

  it('смена тарифа / просрочен / нет подписки → NOW', () => {
    expect(
      defaultBase(paid({ effectivePlan: 'TEAM' }), 'FOREMAN', 'PAYMENT', NOW),
    ).toBe('NOW');
    expect(
      defaultBase(
        state({
          effectivePlan: 'FREE',
          periodEnd: new Date('2026-12-01T20:59:59.999Z'),
          basisReason: 'PAYMENT',
        }),
        'FOREMAN',
        'PAYMENT',
        NOW,
      ),
    ).toBe('NOW');
    expect(defaultBase(state(), 'FOREMAN', 'PAYMENT', NOW)).toBe('NOW');
  });

  it('EXPIRE допустима только для того же активного платного тарифа', () => {
    expect(canBaseExpire(paid(), 'FOREMAN', NOW)).toBe(true);
    expect(canBaseExpire(paid(), 'TEAM', NOW)).toBe(false);
    expect(
      canBaseExpire(paid({ grandfather: true, periodEnd: null }), 'TEAM', NOW),
    ).toBe(false);
    expect(isActivePaidPlan(paid(), NOW)).toBe(true);
    expect(
      isActivePaidPlan(paid({ grandfather: true, periodEnd: null }), NOW),
    ).toBe(false);
  });
});
