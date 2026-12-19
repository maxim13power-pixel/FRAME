// frontend/src/components/TariffSettings.tsx
// ⭐ №462: блок «Тариф и оплата» в «Настройках» — текущий тариф, лимиты, карточки тарифов.
// Онлайн-оплата ещё не подключена (ЮKassa только на юрлицо): кнопки ведут в поддержку
// с готовым письмом, а тариф включает администратор вручную.
import React, { useCallback, useEffect, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import WorkspacePremiumIcon from '@mui/icons-material/WorkspacePremium';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import { useAuth } from '../contexts/AuthContext';
import { getApiErrorMessage } from '../utils/errors';
import { SUPPORT_EMAIL } from '../utils/contacts';
import { useRefreshOnFocus } from '../hooks/useRefreshOnFocus';
import { fetchBillingMe, fetchBillingPlans } from '../services/billingService';
import type { BillingPlanLimits, BillingSnapshot } from '../services/billingService';

const SOURCE_LABELS: Record<string, string> = {
  PAYMENT: 'оплата',
  PROMO: 'промо',
  GRANDFATHER: 'grandfather',
  MANUAL: 'выдан вручную',
};

const fmtPlanDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'Europe/Moscow',
      });
};

const fmtNumber = (value: number) => value.toLocaleString('ru-RU');

const LimitRow: React.FC<{
  label: string;
  used: number;
  max: number | null;
  unit?: string;
}> = ({ label, used, max, unit }) => {
  const hasMax = max != null;
  const over = hasMax && used > (max as number);
  const near = hasMax && (max as number) > 0 && !over && used / (max as number) >= 0.8;
  const pct = hasMax
    ? Math.min(
        100,
        (max as number) > 0 ? Math.round((used / (max as number)) * 100) : used > 0 ? 100 : 0,
      )
    : 0;
  const valueText = hasMax
    ? `${fmtNumber(used)} / ${fmtNumber(max as number)}${unit ? ` ${unit}` : ''}`
    : `${fmtNumber(used)}${unit ? ` ${unit}` : ''}`;
  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
        <Typography variant="body2">{label}</Typography>
        <Typography
          variant="caption"
          fontWeight={600}
          color={over ? 'error.main' : near ? 'warning.main' : 'text.secondary'}
        >
          {valueText}
        </Typography>
      </Box>
      {hasMax && (
        <LinearProgress
          variant="determinate"
          value={pct}
          color={over ? 'error' : near ? 'warning' : 'primary'}
          sx={{ height: 6, borderRadius: 3 }}
        />
      )}
    </Box>
  );
};

