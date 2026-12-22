// frontend/src/services/billingService.ts
// ⭐ №462: тариф для чипа в меню (summary), полная сводка для «Настроек» и публичные тарифы.
import api from './api';

export type BillingPlanCode = 'FREE' | 'FOREMAN' | 'TEAM';

export interface BillingSummary {
  code: BillingPlanCode;
  name: string;
  periodEnd: string | null;
  grandfather: boolean;
  status: string;
  source: string;
  paymentsEnabled: boolean;
  paymentProvider: 'mock' | 'yookassa';
}

export interface BillingPlanLimits {
  code: BillingPlanCode;
  name: string;
  priceMonthly: number;
  maxObjects: number;
  maxRows: number;
  maxPhotos: number | null;
  maxStorageMb: number | null;
  maxPdfPerMonth: number;
  maxExportRows: number;
  maxWriters: number;
  maxViewers: number;
  historyMonths: number;
}

export interface BillingSnapshot {
  plan: BillingPlanLimits;
  status: string;
  source: string;
  grandfather: boolean;
  periodEnd: string | null;
  enforced: boolean;
  paymentsEnabled: boolean;
  paymentProvider: 'mock' | 'yookassa';
  usage: {
    objects: number;
    rows: number;
    photos: number;
    storageMb: number;
    writers: number;
    viewers: number;
    pdfUsed: number;
  };
  left: {
    objects: number;
    rows: number;
    photos: number | null;
    storageMb: number | null;
    pdf: number;
    writers: number;
    viewers: number;
  };
}

export const fetchBillingSummary = async (): Promise<BillingSummary> => {
  const { data } = await api.get<BillingSummary>('/billing/summary', {
    params: { t: Date.now() },
  });
  return data;
};

export const fetchBillingPlans = async (): Promise<BillingPlanLimits[]> => {
  const { data } = await api.get<BillingPlanLimits[]>('/billing/plans');
  return data;
};

export const fetchBillingMe = async (): Promise<BillingSnapshot> => {
  const { data } = await api.get<BillingSnapshot>('/billing/me');
  return data;
};

// ⭐ №470: разрешение на PDF-выгрузку фиксирует счётчик на сервере. В off/shadow
// сервер считает, но не блокирует; в on — возвращает allowed:false по лимитам.
export interface PdfExportAuthorization {
  allowed: boolean;
  code?: 'LIMIT_PDF' | 'LIMIT_EXPORT_ROWS' | 'NO_ACCESS';
  accountId?: number;
  used: number;
  limit: number;
  left: number;
  maxRows: number;
  rows: number;
  token?: string;
  expiresAt?: string;
  reused?: boolean;
}

export const authorizePdfExport = async (payload: {
  projectId: number;
  materialIds?: number[];
  search?: string;
  categoryId?: number;
}): Promise<PdfExportAuthorization> => {
  const { data } = await api.post<PdfExportAuthorization>(
    '/billing/exports/pdf/authorize',
    payload,
  );
  return data;
};

export const pdfExportErrorMessage = (res: PdfExportAuthorization): string => {
  if (res.code === 'LIMIT_EXPORT_ROWS') {
    return `В смете ${res.rows} строк — для PDF на текущем тарифе доступно до ${res.maxRows}. Уменьшите смету или оформите тариф повыше.`;
  }
  if (res.code === 'LIMIT_PDF') {
    return `Лимит PDF на этот месяц исчерпан (${res.used}/${res.limit}). Оформите тариф повыше в «Настройках».`;
  }
  if (res.code === 'NO_ACCESS') {
    return 'Нет доступа к проекту для выгрузки PDF.';
  }
  return 'Не удалось получить разрешение на выгрузку PDF.';
};

// ⭐ №464: онлайн-оплата тарифа (ЮKassa-ready; mock — только для тестов)
export type PaymentStatusCode = 'PENDING' | 'SUCCEEDED' | 'CANCELED';
export type PayablePlanCode = 'FOREMAN' | 'TEAM';

export interface PaymentView {
  id: number;
  planCode: PayablePlanCode;
  months: number;
  amount: number;
  currency: string;
  status: PaymentStatusCode;
  provider: 'MOCK' | 'YOOKASSA';
  confirmationUrl: string | null;
  paidAt: string | null;
  createdAt: string;
}

export const createPayment = async (payload: {
  planCode: PayablePlanCode;
  months: number;
  idempotencyKey: string;
}): Promise<PaymentView> => {
  const { data } = await api.post<PaymentView>('/billing/payments', payload);
  return data;
};

export const fetchMyPayments = async (): Promise<PaymentView[]> => {
  const { data } = await api.get<PaymentView[]>('/billing/payments/my');
  return data;
};

export const confirmMockPayment = async (id: number): Promise<PaymentView> => {
  const { data } = await api.post<PaymentView>(`/billing/payments/${id}/mock-confirm`);
  return data;
};
