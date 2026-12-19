import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box, Typography, Paper, Stack, LinearProgress, Chip, Button, ButtonBase,
  CircularProgress, Alert, Divider, useMediaQuery, useTheme,
} from '@mui/material';
import HomeWorkIcon from '@mui/icons-material/HomeWork';
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartment';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import RefreshIcon from '@mui/icons-material/Refresh';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary'; // ⭐ №231
import EditIcon from '@mui/icons-material/Edit'; // ⭐ №231
import { useAuth } from '../contexts/AuthContext';
import NotificationsBell from '../components/NotificationsBell'; // ⭐ №460
import { useMobileHeader } from '../contexts/MobileHeaderContext';
import { useFeedback } from '../contexts/FeedbackContext'; // ⭐ №309: одобрение заявок
import { fetchDashboardSummary, fetchNoPriceItems } from '../services/dashboardService';
import type { DashboardSummary } from '../services/dashboardService';
// ⭐ №309: входящие заявки на право создавать проекты
import {
  approveAccessRequest,
  fetchIncomingAccessRequests,
  rejectAccessRequest,
} from '../services/accessRequestService';
import type { AccessRequestData } from '../services/accessRequestService';
import { fetchPhotoBlob, fetchPhotoLibrary } from '../services/photoService'; // ⭐ №230 / №256
import type { MaterialPhotoData, PhotoFeedItem } from '../services/photoService';
import PhotoViewerDialog from '../components/PhotoViewerDialog'; // ⭐ №230
import PhotoFeedGalleryDialog from '../components/PhotoFeedGalleryDialog'; // ⭐ №256
import { parseDecimal } from '../utils/decimal'; // 🔒 P1-3: бэкенд отдаёт Decimal строкой
import { getApiErrorMessage } from '../utils/errors'; // ⭐ №282: внятная причина сбоя загрузки
// ⭐ №305: фото/фиксации с других устройств подтягиваем без F5
import { useRefreshOnFocus } from '../hooks/useRefreshOnFocus';

// 🔒 Шаг 103 (P1-3): принимаем number | string — Decimal с бэкенда приходит строкой
const fmtMoney = (v: number | string) =>
  Math.round(parseDecimal(v)).toLocaleString('ru-RU');
/** ⭐ №244: «1 740 ₽» — валюта не переносится (разряды ru-RU уже с NBSP) */
const rub = (v: number | string) => `${fmtMoney(v)}\u00A0₽`;
/** ⭐ №244: большие проценты с разрядами: 110866.3 → «110 866,3» */
const pct = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const DAY_LABELS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
/** ⭐ №231: сколько последних фото показываем на Главной */
const FEED_LIMIT = 12;
// ⭐ №310–№312: «Горит на неделе», «Последние фиксации» и «Без расценки» —
// по 5 строк, остальное по кнопке «Показать все»
const HOME_VISIBLE_ROWS = 5;
// ⭐ №173: дату из API («YYYY-MM-DD») разбираем как UTC-полночь и берём UTC-день:
// new Date('2026-10-19') в западных зонах даёт 18-е число и подпись «съезжает».
const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return DAY_LABELS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
/** «19 окт.» по ISO-дате без сдвига часового пояса */
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  });
};
/** Подпись диапазона недели: «19 окт. — 25 окт.» */
const weekRange = (days: string[]) =>
  days.length ? `${shortDate(days[0])} — ${shortDate(days[days.length - 1])}` : '';