const TariffSettings: React.FC = () => {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const [plans, setPlans] = useState<BillingPlanLimits[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [months, setMonths] = useState('1');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const [snap, list] = await Promise.all([fetchBillingMe(), fetchBillingPlans()]);
      setSnapshot(snap);
      setPlans(list);
    } catch (err: unknown) {
      if (!silent) setLoadError(getApiErrorMessage(err, 'Не удалось загрузить тариф'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRefreshOnFocus(() => {
    void load(true);
  }, { minIntervalMs: 60_000 });

  const requestHref = (plan: BillingPlanLimits, action: string) => {
    const subject = `${action} тариф FRAME: ${plan.name}`;
    const body = [
      'Здравствуйте!',
      '',
      `Прошу ${action.toLowerCase()} тариф «${plan.name}» на ${months} мес.`,
      `Стоимость по прайсу: ${fmtNumber(plan.priceMonthly * Number(months))} ₽.`,
      `Аккаунт: ${user?.email ?? user?.phone ?? ''}`,
      '',
      'Спасибо!',
    ].join('\n');
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const currentCode = snapshot?.plan.code;

  return (
    <Accordion
      disableGutters
      elevation={0}
      sx={{ mt: 1, border: '1px solid', borderColor: 'divider', borderRadius: 2, '&:before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <WorkspacePremiumIcon sx={{ color: '#1976d2' }} />
          <Typography variant="subtitle2" fontWeight={700}>
            Тариф и оплата
          </Typography>
          {snapshot && (
            <Chip
              size="small"
              label={snapshot.plan.name}
              color={snapshot.plan.code === 'TEAM' ? 'secondary' : snapshot.plan.code === 'FOREMAN' ? 'primary' : 'default'}
              variant={snapshot.plan.code === 'FREE' ? 'outlined' : 'filled'}
            />
          )}
        </Box>
      </AccordionSummary>
      <AccordionDetails>
        {loading && !snapshot ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
            <CircularProgress />
          </Box>
        ) : loadError && !snapshot ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void load()}>
                Повторить
              </Button>
            }
          >
            {loadError}
          </Alert>
        ) : snapshot ? (
          <Stack spacing={1.5}>
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                <Typography variant="subtitle1" fontWeight={700}>
                  {snapshot.plan.name}
                </Typography>
                {snapshot.grandfather && <Chip size="small" label="бессрочно" />}
                {!snapshot.grandfather && snapshot.periodEnd && (
                  <Chip size="small" label={`до ${fmtPlanDate(snapshot.periodEnd)}`} />
                )}
                {currentCode !== 'FREE' && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={SOURCE_LABELS[snapshot.source] ?? snapshot.source}
                  />
                )}
              </Box>
              {currentCode === 'FREE' && (
                <Typography variant="body2" color="text.secondary">
                  Бесплатный тариф «Старт»: базовые лимиты для одного объекта.
                </Typography>
              )}
            </Box>

            {!snapshot.enforced && (
              <Alert severity="info">
                Лимиты показаны справочно: ограничения пока не блокируют работу.
              </Alert>
            )}

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                gap: 1.5,
              }}
            >
              <LimitRow label="Объекты" used={snapshot.usage.objects} max={snapshot.plan.maxObjects} />
              <LimitRow label="Строки смет" used={snapshot.usage.rows} max={snapshot.plan.maxRows} />
              {snapshot.plan.maxPhotos != null ? (
                <LimitRow
                  label="Фото (активных)"
                  used={snapshot.usage.photos}
                  max={snapshot.plan.maxPhotos}
                />
              ) : (
                <LimitRow
                  label="Объём фото"
                  used={snapshot.usage.storageMb}
                  max={snapshot.plan.maxStorageMb}
                  unit="МБ"
                />
              )}
              <LimitRow
                label="PDF-экспорты за месяц"
                used={snapshot.usage.pdfUsed}
                max={snapshot.plan.maxPdfPerMonth}
              />
              <LimitRow
                label="Участники с правом записи"
                used={snapshot.usage.writers}
                max={snapshot.plan.maxWriters}
              />
              <LimitRow label="Наблюдатели" used={snapshot.usage.viewers} max={snapshot.plan.maxViewers} />
            </Box>

            <Divider sx={{ my: 0.5 }} />

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="subtitle2" fontWeight={700} sx={{ flexGrow: 1 }}>
                Тарифы
              </Typography>
              <TextField
                select
                size="small"
                label="Срок"
                value={months}
                onChange={(event) => setMonths(event.target.value)}
                sx={{ width: 130 }}
              >
                {['1', '3', '6', '12'].map((value) => (
                  <MenuItem key={value} value={value}>
                    {value} мес.
                  </MenuItem>
                ))}
              </TextField>
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
                gap: 1.5,
              }}
            >
              {plans.map((plan) => {
                const current = plan.code === snapshot.plan.code;
                const paid = plan.priceMonthly > 0;
                const total = plan.priceMonthly * Number(months);
                return (
                  <Paper
                    key={plan.code}
                    variant="outlined"
                    sx={{
                      p: 1.5,
                      borderRadius: 2,
                      borderColor: current ? 'primary.main' : 'divider',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.75,
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="subtitle2" fontWeight={700} sx={{ flexGrow: 1 }}>
                        {plan.name}
                      </Typography>
                      {current && <Chip size="small" color="primary" label="текущий" />}
                    </Box>
                    <Typography variant="h6" fontWeight={700}>
                      {paid ? `${fmtNumber(plan.priceMonthly)} ₽/мес` : 'Бесплатно'}
                    </Typography>
                    {paid && (
                      <Typography variant="caption" color="text.secondary">
                        за {months} мес: {fmtNumber(total)} ₽
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary" display="block">
                      Объектов: {plan.maxObjects}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Строк смет: {fmtNumber(plan.maxRows)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {plan.maxPhotos != null
                        ? `Фото: ${plan.maxPhotos} активных`
                        : `Фото: ${Math.round((plan.maxStorageMb ?? 0) / 1024)} ГБ`}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      PDF/мес: {plan.maxPdfPerMonth}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mb: 0.5 }}
                    >
                      Участники: {plan.maxWriters} пис. / {plan.maxViewers} набл.
                    </Typography>
                    {paid ? (
                      <Button
                        size="small"
                        variant={current ? 'contained' : 'outlined'}
                        startIcon={<MailOutlineIcon />}
                        component="a"
                        href={requestHref(plan, current ? 'Продлить' : 'Подключить')}
                        sx={{ mt: 'auto' }}
                      >
                        {current ? 'Продлить' : 'Запросить переход'}
                      </Button>
                    ) : current ? null : (
                      <Typography variant="caption" color="text.secondary">
                        Переход на «Старт» — через поддержку
                      </Typography>
                    )}
                  </Paper>
                );
              })}
            </Box>

            <Typography variant="caption" color="text.secondary">
              Онлайн-оплата подключается. Пока тариф меняет или продлевает администратор: кнопка
              откроет письмо в поддержку с выбранным тарифом и сроком.
            </Typography>
          </Stack>
        ) : null}
      </AccordionDetails>
    </Accordion>
  );
};

export default TariffSettings;
