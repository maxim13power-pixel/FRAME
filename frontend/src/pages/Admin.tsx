// frontend/src/pages/Admin.tsx
// ⭐ №457/№460/№461: админка — сводка, объявления, пользователи, тарифы.
// Доступ проверяет бэкенд (роль ADMIN); пункт меню видят только админы.
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useMobileHeader } from '../contexts/MobileHeaderContext';
import { useFeedback } from '../contexts/FeedbackContext';
import { getApiErrorMessage } from '../utils/errors';
import AnnouncementsAdminPanel from '../components/AnnouncementsAdminPanel'; // ⭐ №460
import {
  fetchAdminLimits,
  fetchAdminStats,
  fetchAdminUsers,
  previewAdminTariff,
  setAdminTariff,
} from '../services/adminService';
import type {
  AdminLimitsItem,
  AdminLimitsResponse,
  AdminStats,
  AdminUser,
  AdminUsersPage,
  AttentionFilter,
  LimitMetric,
  LimitsFilter,
  SetTariffPayload,
  TariffBase,
  TariffCode,
  TariffDurationUnit,
  TariffPlanPayload,
  TariffPreview,
  TariffReason,
} from '../services/adminService';

const TARIFF_CODES: TariffCode[] = ['FREE', 'FOREMAN', 'TEAM'];
const PLAN_LABELS: Record<TariffCode, string> = {
  FREE: 'Старт',
  FOREMAN: 'Прораб',
  TEAM: 'Бригада',
};
const REASON_LABELS: Record<TariffReason, string> = {
  PAYMENT: 'Оплата',
  PILOT: 'Пилот',
  COMPENSATION: 'Компенсация',
  SUPPORT: 'Поддержка',
};

const ATTENTION_CHIPS: { key: AttentionFilter; label: string }[] = [
  { key: 'expiring7', label: 'Истекает ≤7 дн.' },
  { key: 'expiring14', label: 'Истекает ≤14 дн.' },
  { key: 'expiring30', label: 'Истекает ≤30 дн.' },
  { key: 'expired', label: 'Истёк' },
  { key: 'noObjects', label: 'Без объектов' },
  { key: 'inactive14', label: 'Нет активности 14 дн.' },
  { key: 'inactive30', label: 'Нет активности 30 дн.' },
];

// ⭐ №463: подписи метрик лимитов для отчёта «готовность к лимитам».
const LIMIT_LABELS: Record<LimitMetric, string> = {
  objects: 'Объекты',
  rows: 'Строки смет',
  photos: 'Фото',
  storageMb: 'Объём фото, МБ',
  pdf: 'PDF/мес',
  writers: 'Писатели',
  viewers: 'Наблюдатели',
};

const LIMITS_FILTER_CHIPS: { key: LimitsFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'over', label: 'Превышен' },
  { key: 'near', label: '≥80%' },
];

// Цель диалога тарифа: достаточно id/email/имени/тарифа (подходит и пользователь, и строка лимитов).
type TariffTarget = {
  id: number;
  email: string | null;
  fullName: string;
  plan: { code: TariffCode; reason?: TariffReason | null };
};

const newRequestKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const formatDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU');
};

const formatPlanDate = (iso: string | null | undefined) => {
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

const formatDateTime = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
};

const MetricCard: React.FC<{ label: string; value: number | string }> = ({ label, value }) => (
  <Paper sx={{ p: 2, borderRadius: 2 }}>
    <Typography variant="h5" fontWeight={700}>
      {value}
    </Typography>
    <Typography variant="body2" color="text.secondary">
      {label}
    </Typography>
  </Paper>
);

