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
