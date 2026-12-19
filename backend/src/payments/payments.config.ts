// backend/src/payments/payments.config.ts
// ⭐ №464: конфигурация онлайн-оплаты.
// Пока ключей ЮKassa нет — PAYMENTS_ENABLED=false (UI не меняется, кнопки ведут в поддержку).
// Локально для тестов: PAYMENTS_ENABLED=true PAYMENTS_PROVIDER=mock PAYMENTS_ALLOW_MOCK=true.
export type PaymentProviderName = 'mock' | 'yookassa';

export interface PaymentsConfig {
  /** Фича включена (PAYMENTS_ENABLED) */
  enabled: boolean;
  provider: PaymentProviderName;
  /** MOCK «оплачивает» без денег — в production только с явным PAYMENTS_ALLOW_MOCK=true */
  mockAllowed: boolean;
  yookassaConfigured: boolean;
  /** Показывать ли кнопку «Оплатить» в UI */
  available: boolean;
}

const truthy = (value: string | undefined) =>
  /^(1|true|yes|on)$/i.test((value ?? '').trim());

export function getPaymentsConfig(
  env: NodeJS.ProcessEnv = process.env,
): PaymentsConfig {
  const enabled = truthy(env.PAYMENTS_ENABLED);
  const provider: PaymentProviderName =
    (env.PAYMENTS_PROVIDER ?? 'mock').trim().toLowerCase() === 'yookassa'
      ? 'yookassa'
      : 'mock';
  const mockAllowed =
    env.NODE_ENV !== 'production' || truthy(env.PAYMENTS_ALLOW_MOCK);
  const yookassaConfigured = Boolean(
    env.YOOKASSA_SHOP_ID && env.YOOKASSA_SECRET_KEY,
  );
  const available =
    enabled && (provider === 'mock' ? mockAllowed : yookassaConfigured);
  return { enabled, provider, mockAllowed, yookassaConfigured, available };
}

/** Куда ЮKassa вернёт пользователя после оплаты (страница «Настройки»). */
export function paymentsReturnUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const base = (env.PAYMENTS_RETURN_URL || 'https://frame-app.ru')
    .trim()
    .replace(/\/+$/, '');
  return `${base}/settings`;
}
