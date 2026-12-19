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

export interface AdminUsersPage {
  items: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const fetchAdminStats = async (): Promise<AdminStats> => {
  const { data } = await api.get<AdminStats>('/admin/stats');
  return data;
};

export const fetchAdminUsers = async (
  params: { search?: string; page?: number } = {},
): Promise<AdminUsersPage> => {
  const query = new URLSearchParams();
  const search = params.search?.trim();
  if (search) query.set('search', search);
  if (params.page && params.page > 1) query.set('page', String(params.page));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const { data } = await api.get<AdminUsersPage>(`/admin/users${suffix}`);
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

export const grantTariff = async (
  userId: number,
  code: TariffCode,
  months?: number,
): Promise<{ userId: number; email: string | null; plan: AdminUserPlan; message: string }> => {
  const body = code === 'FREE' ? { code } : { code, months };
  const { data } = await api.post(`/admin/users/${userId}/tariff`, body);
  return data;
};
