// frontend/src/services/adminService.ts
// ⭐ №457: API админки (/admin/* доступен только глобальной роли ADMIN).
import api from './api';

export type TariffCode = 'FREE' | 'FOREMAN' | 'TEAM';

export interface AdminPlanCount {
  code: TariffCode;
  name: string;
  count: number;
}

export interface AdminStats {
  users: { total: number; new7d: number; new30d: number };
  objects: number;
  projects: number;
  materials: number;
  fixations: number;
  photos: number;
  subscriptions: { byPlan: AdminPlanCount[] };
}

export interface AdminUserPlan {
  code: TariffCode;
  name: string;
  periodEnd: string | null;
  grandfather: boolean;
  status: string;
  reason?: TariffReason | null;
  reasonNote?: string | null;
}

export interface AdminUser {
  id: number;
  email: string | null;
  fullName: string;
  role: string;
  createdAt: string;
  plan: AdminUserPlan;
  objectsCount: number;
  lastActivity: string | null;
}

export type TariffReason = 'PAYMENT' | 'PILOT' | 'COMPENSATION' | 'SUPPORT';
export type TariffBase = 'NOW' | 'EXPIRE';
export type TariffDurationUnit = 'MONTH' | 'DAY';

export type AttentionFilter =
  | 'expiring7'
  | 'expiring14'
  | 'expiring30'
  | 'expired'
  | 'noObjects'
  | 'inactive14'
  | 'inactive30';

export type AdminAttentionCounts = Record<AttentionFilter, number>;

export interface AdminUsersPage {
  items: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  attention: AdminAttentionCounts;
}

export interface TariffPlanPayload {
  code: TariffCode;
  reason?: TariffReason;
  duration?: number;
  durationUnit?: TariffDurationUnit;
  reasonNote?: string | null;
  base?: TariffBase;
}

export interface SetTariffPayload extends TariffPlanPayload {
  idempotencyKey: string;
  allowShorten?: boolean;
  confirmEmail?: string | null;
}

export interface TariffPreview {
  userId: number;
  current: {
    code: TariffCode;
    periodEnd: string | null;
    grandfather: boolean;
    basisReason: TariffReason | null;
  };
  action: 'GRANT' | 'CANCEL';
  code: TariffCode;
  reason: TariffReason | null;
  reasonNote: string | null;
  duration: number | null;
  durationUnit: TariffDurationUnit | null;
  base: TariffBase | null;
  canExpire: boolean;
  defaultBase: TariffBase | null;
  newPeriodEnd: string | null;
  remainingDays: number;
  lostDays: number;
  willShorten: boolean;
  grandfatherWillBeRemoved: boolean;
  needsConfirm: boolean;
  warnings: string[];
}

export interface TariffResult {
  userId: number;
  email: string | null;
  action: 'GRANT' | 'CANCEL';
  plan: AdminUserPlan;
  reason: TariffReason | null;
  duration: number | null;
  durationUnit: TariffDurationUnit | null;
  base: TariffBase | null;
  message: string;
  idempotent?: boolean;
}

export const fetchAdminStats = async (): Promise<AdminStats> => {
  const { data } = await api.get<AdminStats>('/admin/stats');
  return data;
};

export const fetchAdminUsers = async (
  params: { search?: string; page?: number; attention?: AttentionFilter | null } = {},
): Promise<AdminUsersPage> => {
  const query = new URLSearchParams();
  const search = params.search?.trim();
  if (search) query.set('search', search);
  if (params.page && params.page > 1) query.set('page', String(params.page));
  if (params.attention) query.set('attention', params.attention);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const { data } = await api.get<AdminUsersPage>(`/admin/users${suffix}`);
  return data;
};

// ⭐ №463: «готовность к лимитам» — факт/лимит по всем аккаунтам (только агрегаты).
export type LimitMetric =
  | 'objects'
  | 'rows'
  | 'photos'
  | 'storageMb'
  | 'pdf'
  | 'writers'
  | 'viewers';

export type LimitsFilter = 'all' | 'over' | 'near';

export interface AdminLimitsItem {
  userId: number;
  email: string | null;
  fullName: string;
  plan: {
    code: TariffCode;
    name: string;
    periodEnd: string | null;
    grandfather: boolean;
    status: string;
  };
  usage: Record<LimitMetric, number>;
  limits: Record<LimitMetric, number | null>;
  over: LimitMetric[];
  near: LimitMetric[];
  maxPercent: number;
}

export interface AdminLimitsResponse {
  mode: 'off' | 'shadow' | 'on';
  filter: LimitsFilter;
  now: string;
  counts: { total: number; over: number; near: number; ok: number };
  items: AdminLimitsItem[];
}

export const fetchAdminLimits = async (
  filter: LimitsFilter = 'all',
): Promise<AdminLimitsResponse> => {
  const suffix = filter === 'all' ? '' : `?filter=${filter}`;
  const { data } = await api.get<AdminLimitsResponse>(`/admin/limits${suffix}`);
  return data;
};

export const previewAdminTariff = async (
  userId: number,
  payload: TariffPlanPayload,
): Promise<TariffPreview> => {
  const { data } = await api.post<TariffPreview>(`/admin/users/${userId}/tariff/preview`, payload);
  return data;
};

export const setAdminTariff = async (
  userId: number,
  payload: SetTariffPayload,
): Promise<TariffResult> => {
  const { data } = await api.post<TariffResult>(`/admin/users/${userId}/tariff`, payload);
  return data;
};

export interface AdminAnnouncement {
  id: number;
  title: string;
  body: string;
  linkUrl: string | null;
  startsAt: string;
  expiresAt: string | null;
  isActive: boolean;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
  readCount: number;
}

export interface AdminAnnouncementPayload {
  title: string;
  body: string;
  linkUrl?: string | null;
  expiresAt?: string | null;
  isActive?: boolean;
}

export const fetchAdminAnnouncements = async (): Promise<AdminAnnouncement[]> => {
  const { data } = await api.get<AdminAnnouncement[]>('/admin/announcements');
  return data;
};

export const createAdminAnnouncement = async (
  payload: AdminAnnouncementPayload,
): Promise<AdminAnnouncement> => {
  const { data } = await api.post<AdminAnnouncement>('/admin/announcements', payload);
  return data;
};

export const updateAdminAnnouncement = async (
  id: number,
  payload: Partial<AdminAnnouncementPayload>,
): Promise<AdminAnnouncement> => {
  const { data } = await api.patch<AdminAnnouncement>(`/admin/announcements/${id}`, payload);
  return data;
};

export const deleteAdminAnnouncement = async (id: number): Promise<{ ok: boolean }> => {
  const { data } = await api.delete<{ ok: boolean }>(`/admin/announcements/${id}`);
  return data;
};