const Admin: React.FC = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { success, error: notifyError } = useFeedback();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');

  const [pageData, setPageData] = useState<AdminUsersPage | null>(null);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [attention, setAttention] = useState<AttentionFilter | null>(null);
  const [page, setPage] = useState(1);

  // ⭐ №463: отчёт «готовность к лимитам»
  const [limits, setLimits] = useState<AdminLimitsResponse | null>(null);
  const [limitsLoading, setLimitsLoading] = useState(true);
  const [limitsError, setLimitsError] = useState('');
  const [limitsFilter, setLimitsFilter] = useState<LimitsFilter>('all');

  const [tariffUser, setTariffUser] = useState<TariffTarget | null>(null);
  const [tariffCode, setTariffCode] = useState<TariffCode>('FOREMAN');
  const [tariffReason, setTariffReason] = useState<TariffReason>('PILOT');
  const [tariffDuration, setTariffDuration] = useState('1');
  const [tariffNote, setTariffNote] = useState('');
  const [tariffBaseOverride, setTariffBaseOverride] = useState<TariffBase | null>(null);
  const [tariffPreview, setTariffPreview] = useState<TariffPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [confirmRequired, setConfirmRequired] = useState<{
    code: string;
    message: string;
    lostDays: number;
  } | null>(null);
  const [confirmEmailInput, setConfirmEmailInput] = useState('');
  const [savingTariff, setSavingTariff] = useState(false);

  const tariffUnit: TariffDurationUnit = tariffReason === 'SUPPORT' ? 'DAY' : 'MONTH';

  useMobileHeader({ title: 'Админка' });

  const planName = (code: string) =>
    stats?.subscriptions.byPlan.find((p) => p.code === code)?.name ??
    PLAN_LABELS[code as TariffCode] ??
    code;

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      setStats(await fetchAdminStats());
    } catch (err: unknown) {
      setStatsError(getApiErrorMessage(err, 'Не удалось загрузить сводку'));
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError('');
    try {
      setPageData(await fetchAdminUsers({ search, page, attention }));
    } catch (err: unknown) {
      setUsersError(getApiErrorMessage(err, 'Не удалось загрузить пользователей'));
    } finally {
      setUsersLoading(false);
    }
  }, [search, page, attention]);

  const loadLimits = useCallback(async () => {
    setLimitsLoading(true);
    setLimitsError('');
    try {
      setLimits(await fetchAdminLimits(limitsFilter));
    } catch (err: unknown) {
      setLimitsError(getApiErrorMessage(err, 'Не удалось загрузить лимиты'));
    } finally {
      setLimitsLoading(false);
    }
  }, [limitsFilter]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    void loadLimits();
  }, [loadLimits]);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const next = searchInput.trim();
    if (next === search && page === 1) {
      void loadUsers();
      return;
    }
    setPage(1);
    setSearch(next);
  };

  const toggleAttention = (filter: AttentionFilter) => {
    setPage(1);
    setAttention((prev) => (prev === filter ? null : filter));
  };

  const buildTariffPayload = useCallback((): TariffPlanPayload | null => {
    if (!tariffUser) return null;
    const note = tariffNote.trim() || null;
    if (tariffCode === 'FREE') return { code: 'FREE', reasonNote: note };
    const duration = Number(tariffDuration);
    return {
      code: tariffCode,
      reason: tariffReason,
      duration: Number.isFinite(duration) ? duration : undefined,
      durationUnit: tariffUnit,
      reasonNote: note,
      ...(tariffBaseOverride ? { base: tariffBaseOverride } : {}),
    };
  }, [
    tariffUser,
    tariffCode,
    tariffReason,
    tariffDuration,
    tariffUnit,
    tariffNote,
    tariffBaseOverride,
  ]);

  // Предпросмотр «было → станет» (с дебаунсом при вводе)
  useEffect(() => {
    if (!tariffUser) return;
    const payload = buildTariffPayload();
    if (!payload) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError('');
      previewAdminTariff(tariffUser.id, payload)
        .then((preview) => {
          if (!cancelled) setTariffPreview(preview);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setTariffPreview(null);
            setPreviewError(getApiErrorMessage(err, 'Проверьте параметры тарифа'));
          }
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tariffUser, buildTariffPayload]);

  const touchTariffForm = () => {
    setPreviewLoading(true);
    setConfirmRequired(null);
    setConfirmEmailInput('');
    setRequestKey(newRequestKey());
  };

  const openTariff = (user: TariffTarget) => {
    const defaultReason: TariffReason =
      user.plan.code !== 'FREE' && user.plan.reason === 'PAYMENT' ? 'PAYMENT' : 'PILOT';
    setTariffUser(user);
    setTariffCode(user.plan.code === 'FREE' ? 'FOREMAN' : user.plan.code);
    setTariffReason(defaultReason);
    setTariffDuration('1');
    setTariffNote('');
    setTariffBaseOverride(null);
    setTariffPreview(null);
    setPreviewError('');
    setConfirmRequired(null);
    setConfirmEmailInput('');
    setRequestKey(newRequestKey());
  };

  const confirmTarget = tariffUser
    ? (tariffUser.email ?? String(tariffUser.id)).trim().toLowerCase()
    : '';
  const confirmMatches =
    confirmTarget.length > 0 && confirmEmailInput.trim().toLowerCase() === confirmTarget;
  const needsConfirm = Boolean(confirmRequired || tariffPreview?.needsConfirm);

  const handleGrant = async () => {
    if (!tariffUser) return;
    const payload = buildTariffPayload();
    if (!payload) return;
    if (tariffCode !== 'FREE') {
      const duration = Number(tariffDuration);
      const max = tariffReason === 'SUPPORT' ? 14 : 60;
      if (!Number.isInteger(duration) || duration < 1 || duration > max) {
        notifyError(
          tariffReason === 'SUPPORT'
            ? 'Срок для «Поддержки»: целое число от 1 до 14 дней'
            : 'Срок: целое число от 1 до 60 месяцев',
        );
        return;
      }
      if (
        (tariffReason === 'PAYMENT' || tariffReason === 'COMPENSATION') &&
        !tariffNote.trim()
      ) {
        notifyError(
          tariffReason === 'PAYMENT'
            ? 'Укажите № платежа / договорённость'
            : 'Укажите, за что / кто согласовал компенсацию',
        );
        return;
      }
    } else if (tariffNote.trim().length < 3) {
      notifyError('Укажите причину отмены (минимум 3 символа)');
      return;
    }
    if (!tariffPreview) {
      notifyError('Дождитесь предпросмотра тарифа');
      return;
    }
    if (needsConfirm && !confirmMatches) {
      notifyError(`Введите ${tariffUser.email ?? 'ID пользователя'} для подтверждения`);
      return;
    }
    setSavingTariff(true);
    try {
      const body: SetTariffPayload = {
        ...payload,
        base: tariffPreview.base ?? undefined,
        idempotencyKey: requestKey || newRequestKey(),
        ...(needsConfirm
          ? { allowShorten: true, confirmEmail: confirmEmailInput.trim() }
          : {}),
      };
      const result = await setAdminTariff(tariffUser.id, body);
      success(
        result.action === 'CANCEL'
          ? `Тариф сброшен на «Старт»: ${tariffUser.email ?? tariffUser.fullName}`
          : `Тариф «${planName(result.plan.code)}» выдан: ${tariffUser.email ?? tariffUser.fullName}`,
      );
      setTariffUser(null);
      void loadStats();
      void loadUsers();
      void loadLimits();
    } catch (err: unknown) {
      const response = (
        err as {
          response?: {
            status?: number;
            data?: {
              code?: string;
              message?: string;
              lostDays?: number;
              requiresEmailConfirm?: boolean;
            };
          };
        }
      )?.response;
      if (response?.status === 409 && response.data?.requiresEmailConfirm) {
        setConfirmRequired({
          code: response.data.code ?? 'CONFIRM_REQUIRED',
          message: response.data.message ?? 'Требуется подтверждение',
          lostDays: response.data.lostDays ?? 0,
        });
        setConfirmEmailInput('');
        return;
      }
      notifyError(getApiErrorMessage(err, 'Не удалось изменить тариф'));
    } finally {
      setSavingTariff(false);
    }
  };

  const planSummary = (user: AdminUser) => {
    if (user.plan.grandfather) return 'бессрочно (grandfather)';
    if (user.plan.periodEnd) return `до ${formatPlanDate(user.plan.periodEnd)}`;
    return user.plan.code === 'FREE' ? '' : 'срок не задан';
  };
  const planReasonLabel = (user: AdminUser) =>
    user.plan.code !== 'FREE' && user.plan.reason ? REASON_LABELS[user.plan.reason] : '';
  const noteLabel =
    tariffReason === 'PAYMENT'
      ? '№ платежа / договорённость'
      : tariffReason === 'COMPENSATION'
        ? 'За что / кто согласовал'
        : 'Комментарий (необязательно)';
  const currentPlanText = tariffPreview
    ? `${planName(tariffPreview.current.code)}${
        tariffPreview.current.periodEnd
          ? ` до ${formatPlanDate(tariffPreview.current.periodEnd)}`
          : tariffPreview.current.grandfather
            ? ' (бессрочно)'
            : ''
      }`
    : '';
  const previewHeadline = tariffPreview
    ? tariffPreview.action === 'CANCEL'
      ? `Было: ${currentPlanText} → Старт сейчас`
      : `Было: ${currentPlanText} → Станет: ${planName(tariffPreview.code)} до ${formatPlanDate(
          tariffPreview.newPeriodEnd,
        )}`
    : '';
  const confirmMessage =
    confirmRequired?.message ??
    (tariffPreview?.action === 'CANCEL'
      ? `Старт сейчас: сгорит ${tariffPreview.lostDays} дн. — введите email пользователя для подтверждения`
      : tariffPreview?.grandfatherWillBeRemoved && !tariffPreview.willShorten
        ? 'Бессрочный тариф (grandfather) будет снят — введите email пользователя для подтверждения'
        : tariffPreview?.willShorten
          ? `Срок уменьшится на ${tariffPreview.lostDays} дн. — введите email пользователя для подтверждения`
          : '');
  const confirmTargetLabel = tariffUser?.email ?? 'ID пользователя';

  // ⭐ №463: «факт / лимит» одной строкой (для лимитов, которых нет — просто факт)
  const limitValue = (item: AdminLimitsItem, metric: LimitMetric) => {
    const max = item.limits[metric];
    return max == null ? `${item.usage[metric]}` : `${item.usage[metric]} / ${max}`;
  };
  // ⭐ №470: на платных показываем и количество фото, и объём: «31 фото · 2 МБ / 15 360 МБ».
  const photoValue = (item: AdminLimitsItem) => {
    const photos = `${item.usage.photos.toLocaleString('ru-RU')} фото`;
    if (item.limits.photos != null) {
      return `${photos} / ${item.limits.photos.toLocaleString('ru-RU')} фото`;
    }
    return item.limits.storageMb != null
      ? `${photos} · ${item.usage.storageMb.toLocaleString('ru-RU')} МБ / ${item.limits.storageMb.toLocaleString('ru-RU')} МБ`
      : `${photos} · ${item.usage.storageMb.toLocaleString('ru-RU')} МБ`;
  };
  const openLimitsTariff = (item: AdminLimitsItem) =>
    openTariff({
      id: item.userId,
      email: item.email,
      fullName: item.fullName,
      plan: item.plan,
    });

  return (
    <Box sx={{ mt: -1.5, maxWidth: 1400, mx: 'auto', width: '100%' }}>
      {!isMobile && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="h4">Админка</Typography>
          <Typography variant="body2" color="text.secondary">
            Пульт управления: пользователи, активность, тарифы.
          </Typography>
        </Box>
      )}

      <Stack spacing={2} sx={{ mb: 3 }}>
        {statsError && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void loadStats()}>
                Повторить
              </Button>
            }
          >
            {statsError}
          </Alert>
        )}
        {statsLoading && !stats ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : stats ? (
          <>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  md: 'repeat(4, minmax(0, 1fr))',
                },
                gap: 1.5,
              }}
            >
              <MetricCard label="Пользователей" value={stats.users.total} />
              <MetricCard label="Новые за 7 дней" value={stats.users.new7d} />
              <MetricCard label="Новые за 30 дней" value={stats.users.new30d} />
              <MetricCard label="Объектов" value={stats.objects} />
              <MetricCard label="Проектов" value={stats.projects} />
              <MetricCard label="Строк смет" value={stats.materials} />
              <MetricCard label="Фиксаций объёмов" value={stats.fixations} />
              <MetricCard label="Фото (всего)" value={stats.photos} />
            </Box>
            <Paper sx={{ p: 2, borderRadius: 2 }}>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                Действующие тарифы
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
                  gap: 1.5,
                }}
              >
                {stats.subscriptions.byPlan.map((plan) => (
                  <Box
                    key={plan.code}
                    sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}
                  >
                    <Typography variant="h6" fontWeight={700}>
                      {plan.count}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {plan.name}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Paper>
          </>
        ) : null}
      </Stack>

      <AnnouncementsAdminPanel />

      {/* ⭐ №463: лимиты — факт против лимита, «кого бы заблокировало» */}
      <Paper sx={{ p: 2, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
          <Typography variant="h6" fontWeight={700} sx={{ flexGrow: 1 }}>
            Лимиты тарифов
          </Typography>
          {limits && (
            <Chip
              size="small"
              variant="outlined"
              color={
                limits.mode === 'on' ? 'error' : limits.mode === 'shadow' ? 'warning' : 'default'
              }
              label={
                limits.mode === 'on'
                  ? 'режим: блокируем'
                  : limits.mode === 'shadow'
                    ? 'режим: shadow (только считаем)'
                    : 'режим: выключен'
              }
            />
          )}
        </Box>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
          Факт против лимита по действующему тарифу. Кто уже сверх бесплатного — тёплые лиды на
          платный тариф.
        </Typography>

        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 1.5 }}>
          {LIMITS_FILTER_CHIPS.map((chip) => {
            const count =
              chip.key === 'all'
                ? (limits?.counts.total ?? 0)
                : chip.key === 'over'
                  ? (limits?.counts.over ?? 0)
                  : (limits?.counts.near ?? 0);
            const active = limitsFilter === chip.key;
            return (
              <Chip
                key={chip.key}
                size="small"
                clickable
                label={`${chip.label} (${count})`}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => setLimitsFilter(chip.key)}
              />
            );
          })}
        </Box>

        {limitsError && (
          <Alert
            severity="error"
            sx={{ mb: 1.5 }}
            action={
              <Button color="inherit" size="small" onClick={() => void loadLimits()}>
                Повторить
              </Button>
            }
          >
            {limitsError}
          </Alert>
        )}

        {limitsLoading && !limits ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : limits && limits.items.length > 0 ? (
          isMobile ? (
            <Stack spacing={1.25}>
              {limits.items.map((item) => (
                <Paper key={item.userId} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <Typography fontWeight={600} noWrap sx={{ flexGrow: 1, minWidth: 0 }}>
                      {item.email ?? 'без email'}
                    </Typography>
                    <Chip
                      size="small"
                      label={item.plan.name}
                      variant={item.plan.code === 'FREE' ? 'outlined' : 'filled'}
                      color={item.plan.code === 'FREE' ? 'default' : 'primary'}
                    />
                  </Box>
                  <LinearProgress
                    variant="determinate"
                    value={Math.min(100, item.maxPercent)}
                    color={
                      item.over.length > 0
                        ? 'error'
                        : item.near.length > 0
                          ? 'warning'
                          : 'primary'
                    }
                    sx={{ height: 6, borderRadius: 3, my: 0.75 }}
                  />
                  <Typography variant="caption" color="text.secondary" display="block">
                    Загрузка: {item.maxPercent}%
                  </Typography>
                  {item.over.map((metric) => (
                    <Typography key={metric} variant="caption" color="error.main" display="block">
                      {LIMIT_LABELS[metric]}: {limitValue(item, metric)} — превышен
                    </Typography>
                  ))}
                  {item.near.map((metric) => (
                    <Typography
                      key={metric}
                      variant="caption"
                      color="warning.main"
                      display="block"
                    >
                      {LIMIT_LABELS[metric]}: {limitValue(item, metric)}
                    </Typography>
                  ))}
                  <Button
                    size="small"
                    variant="outlined"
                    fullWidth
                    sx={{ mt: 1 }}
                    onClick={() => openLimitsTariff(item)}
                  >
                    {item.plan.code !== 'FREE' ? 'Продлить / изменить' : 'Выдать тариф'}
                  </Button>
                </Paper>
              ))}
            </Stack>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Email</TableCell>
                    <TableCell>Тариф</TableCell>
                    <TableCell align="right">Объекты</TableCell>
                    <TableCell align="right">Строки смет</TableCell>
                    <TableCell align="right">Фото / объём</TableCell>
                    <TableCell align="right">PDF/мес</TableCell>
                    <TableCell>Загрузка</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {limits.items.map((item) => {
                    const cell = (metric: LimitMetric, over: boolean) => (
                      <Typography
                        variant="body2"
                        component="span"
                        color={over ? 'error.main' : 'text.primary'}
                        fontWeight={over ? 700 : 400}
                      >
                        {metric === 'photos' ? photoValue(item) : limitValue(item, metric)}
                      </Typography>
                    );
                    return (
                      <TableRow
                        key={item.userId}
                        hover
                        sx={
                          item.over.length > 0
                            ? { bgcolor: 'rgba(211, 47, 47, 0.05)' }
                            : undefined
                        }
                      >
                        <TableCell>{item.email ?? '—'}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={item.plan.name}
                            variant={item.plan.code === 'FREE' ? 'outlined' : 'filled'}
                            color={item.plan.code === 'FREE' ? 'default' : 'primary'}
                          />
                        </TableCell>
                        <TableCell align="right">
                          {cell('objects', item.over.includes('objects'))}
                        </TableCell>
                        <TableCell align="right">{cell('rows', item.over.includes('rows'))}</TableCell>
                        <TableCell align="right">
                          {cell(
                            'photos',
                            item.over.includes('photos') || item.over.includes('storageMb'),
                          )}
                        </TableCell>
                        <TableCell align="right">{cell('pdf', item.over.includes('pdf'))}</TableCell>
                        <TableCell sx={{ minWidth: 130 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <LinearProgress
                              variant="determinate"
                              value={Math.min(100, item.maxPercent)}
                              color={
                                item.over.length > 0
                                  ? 'error'
                                  : item.near.length > 0
                                    ? 'warning'
                                    : 'primary'
                              }
                              sx={{ height: 6, borderRadius: 3, flexGrow: 1, minWidth: 60 }}
                            />
                            <Typography variant="caption" color="text.secondary">
                              {item.maxPercent}%
                            </Typography>
                          </Box>
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => openLimitsTariff(item)}
                          >
                            {item.plan.code !== 'FREE' ? 'Продлить / изменить' : 'Выдать тариф'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
            {limitsFilter === 'over'
              ? 'Никто не превышает лимиты'
              : limitsFilter === 'near'
                ? 'Никто не подошёл к 80% лимита'
                : 'Пока нет аккаунтов с объектами или платным тарифом'}
          </Typography>
        )}
      </Paper>

      <Paper sx={{ p: 2, borderRadius: 2 }}>
        <Box
          component="form"
          onSubmit={handleSearch}
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            gap: 1,
            alignItems: { sm: 'center' },
            mb: 1.5,
          }}
        >
          <Typography variant="h6" fontWeight={700} sx={{ flexGrow: 1 }}>
            Пользователи
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <TextField
              size="small"
              placeholder="Поиск по email или имени"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              sx={{ minWidth: { xs: 0, sm: 260 }, flexGrow: 1 }}
            />
            <Button
              type="submit"
              variant="outlined"
              startIcon={<SearchIcon />}
              disabled={usersLoading}
            >
              Найти
            </Button>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 1.5 }}>
          <Typography variant="caption" color="text.secondary" sx={{ width: '100%' }}>
            Требует внимания — нажмите, чтобы отфильтровать:
          </Typography>
          {ATTENTION_CHIPS.map((chip) => {
            const count = pageData?.attention?.[chip.key] ?? 0;
            const active = attention === chip.key;
            return (
              <Chip
                key={chip.key}
                size="small"
                clickable
                label={`${chip.label} (${count})`}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => toggleAttention(chip.key)}
              />
            );
          })}
          {attention && (
            <Chip
              size="small"
              label="Сбросить фильтр"
              variant="outlined"
              onClick={() => {
                setPage(1);
                setAttention(null);
              }}
            />
          )}
        </Box>

        {usersError && (
          <Alert
            severity="error"
            sx={{ mb: 1.5 }}
            action={
              <Button color="inherit" size="small" onClick={() => void loadUsers()}>
                Повторить
              </Button>
            }
          >
            {usersError}
          </Alert>
        )}

        {usersLoading && !pageData ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
            <CircularProgress />
          </Box>
        ) : pageData && pageData.items.length > 0 ? (
          isMobile ? (
            <Stack spacing={1.5}>
              {pageData.items.map((user) => (
                <Paper key={user.id} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <Typography fontWeight={600} noWrap sx={{ flexGrow: 1, minWidth: 0 }}>
                      {user.email ?? 'без email'}
                    </Typography>
                    <Chip
                      size="small"
                      label={user.plan.name}
                      variant={user.plan.code === 'FREE' ? 'outlined' : 'filled'}
                      color={user.plan.code === 'FREE' ? 'default' : 'primary'}
                    />
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {user.fullName}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Регистрация: {formatDate(user.createdAt)} · Объектов: {user.objectsCount}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Активность: {formatDateTime(user.lastActivity)}
                  </Typography>
                  {user.plan.code !== 'FREE' && (
                    <Typography variant="caption" color="text.secondary" display="block">
                      {user.plan.grandfather
                        ? 'Тариф бессрочный (grandfather)'
                        : `Тариф ${planSummary(user)}`}
                      {planReasonLabel(user) ? ` · основание: ${planReasonLabel(user)}` : ''}
                    </Typography>
                  )}
                  <Button
                    size="small"
                    variant="outlined"
                    fullWidth
                    sx={{ mt: 1 }}
                    onClick={() => openTariff(user)}
                  >
                    {user.plan.code !== 'FREE' ? 'Продлить / изменить' : 'Выдать тариф'}
                  </Button>
                </Paper>
              ))}
            </Stack>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Email</TableCell>
                    <TableCell>Имя</TableCell>
                    <TableCell>Регистрация</TableCell>
                    <TableCell>Тариф</TableCell>
                    <TableCell align="right">Объектов</TableCell>
                    <TableCell>Активность</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pageData.items.map((user) => (
                    <TableRow key={user.id} hover>
                      <TableCell>{user.email ?? '—'}</TableCell>
                      <TableCell>{user.fullName}</TableCell>
                      <TableCell>{formatDate(user.createdAt)}</TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip
                            size="small"
                            label={user.plan.name}
                            variant={user.plan.code === 'FREE' ? 'outlined' : 'filled'}
                            color={user.plan.code === 'FREE' ? 'default' : 'primary'}
                          />
                          {user.plan.code !== 'FREE' && (
                            <Typography variant="caption" color="text.secondary">
                              {planSummary(user)}
                              {planReasonLabel(user) ? ` · ${planReasonLabel(user)}` : ''}
                            </Typography>
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell align="right">{user.objectsCount}</TableCell>
                      <TableCell>{formatDateTime(user.lastActivity)}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => openTariff(user)}
                        >
                          {user.plan.code !== 'FREE' ? 'Продлить / изменить' : 'Выдать тариф'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
            {search
              ? 'Пользователи не найдены'
              : attention
                ? 'По этому фильтру никого нет'
                : 'Пользователей пока нет'}
          </Typography>
        )}

        {pageData && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              flexWrap: 'wrap',
              mt: 2,
            }}
          >
            <Typography variant="caption" color="text.secondary">
              Всего: {pageData.total} · стр. {pageData.page} из {pageData.totalPages}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                size="small"
                variant="outlined"
                disabled={page <= 1 || usersLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Назад
              </Button>
              <Button
                size="small"
                variant="outlined"
                disabled={page >= pageData.totalPages || usersLoading}
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </Button>
            </Box>
          </Box>
        )}
      </Paper>
      <Dialog
        open={!!tariffUser}
        onClose={() => {
          if (!savingTariff) setTariffUser(null);
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Выдать / продлить тариф</DialogTitle>
        {tariffUser && (
          <>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 2 }}>
                {tariffUser.fullName} · {tariffUser.email ?? 'без email'}
              </Typography>
              <Stack spacing={2}>
                <TextField
                  select
                  label="Тариф"
                  value={tariffCode}
                  onChange={(event) => {
                    setTariffCode(event.target.value as TariffCode);
                    setTariffBaseOverride(null);
                    touchTariffForm();
                  }}
                  fullWidth
                >
                  {TARIFF_CODES.map((code) => (
                    <MenuItem key={code} value={code}>
                      {planName(code)}
                    </MenuItem>
                  ))}
                </TextField>
                {tariffCode === 'FREE' ? (
                  <TextField
                    label="Причина отмены"
                    value={tariffNote}
                    onChange={(event) => {
                      setTariffNote(event.target.value);
                      touchTariffForm();
                    }}
                    required
                    inputProps={{ maxLength: 120 }}
                    helperText="Обязательно: почему снимаем тариф (до 120 символов, без ПДн)"
                    fullWidth
                  />
                ) : (
                  <>
                    <TextField
                      select
                      label="Основание"
                      value={tariffReason}
                      onChange={(event) => {
                        const next = event.target.value as TariffReason;
                        setTariffReason(next);
                        setTariffDuration(next === 'SUPPORT' ? '7' : '1');
                        setTariffBaseOverride(null);
                        touchTariffForm();
                      }}
                      fullWidth
                    >
                      {(Object.keys(REASON_LABELS) as TariffReason[]).map((reason) => (
                        <MenuItem key={reason} value={reason}>
                          {REASON_LABELS[reason]}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      label={tariffReason === 'SUPPORT' ? 'Срок, дней' : 'Срок, месяцев'}
                      type="number"
                      value={tariffDuration}
                      onChange={(event) => {
                        setTariffDuration(event.target.value);
                        touchTariffForm();
                      }}
                      inputProps={{ min: 1, max: tariffReason === 'SUPPORT' ? 14 : 60 }}
                      helperText={
                        tariffReason === 'SUPPORT'
                          ? 'От 1 до 14 дней (до конца дня МСК)'
                          : tariffReason === 'PILOT'
                            ? 'От 1 до 60 месяцев; больше 2 — только с проверкой'
                            : 'От 1 до 60 календарных месяцев (31.01 + 1 → 28/29.02)'
                      }
                      fullWidth
                    />
                    <TextField
                      label={noteLabel}
                      value={tariffNote}
                      onChange={(event) => {
                        setTariffNote(event.target.value);
                        touchTariffForm();
                      }}
                      required={
                        tariffReason === 'PAYMENT' || tariffReason === 'COMPENSATION'
                      }
                      inputProps={{ maxLength: 120 }}
                      helperText="До 120 символов; без ФИО, телефонов, паспортных данных"
                      fullWidth
                    />
                    {tariffPreview && (
                      <FormControl>
                        <FormLabel sx={{ fontSize: '0.85rem' }}>База расчёта срока</FormLabel>
                        <RadioGroup
                          row
                          value={tariffBaseOverride ?? tariffPreview.base ?? 'NOW'}
                          onChange={(event) => {
                            setTariffBaseOverride(event.target.value as TariffBase);
                            touchTariffForm();
                          }}
                        >
                          <FormControlLabel
                            value="EXPIRE"
                            disabled={!tariffPreview.canExpire}
                            control={<Radio size="small" />}
                            label="Продлить от даты окончания"
                          />
                          <FormControlLabel
                            value="NOW"
                            control={<Radio size="small" />}
                            label="От сегодня"
                          />
                        </RadioGroup>
                      </FormControl>
                    )}
                  </>
                )}
                {previewLoading && (
                  <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={20} />
                  </Box>
                )}
                {previewError && <Alert severity="warning">{previewError}</Alert>}
                {tariffPreview && (
                  <Alert severity={tariffPreview.needsConfirm ? 'warning' : 'info'} icon={false}>
                    <Typography variant="body2" fontWeight={600}>
                      {previewHeadline}
                    </Typography>
                    {tariffPreview.action === 'GRANT' && (
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                        +{tariffPreview.duration}{' '}
                        {tariffPreview.durationUnit === 'DAY' ? 'дн.' : 'мес.'} · база:{' '}
                        {tariffPreview.base === 'EXPIRE' ? 'дата окончания' : 'от сегодня'}
                        {tariffPreview.remainingDays > 0
                          ? ` · остаток ${tariffPreview.remainingDays} дн.`
                          : ''}
                      </Typography>
                    )}
                    {tariffPreview.lostDays > 0 && (
                      <Typography
                        variant="caption"
                        color="error.main"
                        display="block"
                        sx={{ mt: 0.5 }}
                      >
                        Сгорит {tariffPreview.lostDays} дн.
                      </Typography>
                    )}
                    {tariffPreview.warnings.map((warning) => (
                      <Typography
                        key={warning}
                        variant="caption"
                        display="block"
                        sx={{ mt: 0.5, color: 'warning.dark' }}
                      >
                        • {warning}
                      </Typography>
                    ))}
                  </Alert>
                )}
                {needsConfirm && (
                  <Alert severity="warning">
                    <Typography variant="body2" fontWeight={600}>
                      {confirmMessage}
                    </Typography>
                    <TextField
                      size="small"
                      fullWidth
                      sx={{ mt: 1, bgcolor: 'background.paper' }}
                      label={`Введите ${confirmTargetLabel} для подтверждения`}
                      value={confirmEmailInput}
                      onChange={(event) => setConfirmEmailInput(event.target.value)}
                      error={confirmEmailInput.length > 0 && !confirmMatches}
                      helperText={
                        confirmMatches
                          ? 'Подтверждено'
                          : 'Точно как email пользователя (без учёта регистра)'
                      }
                    />
                  </Alert>
                )}
              </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
              <Button onClick={() => setTariffUser(null)} disabled={savingTariff}>
                Отмена
              </Button>
              <Button
                variant="contained"
                color={tariffCode === 'FREE' ? 'warning' : 'primary'}
                onClick={() => void handleGrant()}
                disabled={
                  savingTariff ||
                  previewLoading ||
                  !tariffPreview ||
                  (needsConfirm && !confirmMatches)
                }
              >
                {savingTariff
                  ? 'Сохраняем…'
                  : tariffCode === 'FREE'
                    ? 'Сбросить на Старт'
                    : 'Сохранить'}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Box>
  );
};

export default Admin;
