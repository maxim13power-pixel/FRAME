import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../config';
import type { LandingPlan } from './content';

interface LandingPlansState {
  plans: LandingPlan[];
  loading: boolean;
  error: boolean;
}

/**
 * Тарифы для лендинга берём из того же API, что и «Настройки».
 * Гость не авторизован, поэтому GET /billing/plans на бэке публичный.
 */
export function useLandingPlans(): LandingPlansState {
  const [state, setState] = useState<LandingPlansState>({
    plans: [],
    loading: true,
    error: false,
  });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);

    fetch(`${API_BASE_URL}/billing/plans`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<unknown>;
      })
      .then((data) => {
        if (!Array.isArray(data)) throw new Error('Неожиданный ответ тарифов');
        if (!cancelled) {
          setState({ plans: data as LandingPlan[], loading: false, error: false });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ plans: [], loading: false, error: true });
        }
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return state;
}
