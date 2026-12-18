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

export const grantTariff = async (
  userId: number,
  code: TariffCode,
  months?: number,
): Promise<{ userId: number; email: string | null; plan: AdminUserPlan; message: string }> => {
  const body = code === 'FREE' ? { code } : { code, months };
  const { data } = await api.post(`/admin/users/${userId}/tariff`, body);
  return data;
};
