// frontend/src/services/announcementsService.ts
// ⭐ №460: объявления для колокольчика на Главной (активные + прочтение).
import api from './api';

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  linkUrl: string | null;
  startsAt: string;
  expiresAt: string | null;
  read: boolean;
}

export interface AnnouncementsResponse {
  items: AnnouncementItem[];
  unread: number;
}

export const fetchActiveAnnouncements = async (): Promise<AnnouncementsResponse> => {
  // t — чтобы браузер/прокси не отдали закэшированный ответ при опросе
  const { data } = await api.get<AnnouncementsResponse>('/announcements/active', {
    params: { t: Date.now() },
  });
  return data;
};

export const markAllAnnouncementsRead = async (): Promise<{ ok: boolean; read: number }> => {
  const { data } = await api.post<{ ok: boolean; read: number }>('/announcements/read-all');
  return data;
};

export const markAnnouncementRead = async (id: number): Promise<{ ok: boolean }> => {
  const { data } = await api.post<{ ok: boolean }>(`/announcements/${id}/read`);
  return data;
};
