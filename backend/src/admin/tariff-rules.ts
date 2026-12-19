// backend/src/admin/tariff-rules.ts
// ⭐ №461: чистые правила ручной выдачи/продления тарифа (без Prisma — легко тестировать).
// Даты считаются в календаре МСК (UTC+3, без DST); итог всегда 23:59:59.999 МСК.
export type TariffPlanCode = 'FREE' | 'FOREMAN' | 'TEAM';
export type TariffReason = 'PAYMENT' | 'PILOT' | 'COMPENSATION' | 'SUPPORT';
export type TariffBase = 'NOW' | 'EXPIRE';
export type TariffDurationUnit = 'MONTH' | 'DAY';

export const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface TariffState {
  /** Эффективный тариф на сейчас (истёк/CANCELED → FREE) */
  effectivePlan: TariffPlanCode;
  grandfather: boolean;
  periodEnd: Date | null;
  /** Основание текущей подписки (по последней выдаче), null — наследство/нет данных */
  basisReason: TariffReason | null;
}

export function mskParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  const m = new Date(date.getTime() + MSK_OFFSET_MS);
  return {
    year: m.getUTCFullYear(),
    month: m.getUTCMonth(),
    day: m.getUTCDate(),
  };
}

/** 23:59:59.999 МСК указанного календарного дня (МСК = UTC+3) */
export function endOfMskDay(
  year: number,
  monthIndex: number,
  day: number,
): Date {
  return new Date(Date.UTC(year, monthIndex, day, 20, 59, 59, 999));
}

export function mskDayNumber(date: Date): number {
  const { year, month, day } = mskParts(date);
  return Math.floor(Date.UTC(year, month, day) / DAY_MS);
}

/** Сколько календарных дней МСК осталось до periodEnd (0 — истёк/нет срока) */
export function remainingDays(
  periodEnd: Date | null | undefined,
  now: Date,
): number {
  if (!periodEnd || periodEnd.getTime() <= now.getTime()) return 0;
  return Math.max(1, mskDayNumber(periodEnd) - mskDayNumber(now));
}

/** Календарные дни между двумя датами по МСК (b - a) */
export function diffMskDays(a: Date, b: Date): number {
  return mskDayNumber(b) - mskDayNumber(a);
}

/**
 * Новый срок: календарные месяцы с клампом (31.01 + 1 мес → 28/29.02) или дни;
 * срок всегда нормализуется в конец соответствующего дня МСК.
 */
export function computeNewPeriodEnd(
  baseDate: Date,
  duration: number,
  unit: TariffDurationUnit,
): Date {
  if (!Number.isInteger(duration) || duration < 1) {
    throw new Error('Срок должен быть целым числом ≥ 1');
  }
  const { year, month, day } = mskParts(baseDate);
  if (unit === 'DAY') {
    const shifted = new Date(Date.UTC(year, month, day + duration));
    return endOfMskDay(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    );
  }
  const targetIndex = month + duration;
  const targetYear = year + Math.floor(targetIndex / 12);
  const targetMonth = ((targetIndex % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  return endOfMskDay(targetYear, targetMonth, Math.min(day, lastDay));
}

/** Активная оплаченная подписка: платный эффективный тариф, не grandfather, срок ещё не истёк */
export function isActivePaidPlan(state: TariffState, now: Date): boolean {
  return (
    !state.grandfather &&
    state.effectivePlan !== 'FREE' &&
    state.periodEnd != null &&
    state.periodEnd.getTime() > now.getTime()
  );
}

/** База EXPIRE допустима, только если продлеваем тот же активный платный тариф */
export function canBaseExpire(
  state: TariffState,
  newCode: TariffPlanCode,
  now: Date,
): boolean {
  return isActivePaidPlan(state, now) && state.effectivePlan === newCode;
}

/**
 * База по умолчанию:
 *  • Оплата: от periodEnd только если тот же тариф, активен и текущая основа — Оплата;
 *  • Пилот/Компенсация/Поддержка: от periodEnd, если это тот же активный платный тариф
 *    (подарок не сжигает оплаченные дни), иначе от сегодня;
 *  • смена тарифа/просрочен/FREE — от сегодня.
 */
export function defaultBase(
  state: TariffState,
  newCode: TariffPlanCode,
  newReason: TariffReason | null,
  now: Date,
): TariffBase {
  if (!newReason) return 'NOW';
  if (newReason !== 'PAYMENT') {
    return canBaseExpire(state, newCode, now) ? 'EXPIRE' : 'NOW';
  }
  if (canBaseExpire(state, newCode, now) && state.basisReason === 'PAYMENT') {
    return 'EXPIRE';
  }
  return 'NOW';
}
