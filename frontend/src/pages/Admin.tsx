// frontend/src/pages/Admin.tsx
// ⭐ №457: админка MVP — «пульт»: сводка, пользователи, ручная выдача тарифа.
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
  MenuItem,
  Paper,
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
  fetchAdminStats,
  fetchAdminUsers,
  grantTariff,
} from '../services/adminService';
import type {
  AdminStats,
  AdminUser,
  AdminUsersPage,
  TariffCode,
} from '../services/adminService';

const TARIFF_CODES: TariffCode[] = ['FREE', 'FOREMAN', 'TEAM'];
const PLAN_LABELS: Record<TariffCode, string> = {
  FREE: 'Старт',
  FOREMAN: 'Прораб',
  TEAM: 'Бригада',
};

const formatDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU');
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
  const [page, setPage] = useState(1);

  const [tariffUser, setTariffUser] = useState<AdminUser | null>(null);
  const [tariffCode, setTariffCode] = useState<TariffCode>('FOREMAN');
  const [tariffMonths, setTariffMonths] = useState('1');
  const [savingTariff, setSavingTariff] = useState(false);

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
      setPageData(await fetchAdminUsers({ search, page }));
    } catch (err: unknown) {
      setUsersError(getApiErrorMessage(err, 'Не удалось загрузить пользователей'));
    } finally {
      setUsersLoading(false);
    }
  }, [search, page]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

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

  const openTariff = (user: AdminUser) => {
    setTariffUser(user);
    setTariffCode(user.plan.code === 'FREE' ? 'FOREMAN' : user.plan.code);
    setTariffMonths('1');
  };

  const handleGrant = async () => {
    if (!tariffUser) return;
    let months: number | undefined;
    if (tariffCode !== 'FREE') {
      months = Number(tariffMonths);
      if (!Number.isInteger(months) || months < 1 || months > 60) {
        notifyError('Срок: целое число от 1 до 60 месяцев');
        return;
      }
    }
    setSavingTariff(true);
    try {
      await grantTariff(tariffUser.id, tariffCode, months);
      success(
        `Тариф «${planName(tariffCode)}» выдан: ${tariffUser.email ?? tariffUser.fullName}`,
      );
      setTariffUser(null);
      void loadStats();
      void loadUsers();
    } catch (err: unknown) {
      notifyError(getApiErrorMessage(err, 'Не удалось выдать тариф'));
    } finally {
      setSavingTariff(false);
    }
  };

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
              <MetricCard label="Фото" value={stats.photos} />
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
                        : user.plan.periodEnd
                          ? `Оплачен до ${formatDate(user.plan.periodEnd)}`
                          : 'Срок не задан'}
                    </Typography>
                  )}
                  <Button
                    size="small"
                    variant="outlined"
                    fullWidth
                    sx={{ mt: 1 }}
                    onClick={() => openTariff(user)}
                  >
                    Выдать тариф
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
                        <Stack direction="row" spacing={0.75} alignItems="center">
                          <Chip
                            size="small"
                            label={user.plan.name}
                            variant={user.plan.code === 'FREE' ? 'outlined' : 'filled'}
                            color={user.plan.code === 'FREE' ? 'default' : 'primary'}
                          />
                          {user.plan.code !== 'FREE' && (
                            <Typography variant="caption" color="text.secondary">
                              {user.plan.grandfather
                                ? 'бессрочно'
                                : user.plan.periodEnd
                                  ? `до ${formatDate(user.plan.periodEnd)}`
                                  : 'срок не задан'}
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
                          Выдать тариф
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
            {search ? 'Пользователи не найдены' : 'Пользователей пока нет'}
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
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Выдать тариф</DialogTitle>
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
                  onChange={(event) => setTariffCode(event.target.value as TariffCode)}
                  fullWidth
                >
                  {TARIFF_CODES.map((code) => (
                    <MenuItem key={code} value={code}>
                      {planName(code)}
                    </MenuItem>
                  ))}
                </TextField>
                {tariffCode !== 'FREE' ? (
                  <TextField
                    label="Срок, месяцев"
                    type="number"
                    value={tariffMonths}
                    onChange={(event) => setTariffMonths(event.target.value)}
                    inputProps={{ min: 1, max: 60 }}
                    helperText="От 1 до 60 месяцев; срок считается от сегодняшнего дня"
                    fullWidth
                  />
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    Бесплатный тариф: срок снимается, бессрочный grandfather отключается.
                  </Typography>
                )}
              </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
              <Button onClick={() => setTariffUser(null)} disabled={savingTariff}>
                Отмена
              </Button>
              <Button
                variant="contained"
                onClick={() => void handleGrant()}
                disabled={savingTariff}
              >
                {savingTariff ? 'Сохраняем…' : 'Выдать'}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Box>
  );
};

export default Admin;
