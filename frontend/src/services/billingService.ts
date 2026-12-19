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
