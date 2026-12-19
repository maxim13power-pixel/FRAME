// frontend/src/components/TariffChip.tsx
// ⭐ №462: компактный чип тарифа под именем/email в меню (мобильном и десктопном).
// Тянет лёгкий /billing/summary (без usage), обновляется при фокусе и раз в 30 с;
// при ошибке просто скрывается — меню не ломается.
import React, { useCallback, useEffect, useState } from 'react';
import { Chip } from '@mui/material';
import { fetchBillingSummary } from '../services/billingService';
import type { BillingSummary } from '../services/billingService';
import { useRefreshOnFocus } from '../hooks/useRefreshOnFocus';

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'Europe/Moscow',
      });
};

const TariffChip: React.FC = () => {
  const [summary, setSummary] = useState<BillingSummary | null>(null);

  const load = useCallback(async () => {
    try {
      setSummary(await fetchBillingSummary());
    } catch {
      // тихо: оставляем последнее известное значение (или скрываем чип, если его нет)
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useRefreshOnFocus(() => {
    void load();
  }, { minIntervalMs: 20_000 });

  if (!summary) return null;

  const period = summary.grandfather
    ? 'бессрочно'
    : summary.periodEnd
      ? `до ${fmtDate(summary.periodEnd)}`
      : '';
  const label = period ? `${summary.name} · ${period}` : summary.name;
  const color =
    summary.code === 'TEAM' ? 'secondary' : summary.code === 'FOREMAN' ? 'primary' : 'default';

  return (
    <Chip
      size="small"
      label={label}
      color={color}
      variant={summary.code === 'FREE' ? 'outlined' : 'filled'}
      sx={{
        height: 22,
        fontSize: '0.72rem',
        fontWeight: 600,
        maxWidth: '100%',
        '& .MuiChip-label': { px: 1, overflow: 'hidden', textOverflow: 'ellipsis' },
      }}
    />
  );
};

export default TariffChip;