/** Русские склонения: 1 фиксация / 2 фиксации / 5 фиксаций */
const plural = (n: number, one: string, few: string, many: string) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};
const daysLeft = (iso: string) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const end = new Date(iso); end.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - today.getTime()) / 86400000);
};
const timeAgo = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч назад`;
  return `${Math.floor(h / 24)} дн назад`;
};
/** ⭐ №230: подпись даты в ленте фото («8 нояб.») */
const photoDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

const Home: React.FC = () => {
  const navigate = useNavigate();
  const { token } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // ⭐ №230: лента последних фото по доступным объектам
  const [feedPhotos, setFeedPhotos] = useState<PhotoFeedItem[]>([]);
  const [feedThumbs, setFeedThumbs] = useState<Record<number, string>>({});
  const [photoTotal, setPhotoTotal] = useState(0);
  const [photoLibraryOpen, setPhotoLibraryOpen] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<MaterialPhotoData | null>(null);
  const feedUrlsRef = useRef<Record<number, string>>({});
  // ⭐ №231: полный список «Без расценки» (в сводке только 5 позиций)
  const [noPriceAll, setNoPriceAll] = useState<DashboardSummary['noPrice'] | null>(null);
  const [noPriceLoading, setNoPriceLoading] = useState(false);
  // ⭐ №310/№311: «Последние фиксации» — 5 на экране, остальное по кнопке (данные уже в сводке)
  const [fixesExpanded, setFixesExpanded] = useState(false);
  // ⭐ №312: «Горит на неделе» — та же логика: 5 строк и кнопка «Показать все»
  const [hotExpanded, setHotExpanded] = useState(false);
  // ⭐ №309: заявки на право создавать проекты — показываем админу объекта
  const [requests, setRequests] = useState<AccessRequestData[]>([]);
  const [requestBusyId, setRequestBusyId] = useState<number | null>(null);
  const feedback = useFeedback();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  // ⭐ №460: колокольчик объявлений — на мобилке в шапке справа, на десктопе над «Расчёт по всем объектам»
  const notificationsBell = useMemo(() => <NotificationsBell />, []);

  useMobileHeader({ title: 'Главная', trailing: isMobile ? notificationsBell : undefined });

  // Лента не критична для Главной: ошибки глотаем, дашборд показываем в любом случае
  const loadFeed = async () => {
    try {
      const page = await fetchPhotoLibrary(FEED_LIMIT);
      const list = page.items;
      setPhotoTotal(page.total);
      const pairs = await Promise.all(
        list.map(async (p) => {
          try {
            const blob = await fetchPhotoBlob(p.id, p.hasThumb ? 'thumb' : 'full');
            return [p.id, URL.createObjectURL(blob)] as const;
          } catch {
            return null;
          }
        }),
      );
      const next: Record<number, string> = {};
      pairs.forEach((pair) => {
        if (pair) next[pair[0]] = pair[1];
      });
      Object.values(feedUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      feedUrlsRef.current = next;
      setFeedPhotos(list);
      setFeedThumbs(next);
    } catch {
      setFeedPhotos([]);
      setPhotoTotal(0);
    }
  };

  // ⭐ №231: раскрыть/свернуть все позиции «Без расценки»
  const toggleNoPrice = async () => {
    if (noPriceAll) {
      setNoPriceAll(null);
      return;
    }
    try {
      setNoPriceLoading(true);
      setNoPriceAll(await fetchNoPriceItems(200));
    } catch (e) {
      console.error(e);
    } finally {
      setNoPriceLoading(false);
    }
  };

  // ⭐ №309: входящие заявки — не критично для Главной, ошибки глотаем
  const loadRequests = async () => {
    try {
      setRequests(await fetchIncomingAccessRequests('PENDING'));
    } catch {
      // нет прав/сети — просто не показываем блок
    }
  };

  const load = async () => {
    if (!token) return;
    try {
      setLoading(true);
      const [summary] = await Promise.all([
        fetchDashboardSummary(),
        loadFeed(),
        loadRequests(),
      ]);
      setData(summary);
      setNoPriceAll(null);
      setError('');
    } catch (e) {
      console.error(e);
      // ⭐ №282: если ответа нет вообще (бэкенд выключен / нет сети) — говорим об этом прямо.
      // Раньше на экране было «Не удалось загрузить сводку», и причина сбоя была непонятна.
      const noResponse = !(e as { response?: unknown } | null)?.response;
      setError(
        noResponse
          ? 'Нет связи с сервером. Проверьте подключение и нажмите «Повторить».'
          : getApiErrorMessage(e, 'Не удалось загрузить сводку'),
      );
    } finally {
      setLoading(false);
    }
  };

  // ⭐ №305: после фиксации объёма или нового фото на другом устройстве
  // прогресс и лента приходят только с сервером — подтягиваем их, когда
  // возвращаемся в окно (тихо, без спиннера и без сброса ошибок).
  useRefreshOnFocus(() => {
    if (!token) return;
    void fetchDashboardSummary()
      .then(setData)
      .catch(() => {
        // сеть пропала — оставляем то, что уже показано
      });
    void loadFeed();
    void loadRequests(); // ⭐ №309: новая заявка видна сразу после возврата в окно
  });

  // ⭐ №309: одобрить/отклонить заявку прямо с Главной (без перехода в «Объекты»)
  const requestSubject = (req: AccessRequestData) =>
    `${req.requester?.fullName || req.requester?.email || 'Участник'} — объект «${req.object?.name ?? '—'}»`;

  const handleApproveRequest = async (req: AccessRequestData) => {
    setRequestBusyId(req.id);
    try {
      await approveAccessRequest(req.id);
      feedback.success(`Доступ выдан: ${requestSubject(req)}`);
      setRequests((prev) => prev.filter((r) => r.id !== req.id));
      // Одобрение добавляет объектную запись — суммы и объекты могли измениться
      void fetchDashboardSummary().then(setData).catch(() => {});
    } catch (e) {
      feedback.error(getApiErrorMessage(e, 'Не удалось одобрить заявку'));
    } finally {
      setRequestBusyId(null);
    }
  };

  const handleRejectRequest = async (req: AccessRequestData) => {
    setRequestBusyId(req.id);
    try {
      await rejectAccessRequest(req.id);
      feedback.notify(`Заявка отклонена: ${requestSubject(req)}`, 'info');
      setRequests((prev) => prev.filter((r) => r.id !== req.id));
    } catch (e) {
      feedback.error(getApiErrorMessage(e, 'Не удалось отклонить заявку'));
    } finally {
      setRequestBusyId(null);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // ⭐ №230: освобождаем objectURL миниатюр ленты при уходе со страницы
  useEffect(
    () => () => {
      Object.values(feedUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      feedUrlsRef.current = {};
    },
    [],
  );

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}><CircularProgress /></Box>;
  }
  if (error || !data) {
    return (
      <Stack spacing={2} sx={{ mt: 2 }}>
        <Alert severity="error">{error || 'Нет данных'}</Alert>
        <Button startIcon={<RefreshIcon />} variant="outlined" onClick={load}>Повторить</Button>
      </Stack>
    );
  }

  // ⭐ №225 (§71, №118): объёмы и деньги — РАЗНЫЕ сущности.
  // Раньше `data.money.percent` (это был прогресс ОБЪЁМОВ) подписывался как
  // «+864 % перерасход». Теперь:
  //   • объём — свой бар + бейдж «объём перевыполнен на N %» (не красный);
  //   • деньги — отдельно «факт больше сметы на X ₽ (Y %)» / «в пределах сметы».
  const volumePercentRaw = Math.round(data.volume.percent * 100);
  const volumePercent = Math.min(Math.max(volumePercentRaw, 0), 100); // кламп для бара
  const volumeOverrun = data.volume.overrunPercent; // null — перевыполнения нет
  const moneyOverBudget = data.money.overBudget;
  const moneyDiff = data.money.difference;
  // ⭐ №231/№311: «Без расценки» — 5 из сводки или полный список после раскрытия
  const noPriceItems = noPriceAll?.items ?? data.noPrice.items;
  const noPriceCount = noPriceAll?.count ?? data.noPrice.count;
  // ⭐ №310/№311: пока не раскрыто — ровно 5 строк
  const noPriceVisible = noPriceAll ? noPriceItems : noPriceItems.slice(0, HOME_VISIBLE_ROWS);
  // ⭐ №310/№311: фиксации — 5 строк, остальное по кнопке (приходит до 50 из сводки)
  const fixesVisible = fixesExpanded
    ? data.recentFixes
    : data.recentFixes.slice(0, HOME_VISIBLE_ROWS);
  // ⭐ №312: «Горит на неделе» — 5 строк, остальное по кнопке
  const hotVisible = hotExpanded
    ? data.hotProjects
    : data.hotProjects.slice(0, HOME_VISIBLE_ROWS);
  const maxWeek = Math.max(...data.weekChart.map(w => w.count), 1);
  // ⭐ №173: неделя Пн→Вс — сегодняшнюю колонку подсвечиваем (локальная дата)
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const overdueCount = data.hotProjects.filter(p => daysLeft(p.endDate) < 0).length;

  return (
    <Box sx={{ mt: -1.5, maxWidth: 1000, mx: 'auto', width: '100%' }}>
      {/* ⭐ №169: демо-объект в расчётах → цифры неточные, клик ведёт в «Объекты» */}
      {data.demoObjects > 0 && (
        <Alert
          severity="warning"
          onClick={() => navigate('/objects')}
          sx={{ mb: 2, borderRadius: 2, cursor: 'pointer', alignItems: 'flex-start' }}
        >
          <Typography variant="body2" fontWeight={600}>
            В расчёты входит демо-объект{data.demoObjects > 1 ? `ы (${data.demoObjects})` : ''}
          </Typography>
          <Typography variant="caption">
            Для точных цифр перенесите демо-объект в архив или удалите его — нажмите,
            чтобы открыть «Объекты».
          </Typography>
        </Alert>
      )}
     {/* ─── 1. HERO: ДЕНЬГИ (кликабельный → в Объекты) ─── */}
    {!isMobile && (
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
        <NotificationsBell />
      </Box>
    )}
    <Paper
      onClick={() => navigate('/objects')}
      sx={{
        p: 2, borderRadius: 2, mb: 2, borderLeft: '4px solid #1976d2',
        cursor: 'pointer',
        transition: 'box-shadow 0.3s, transform 0.3s',
        '&:hover': { boxShadow: 4, transform: 'translateY(-2px)' },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
          <AccountBalanceWalletIcon sx={{ fontSize: 20, color: '#1976d2' }} />
          <Typography variant="subtitle1" fontWeight={700}>Расчёт по всем объектам</Typography>
        </Box>
        <Typography variant="caption" color="text.secondary">
          Объекты - {data.kpi.objectsCount} • Проекты - {data.kpi.projectsCount} • Позиций - {data.kpi.materialsCount}
        </Typography>
        {/* ⭐ №244: суммы — в сетке (на узком экране 2 колонки, не в одну кашу),
            сравнение — отдельной строкой на всю ширину */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 1,
            my: 1.5,
            textAlign: 'center',
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary">Смета</Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              sx={{ fontSize: { xs: '1rem', sm: '1.25rem' }, whiteSpace: 'nowrap' }}
            >
              {rub(data.money.estimate)}
            </Typography>
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary">Факт</Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              color="primary"
              sx={{ fontSize: { xs: '1rem', sm: '1.25rem' }, whiteSpace: 'nowrap' }}
            >
              {rub(data.money.actual)}
            </Typography>
          </Box>
        </Box>
        {/* ⭐ №316: «Факт vs смета» показываем ТОЛЬКО при перерасходе.
            «В пределах сметы» больше не выводим — лишняя строка на каждый объект. */}
        {moneyOverBudget && (
          <Box sx={{ mb: 1.5, textAlign: 'center' }}>
            <Typography variant="caption" color="text.secondary">Факт vs смета</Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              color="error.main"
              sx={{ fontSize: { xs: '0.95rem', sm: '1.15rem' }, lineHeight: 1.3 }}
            >
              {`Факт больше сметы на ${rub(moneyDiff)}${data.money.overPercent != null ? ` (${pct(data.money.overPercent)}\u00A0%)` : ''}`}
            </Typography>
          </Box>
        )}
        {/* ⭐ №225: прогресс ОБЪЁМОВ — не деньги, красным не красим */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
          <Typography variant="caption" color="text.secondary">Объём работ</Typography>
          <Typography variant="caption" fontWeight={600} sx={{ whiteSpace: 'nowrap' }}>{pct(volumePercentRaw)}&nbsp;%</Typography>
          {volumeOverrun !== null && (
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              (перевыполнение {pct(volumeOverrun)}&nbsp;%)
            </Typography>
          )}
        </Box>
        <LinearProgress
          variant="determinate"
          value={volumePercent}
          color="info"
          aria-label="Объём работ"
          sx={{ height: 10, borderRadius: 5, bgcolor: '#e0e0e0', '& .MuiLinearProgress-bar': { borderRadius: 5 } }}
        />
        {/* ⭐ Срез 3: ссылка в Аналитику (не перекрываем клик по карточке → Объекты) */}
        <Box sx={{ mt: 1, display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            size="small"
            variant="text"
            endIcon={<ChevronRightIcon sx={{ fontSize: 20 }} />}
            onClick={(e) => {
              e.stopPropagation();
              navigate('/analytics');
            }}
            sx={{ textTransform: 'none', color: '#1976d2', fontWeight: 600 }}
          >
            Подробнее в Аналитике
          </Button>
        </Box>
      </Paper>

      {/* ⭐ №309: заявки на доступ — сразу под «Расчётом по всем объектам» */}
      {requests.length > 0 && (
        <Paper sx={{ p: 2, borderRadius: 2, mb: 2, borderLeft: '4px solid #ed6c02' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
            <Typography variant="subtitle1" fontWeight={700}>
              📨 Заявки на доступ ({requests.length})
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            Просят право создавать проекты. Одобрение открывает весь объект и даёт
            право создавать в нём проекты.
          </Typography>
          <Stack spacing={1}>
            {requests.map((req) => (
              <Box
                key={req.id}
                sx={{ p: 1.5, borderRadius: 2, bgcolor: 'rgba(237, 108, 2, 0.08)' }}
              >
                <Typography variant="body2" fontWeight={600}>
                  {req.requester?.fullName || req.requester?.email || 'Участник'}
                </Typography>
                {(req.requester?.email || req.requester?.phone) && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {req.requester?.email || req.requester?.phone}
                  </Typography>
                )}
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  просит право создавать проекты в объекте «{req.object?.name ?? '—'}»
                </Typography>
                {req.comment && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    «{req.comment}»
                  </Typography>
                )}
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {new Date(req.createdAt).toLocaleString('ru-RU')}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                  <Button
                    size="small"
                    variant="contained"
                    disabled={requestBusyId === req.id}
                    onClick={() => void handleApproveRequest(req)}
                  >
                    Одобрить
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    disabled={requestBusyId === req.id}
                    onClick={() => void handleRejectRequest(req)}
                  >
                    Отклонить
                  </Button>
                </Box>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}

      {/* ⭐ №230: последние фото по объектам — горизонтальная лента */}
      {feedPhotos.length > 0 && (
        <Paper sx={{ p: 2, borderRadius: 2, mb: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <PhotoLibraryIcon sx={{ fontSize: 20, color: '#1976d2' }} />
              <Typography variant="subtitle1" fontWeight={700}>Фото с объектов</Typography>
            </Stack>
            <ButtonBase
              onClick={() => setPhotoLibraryOpen(true)}
              aria-label="Открыть все фото"
              sx={{
                color: '#1976d2',
                borderRadius: 1,
                px: 0.75,
                py: 0.25,
                '&:hover': { bgcolor: '#eaf4ff' },
              }}
            >
              <Typography
                sx={{ fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.4 }}
              >
                Все фото · {photoTotal}
              </Typography>
              <ChevronRightIcon sx={{ fontSize: 20 }} />
            </ButtonBase>
          </Box>
          <Box
            sx={{
              display: 'flex',
              gap: 1.5,
              overflowX: 'auto',
              pb: 1,
              scrollSnapType: 'x mandatory',
              WebkitOverflowScrolling: 'touch',
              '&::-webkit-scrollbar': { height: 6 },
              '&::-webkit-scrollbar-thumb': { bgcolor: '#cfd8dc', borderRadius: 3 },
            }}
          >
            {feedPhotos.map((p) => (
              <Box
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => setViewerPhoto(p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setViewerPhoto(p);
                  }
                }}
                title={p.materialName}
                sx={{
                  flex: '0 0 auto',
                  width: { xs: 112, sm: 132 },
                  cursor: 'pointer',
                  scrollSnapAlign: 'start',
                }}
              >
                {feedThumbs[p.id] ? (
                  <Box
                    component="img"
                    src={feedThumbs[p.id]}
                    alt={p.materialName}
                    loading="lazy"
                    sx={{
                      width: '100%',
                      height: { xs: 112, sm: 132 },
                      objectFit: 'cover',
                      borderRadius: 2,
                      display: 'block',
                      bgcolor: '#eceff1',
                      border: '1px solid #e0e0e0',
                      boxSizing: 'border-box',
                    }}
                  />
                ) : (
                  <Box
                    sx={{
                      width: '100%',
                      height: { xs: 112, sm: 132 },
                      borderRadius: 2,
                      bgcolor: '#eceff1',
                      border: '1px solid #e0e0e0',
                      boxSizing: 'border-box',
                    }}
                  />
                )}
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }} noWrap>
                  {photoDate(p.createdAt)}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', fontWeight: 600 }} noWrap>
                  {p.materialName}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                  {p.objectName}
                </Typography>
              </Box>
            ))}
          </Box>
        </Paper>
      )}

      {/* ─── 2. ГОРИТ НА НЕДЕЛЕ ─── */}
      {data.hotProjects.length > 0 && (
        <Paper
          sx={{
            p: 2,
            borderRadius: 2,
            mb: 2,
            // ⭐ №232: как «Без расценки» — выделяем ВСЮ карточку,
            // строки внутри без отдельных обводок. Просрочка → красноватая рамка.
            border: '1px solid',
            borderColor: overdueCount > 0 ? '#ffcdd2' : '#ffe0b2',
          }}
        >
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
            <LocalFireDepartmentIcon color="error" />
            <Typography variant="subtitle1" fontWeight={700}>
              Горит на неделе • просрочено: {overdueCount}
            </Typography>
          </Stack>
          {/* ⭐ №314: линии-разделители не только между строками, но и над первой / под последней */}
          <Box sx={{ borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider', py: 1 }}>
          <Stack divider={<Divider />} spacing={1}>
            {hotVisible.map(p => {
              const d = daysLeft(p.endDate);
              const openProject = () =>
                navigate(`/objects/${p.objectId}/projects/${p.id}/materials`);
              return (
                <Box
                  key={p.id}
                  onClick={openProject}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openProject();
                    }
                  }}
                  // ⭐ №311: разметка как у «Последних фиксаций» и «Без расценки»:
                  // название + чип в первой строке, объект — второй строкой, без шеврона
                  sx={{
                    cursor: 'pointer',
                    borderRadius: 1,
                    '&:hover': { bgcolor: 'rgba(25,118,210,0.06)' },
                  }}
                >
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Typography
                      variant="body2"
                      fontWeight={600}
                      sx={{ minWidth: 0, wordBreak: 'break-word' }}
                    >
                      {p.name}
                    </Typography>
                    <Chip
                      size="small"
                      color={d < 0 ? 'error' : d < 7 ? 'warning' : 'success'}
                      variant="outlined"
                      label={d < 0 ? `Просрочено ${Math.abs(d)} дн` : `${d} дн`}
                      sx={{ height: 20, fontSize: '0.7rem', flexShrink: 0 }}
                    />
                  </Box>
                  <Typography variant="caption" color="text.secondary">
                    {p.objectName}
                  </Typography>
                </Box>
              );
            })}
          </Stack>
          </Box>
          {/* ⭐ №312: сначала 5 проектов, остальные — по кнопке внизу справа */}
          {data.hotProjects.length > HOME_VISIBLE_ROWS && (
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
              <Button
                size="small"
                variant="text"
                onClick={() => setHotExpanded((v) => !v)}
                endIcon={
                  <ChevronRightIcon
                    sx={{
                      fontSize: 20,
                      transform: hotExpanded ? 'rotate(-90deg)' : 'none',
                      transition: 'transform 0.2s',
                    }}
                  />
                }
                sx={{ textTransform: 'none', color: '#1976d2', fontWeight: 600 }}
              >
                {hotExpanded ? 'Свернуть' : 'Показать все'}
              </Button>
            </Box>
          )}
        </Paper>
      )}

      {/* ─── 3. НЕДЕЛЯ ПРОРАБА (Пн→Вс) ─── */}
      <Paper sx={{ p: 2, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', mb: 1 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Неделя прораба 🔥 {data.kpi.fixesWeekCount} {plural(data.kpi.fixesWeekCount, 'фиксация', 'фиксации', 'фиксаций')}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {weekRange(data.weekChart.map(w => w.day))} • Пн → Вс
          </Typography>
        </Box>
        {data.kpi.fixesWeekCount === 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            На этой неделе фиксаций пока нет — они появятся здесь, как только вы зафиксируете объём на смете.
          </Typography>
        )}
        <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 0.5, height: 90 }}>
          {data.weekChart.map(w => {
            const isToday = w.day === todayIso;
            return (
              <Box key={w.day} sx={{ textAlign: 'center', flexGrow: 1 }}>
                <Box
                  sx={{
                    height: w.count > 0 ? Math.max((w.count / maxWeek) * 60, 22) : 4,
                    bgcolor: w.count > 0 ? (w.count === maxWeek ? '#ef6c00' : '#90caf9') : '#e0e0e0',
                    borderRadius: 1,
                    mb: 0.5,
                    // ⭐ №173: сегодняшний столбец выделяем кольцом
                    boxShadow: isToday ? '0 0 0 2px rgba(25,118,210,0.35)' : 'none',
                    // ⭐ №260: число — внутри столбика, по центру
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: w.count === maxWeek ? '#fff' : '#0d47a1',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    lineHeight: 1,
                  }}
                >
                  {w.count > 0 ? w.count : ''}
                </Box>
                <Typography
                  variant="caption"
                  color={isToday ? 'primary' : 'text.secondary'}
                  fontWeight={isToday ? 700 : 400}
                >
                  {dayLabel(w.day)}
                </Typography>
              </Box>
            );
          })}
        </Box>
      </Paper>

      {/* ─── 4. ЛЕНТА ФИКСАЦИЙ (⭐ №311: блок поднят выше «Без расценки») ─── */}
      <Paper sx={{ p: 2, borderRadius: 2, mb: 2 }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <EditIcon sx={{ fontSize: 20, color: '#1976d2' }} />
          <Typography variant="subtitle1" fontWeight={700}>Последние фиксации</Typography>
        </Stack>
        {/* ⭐ №314: линии над первой и под последней фиксацией */}
        <Box sx={{ borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider', py: 1 }}>
        <Stack divider={<Divider />} spacing={1}>
          {fixesVisible.map(f => (
            <Box
              key={f.id}
              onClick={() => navigate(`/objects/${f.material.project.object.id}/projects/${f.material.project.id}/materials?materialId=${f.material.id}`)}
              // ⭐ №313: подсветка строки при наведении — как в «Горит на неделе»
              sx={{
                cursor: 'pointer',
                borderRadius: 1,
                '&:hover': { bgcolor: 'rgba(25,118,210,0.06)' },
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="body2" fontWeight={600}>
                  {f.material.name} • +{f.amount}
                </Typography>
                <Typography variant="caption" color="text.secondary">{timeAgo(f.fixedAt)}</Typography>
              </Box>
              <Typography variant="caption" color="text.secondary">
                {f.material.project.name} • {f.material.project.object.name}
              </Typography>
            </Box>
          ))}
        </Stack>
        </Box>
        {/* ⭐ №310/№311: сначала 5 фиксаций, остальные — по кнопке внизу справа */}
        {data.recentFixes.length > HOME_VISIBLE_ROWS && (
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
            <Button
              size="small"
              variant="text"
              onClick={() => setFixesExpanded((v) => !v)}
              endIcon={
                <ChevronRightIcon
                  sx={{
                    fontSize: 20,
                    transform: fixesExpanded ? 'rotate(-90deg)' : 'none',
                    transition: 'transform 0.2s',
                  }}
                />
              }
              sx={{ textTransform: 'none', color: '#1976d2', fontWeight: 600 }}
            >
              {fixesExpanded ? 'Свернуть' : 'Показать все'}
            </Button>
          </Box>
        )}
      </Paper>

      {/* ─── 5. БЕЗ РАСЦЕНКИ ─── */}
      {noPriceCount > 0 && (
        <Paper sx={{ p: 2, borderRadius: 2, mb: 2, border: '1px solid #ffe0b2' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
            <WarningAmberIcon sx={{ fontSize: 20, color: '#ef6c00' }} />
            <Typography variant="subtitle1" fontWeight={700}>
              Без расценки • {noPriceCount}
            </Typography>
          </Box>
          {/* ⭐ №314: линии над первой и под последней позицией */}
          <Box sx={{ borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider', py: 1 }}>
          <Stack divider={<Divider />} spacing={1}>
            {noPriceVisible.map(m => (
              <Box
                key={m.id}
                onClick={() => navigate(`/objects/${m.project.objectId}/projects/${m.project.id}/materials?materialId=${m.id}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/objects/${m.project.objectId}/projects/${m.project.id}/materials?materialId=${m.id}`);
                  }
                }}
                sx={{
                  cursor: 'pointer',
                  borderRadius: 1,
                  // ⭐ №315: подсветка та же, что у «Горит на неделе» и «Последних фиксаций»
                  '&:hover': { bgcolor: 'rgba(25,118,210,0.06)' },
                }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                  <Typography variant="body2" fontWeight={600} sx={{ minWidth: 0, wordBreak: 'break-word' }}>
                    {m.name}
                  </Typography>
                  <Chip
                    size="small" variant="outlined" color="warning"
                    label={m.unitPrice === 0 && m.materialUnitPrice === 0 ? 'нет цен' : m.materialUnitPrice === 0 ? 'нет материала' : 'нет работы'}
                    sx={{ height: 20, fontSize: '0.7rem', flexShrink: 0 }}
                  />
                </Box>
                <Typography variant="caption" color="text.secondary">
                  {m.project.name} • {m.project.object?.name ?? ''}
                </Typography>
              </Box>
            ))}
          </Stack>
          </Box>
          {noPriceCount > HOME_VISIBLE_ROWS && (
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
              <Button
                size="small"
                variant="text"
                disabled={noPriceLoading}
                onClick={() => void toggleNoPrice()}
                endIcon={
                  <ChevronRightIcon
                    sx={{
                      fontSize: 20,
                      transform: noPriceAll ? 'rotate(-90deg)' : 'none',
                      transition: 'transform 0.2s',
                    }}
                  />
                }
                sx={{ textTransform: 'none', color: '#1976d2', fontWeight: 600 }}
              >
                {noPriceLoading && !noPriceAll ? 'Загружаем…' : noPriceAll ? 'Свернуть' : 'Показать все'}
              </Button>
            </Box>
          )}
        </Paper>
      )}

      {/* ─── Быстрое действие ─── */}
      <Button
        variant="outlined"
        fullWidth
        startIcon={<HomeWorkIcon />}
        onClick={() => navigate('/objects')}
        sx={{ textTransform: 'none', mb: 2 }}
      >
        Открыть объекты
      </Button>

      {/* ⭐ №230: просмотр фото из ленты (удаление здесь не нужно — только просмотр) */}
      <PhotoViewerDialog
        photo={viewerPhoto}
        materialName={(viewerPhoto as PhotoFeedItem | null)?.materialName ?? null}
        objectName={(viewerPhoto as PhotoFeedItem | null)?.objectName ?? null}
        projectName={(viewerPhoto as PhotoFeedItem | null)?.projectName ?? null}
        objectId={(viewerPhoto as PhotoFeedItem | null)?.objectId ?? null}
        projectId={(viewerPhoto as PhotoFeedItem | null)?.projectId ?? null}
        materialId={(viewerPhoto as PhotoFeedItem | null)?.materialId ?? null}
        onClose={() => setViewerPhoto(null)}
      />

      {/* ⭐ №256: все доступные фото — галерея по клику на «Все фото · N» */}
      <PhotoFeedGalleryDialog
        open={photoLibraryOpen}
        onClose={() => setPhotoLibraryOpen(false)}
      />
    </Box>
  );
};

export default Home;