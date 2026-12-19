import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBackNavigation } from '../hooks/useBackNavigation';
import {
  Box, Typography, Paper, Stack, FormControlLabel, Checkbox, Avatar,
  Button, Divider, Modal, Alert, Chip, TextField, CircularProgress,
  List, ListItem, ListItemButton, ListItemIcon, ListItemText, Switch,
  IconButton, useMediaQuery, useTheme,
  Accordion, AccordionSummary, AccordionDetails,
} from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import DownloadIcon from '@mui/icons-material/Download';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import PhoneIcon from '@mui/icons-material/Phone';
import LogoutIcon from '@mui/icons-material/Logout';
import DevicesIcon from '@mui/icons-material/Devices';
import EditIcon from '@mui/icons-material/Edit';
import LockResetIcon from '@mui/icons-material/LockReset';
import TuneIcon from '@mui/icons-material/Tune';
import SecurityIcon from '@mui/icons-material/Security';
import InfoIcon from '@mui/icons-material/Info';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import DescriptionIcon from '@mui/icons-material/Description';
import PrivacyTipIcon from '@mui/icons-material/PrivacyTip';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import PeopleIcon from '@mui/icons-material/People';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useMobileHeader } from '../contexts/MobileHeaderContext';
import { ALL_BOTTOM_TABS, getBottomNavConfig, DEFAULT_BOTTOM_TABS } from '../components/BottomNav';
import { useAuth } from '../contexts/AuthContext';
import { useFeedback } from '../contexts/FeedbackContext';
// ⭐ №179/№465: переключатель одноразовых подсказок разделов
import { isIntrosEnabled, setIntrosEnabled } from '../utils/sectionIntro';
import { exportMyData, deleteMyAccount, updateMyProfile } from '../services/usersService';
import { fetchMyAccess } from '../services/accessService';
import type { MyAccess } from '../services/accessService';
import { logoutAll, changePassword } from '../services/authService';
import { getApiErrorMessage } from '../utils/errors';
import TariffSettings from '../components/TariffSettings'; // ⭐ №462: блок тарифа в настройках
import { PASSWORD_RULE_TEXT, passwordIssue } from '../utils/password';

const MAX_TABS = 5;
const MIN_TABS = 3;

// ⭐ Глобальная роль пользователя (Role из Prisma) → человекочитаемое название.
// ⭐ №207: роль ADMIN наружу не показываем (по просьбе владельца): техническая
// роль не должна светиться в профиле — у администратора объекта есть своя подпись.
const ROLE_LABELS: Record<string, string> = {
  STORE_MANAGER: 'Кладовщик',
  FOREMAN: 'Прораб',
  CUSTOMER: 'Администратор объекта',
  VIEWER: 'Наблюдатель', // ⭐ №168: роль доступа на объекте
};

const Settings: React.FC = () => {
  const navigate = useNavigate();
const goBack = useBackNavigation('/');
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { user, logout, token, login } = useAuth();
  const { error: notifyError, notify } = useFeedback();
  useMobileHeader({ title: 'Настройки', onBack: goBack });

  const [selected, setSelected] = useState<string[]>(() => getBottomNavConfig());
  // ⭐ №179/№465: переключатель «Подсказки разделов» (вкл — показываются, выкл — скрыты везде)
  const [introsEnabled, setIntrosEnabledState] = useState<boolean>(() => isIntrosEnabled());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  // ⭐ №451: объекты, где пользователь — единственный админ с другими участниками
  const [deleteBlocking, setDeleteBlocking] = useState<{ id: number; name: string }[]>([]);
  const [deleteSoloObjects, setDeleteSoloObjects] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  // ⭐ №215: правка имени и смена пароля прямо из профиля
  const [nameDraft, setNameDraft] = useState('');
  // ⭐ №366: телефон тоже можно менять из профиля (API это умел)
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwRepeat, setPwRepeat] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  // ⭐ №168: «Мои доступы» — активные / архив / отозванные
  const [myAccess, setMyAccess] = useState<MyAccess[]>([]);
  const [accessLoading, setAccessLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    fetchMyAccess()
      .then(setMyAccess)
      .catch(() => setMyAccess([]))
      .finally(() => setAccessLoading(false));
  }, [token]);

  // ⭐ №169: личный архив НЕ переключаем в настройках — единственное место записи
  // это раздел «Объекты» (кнопка «Архив» в шапке). Раньше слайдер здесь писал
  // флаг в отдельную запись доступа, и состояние расходилось с объектами.

  // ⭐ №169: личный архив — свойство ОБЪЕКТА, поэтому группируем записи доступа
  // по объекту (у одного объекта их может быть несколько: весь объект + проекты).
  const myAccessGroups = useMemo(() => {
    const map = new Map<
      number,
      { objectId: number; objectName: string; rows: MyAccess[] }
    >();
    for (const row of myAccess) {
      const group = map.get(row.objectId);
      if (group) group.rows.push(row);
      else map.set(row.objectId, { objectId: row.objectId, objectName: row.objectName, rows: [row] });
    }
    return [...map.values()];
  }, [myAccess]);

  // ⭐ №160/№415: «Сессия активна до …» — срок приходит с сервера при входе
  // (cookie httpOnly, JWT в браузере не читаем).
  const sessionExpiry = user?.sessionExpiresAt
    ? new Date(user.sessionExpiresAt as string)
    : null;

  const persist = (value: string[]) => {
    localStorage.setItem('frame_bottom_nav', JSON.stringify(value));
    // ⭐ Обновляем BottomNav без reload — подписчик ловит кастомное событие
    window.dispatchEvent(new CustomEvent('frame:bottom-nav-changed'));
    // ⭐ №366: не уводим со страницы — раньше navigate(-1) мог отправить на /login
  };

  const toggle = (value: string) => {
    setSelected(prev => {
      if (prev.includes(value)) {
        if (prev.length <= MIN_TABS) return prev; // меньше 3 кнопок нельзя
        return prev.filter(v => v !== value);
      }
      if (prev.length >= MAX_TABS) return prev; // больше 5 кнопок нельзя
      return [...prev, value];
    });
  };

  const handleSave = () => {
    persist(selected);
  };

  const handleReset = () => {
    persist([...DEFAULT_BOTTOM_TABS]);
  };

  // ⭐ №130 (152-ФЗ): выгрузить свои данные в JSON-файл
  const handleExport = async () => {
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `frame-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      notifyError('Не удалось выгрузить данные');
    }
  };

  // ⭐ №130 (152-ФЗ): удалить аккаунт
  // ⭐ №451: если сервер вернул 409 со списком объектов (единственный админ) — показываем их
  // и предлагаем либо передать админку/удалить объект, либо удалить объекты вместе с аккаунтом.
  const handleDeleteAccount = async (withObjects = false) => {
    try {
      await deleteMyAccount({ deleteSoloObjects: withObjects });
      logout();
      navigate('/login', { replace: true });
    } catch (err) {
      const data = (err as { response?: { data?: { blocking?: unknown } } })?.response?.data;
      const raw = data?.blocking;
      const blocking = Array.isArray(raw)
        ? raw.filter((o): o is { id: number; name: string } =>
            Boolean(o) && typeof o === 'object' && typeof (o as { id?: unknown }).id === 'number')
        : [];
      if (blocking.length > 0) {
        setDeleteBlocking(blocking);
        setDeleteModalOpen(true);
        notify('Сначала передайте админку или удалите эти объекты — либо отметьте «удалить вместе»');
        return;
      }
      notifyError(getApiErrorMessage(err, 'Не удалось удалить аккаунт'));
      setDeleteModalOpen(false);
    }
  };

  const closeDeleteModal = () => {
    setDeleteModalOpen(false);
    setDeleteBlocking([]);
    setDeleteSoloObjects(false);
  };

  // ⭐ №215: черновик имени подтягиваем из профиля
  useEffect(() => {
    setNameDraft(user?.name ?? '');
    setPhoneDraft(user?.phone ?? '');
  }, [user?.name, user?.phone]);

  // ⭐ №215: сохранение профиля (имя + телефон). Ответ сервера — форма login.user.
  const handleSaveName = async () => {
    const fullName = nameDraft.trim();
    if (fullName.length < 2) {
      notifyError('Имя минимум 2 символа');
      return;
    }
    try {
      setSavingName(true);
      const updated = await updateMyProfile({
        fullName,
        phone: phoneDraft.trim(),
      });
      if (token) login(updated);
      notify('Профиль сохранён');
    } catch (err: unknown) {
      notifyError(getApiErrorMessage(err, 'Не удалось сохранить профиль'));
    } finally {
      setSavingName(false);
    }
  };

  // ⭐ №215: смена пароля. Сервер инкрементит tokenVersion (другие устройства выходят)
  // и отдаёт новый токен — сохраняем его, чтобы текущая сессия осталась живой.
  const handleChangePassword = async () => {
    const issue = passwordIssue(pwNew);
    if (issue) {
      notifyError(issue);
      return;
    }
    if (pwNew !== pwRepeat) {
      notifyError('Пароли не совпадают');
      return;
    }
    if (pwCurrent === pwNew) {
      notifyError('Новый пароль совпадает с текущим');
      return;
    }
    try {
      setSavingPw(true);
      const result = await changePassword(pwCurrent, pwNew);
      login(result.user, result.sessionExpiresAt);
      setPwCurrent('');
      setPwNew('');
      setPwRepeat('');
      notify('Пароль изменён. Остальные устройства вышли из аккаунта');
    } catch (err: unknown) {
      notifyError(getApiErrorMessage(err, 'Не удалось изменить пароль'));
    } finally {
      setSavingPw(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // ⭐ №160: отзыв всех сессий. Даже если запрос не прошёл (нет сети),
  // локальную сессию закрываем — иначе пользователь останется «в никуда».
  const handleLogoutAll = async () => {
    try {
      setLoggingOutAll(true);
      await logoutAll();
    } catch {
      // молча: локальный выход всё равно выполнится ниже
    } finally {
      setLoggingOutAll(false);
      logout();
      navigate('/login', { replace: true });
    }
  };

  return (
    <Box sx={{ mt: -1.5, maxWidth: 1000, mx: 'auto', width: '100%' }}>
      {/* Заголовок на десктопе (на мобилке — в шапке) */}
      {!isMobile && (
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
          <IconButton onClick={goBack} sx={{ mr: 1, bgcolor: 'rgba(0,0,0,0.06)', '&:hover': { bgcolor: 'rgba(0,0,0,0.10)' } }} aria-label="В главное меню">
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h4" sx={{ flexGrow: 1 }}>Настройки</Typography>
        </Box>
      )}

      {/* ⭐ Профиль */}
      <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Avatar sx={{ width: 56, height: 56, bgcolor: '#1976d2', fontWeight: 700, fontSize: '1.4rem' }}>
            {user?.name?.[0]?.toUpperCase() || '?'}
          </Avatar>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" sx={{ fontWeight: 700, color: '#04164b' }} noWrap>
              {user?.name || 'Пользователь'}
            </Typography>
            {/* ⭐ №363: у аккаунта нет глобальной роли — в чипсе показываем e-mail,
                роли живут на объектах (внизу, в «Моих доступах») */}
            {(user?.email || user?.phone) && (
              <Chip
                size="small"
                label={user.email || user.phone}
                sx={{
                  mt: 0.5,
                  bgcolor: '#e3f2fd',
                  color: '#1976d2',
                  fontWeight: 600,
                  maxWidth: '100%',
                  '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis' },
                }}
              />
            )}
          </Box>
        </Box>
        {user?.email && user?.phone && (
          <Stack spacing={1} sx={{ mt: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <PhoneIcon fontSize="small" color="action" />
              <Typography variant="body2" color="text.secondary">{user.phone}</Typography>
            </Box>
          </Stack>
        )}
        {/* ⭐ №215: редактирование профиля и пароля — в том же окне, где выход */}
        <Accordion
          disableGutters
          elevation={0}
          sx={{ mt: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, '&:before': { display: 'none' } }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <EditIcon sx={{ color: '#1976d2' }} />
              <Typography variant="subtitle2" fontWeight={700}>Изменить профиль</Typography>
            </Box>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1.5}>
              <TextField
                size="small"
                label="Имя и фамилия"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                fullWidth
              />
              <TextField
                size="small"
                label="Телефон"
                value={phoneDraft}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="+7 900 000-00-00"
                helperText="Необязательно. Пустое поле очищает телефон."
                fullWidth
              />
              <Button
                variant="contained"
                onClick={handleSaveName}
                disabled={
                  savingName ||
                  nameDraft.trim().length < 2 ||
                  (nameDraft.trim() === (user?.name ?? '') &&
                    phoneDraft.trim() === (user?.phone ?? ''))
                }
                startIcon={savingName ? <CircularProgress size={16} color="inherit" /> : undefined}
                sx={{ alignSelf: 'flex-start' }}
              >
                Сохранить профиль
              </Button>
            </Stack>
          </AccordionDetails>
        </Accordion>

        <Accordion
          disableGutters
          elevation={0}
          sx={{ mt: 1, border: '1px solid', borderColor: 'divider', borderRadius: 2, '&:before': { display: 'none' } }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <LockResetIcon sx={{ color: '#1976d2' }} />
              <Typography variant="subtitle2" fontWeight={700}>Сменить пароль</Typography>
            </Box>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1.5}>
              <TextField
                size="small"
                type="password"
                label="Текущий пароль"
                value={pwCurrent}
                onChange={(e) => setPwCurrent(e.target.value)}
                autoComplete="current-password"
                fullWidth
              />
              <TextField
                size="small"
                type="password"
                label="Новый пароль"
                value={pwNew}
                onChange={(e) => setPwNew(e.target.value)}
                helperText={PASSWORD_RULE_TEXT}
                autoComplete="new-password"
                fullWidth
              />
              <TextField
                size="small"
                type="password"
                label="Повторите новый пароль"
                value={pwRepeat}
                onChange={(e) => setPwRepeat(e.target.value)}
                autoComplete="new-password"
                fullWidth
              />
              <Button
                variant="contained"
                onClick={handleChangePassword}
                disabled={savingPw || !pwCurrent || !pwNew || !pwRepeat}
                startIcon={savingPw ? <CircularProgress size={16} color="inherit" /> : undefined}
                sx={{ alignSelf: 'flex-start' }}
              >
                Изменить пароль
              </Button>
              <Typography variant="caption" color="text.secondary">
                После смены пароля остальные устройства выйдут из аккаунта.
              </Typography>
            </Stack>
          </AccordionDetails>
        </Accordion>

        {/* ⭐ №462: тариф и оплата — рядом с профилем и паролем */}
        <TariffSettings />

        <Divider sx={{ my: 2 }} />
        {/* ⭐ №160: срок действия текущей сессии (из exp в JWT) */}
        {sessionExpiry && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Сессия активна до{' '}
            {sessionExpiry.toLocaleString('ru-RU', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Typography>
        )}
        <Button variant="outlined" color="error" startIcon={<LogoutIcon />} onClick={handleLogout} fullWidth>
          Выйти из аккаунта
        </Button>
        <Button
          variant="text"
          color="error"
          startIcon={<DevicesIcon />}
          onClick={handleLogoutAll}
          disabled={loggingOutAll}
          fullWidth
          sx={{ mt: 1 }}
        >
          {loggingOutAll ? 'Завершаем сессии…' : 'Выйти на всех устройствах'}
        </Button>
      </Paper>

      {/* ⭐ №216: «Нижнее меню» — только для мобилки. На десктопе нижней навигации
          нет (есть сайдбар/шапка), поэтому настройка там бессмысленна и только
          отвлекает от профиля и приватности. */}
      {isMobile && (
        <Accordion
          disableGutters
          elevation={0}
          sx={{ borderRadius: 2, mb: 2, '&:before': { display: 'none' }, border: '1px solid', borderColor: 'divider' }}
        >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <TuneIcon sx={{ color: '#1976d2' }} />
            <Typography variant="subtitle1" fontWeight={700}>Нижнее меню</Typography>
            <Chip size="small" label={`${selected.length} из ${MAX_TABS}`} sx={{ bgcolor: '#e3f2fd', color: '#1976d2', fontWeight: 600 }} />
          </Box>
        </AccordionSummary>
        <AccordionDetails>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Выбери от {MIN_TABS} до {MAX_TABS} кнопок для нижней навигации. Порядок — как в списке.
        </Typography>
        <Stack spacing={0}>
          {ALL_BOTTOM_TABS.map(tab => {
            const checked = selected.includes(tab.value);
            const disabled =
              (!checked && selected.length >= MAX_TABS) ||
              (checked && selected.length <= MIN_TABS);
            const Icon = tab.icon;
            return (
              <FormControlLabel
                key={tab.value}
                control={
                  <Checkbox checked={checked} disabled={disabled} onChange={() => toggle(tab.value)} />
                }
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Icon sx={{ fontSize: 20, color: '#1976d2' }} />
                    <Typography variant="body2">{tab.label}</Typography>
                  </Box>
                }
              />
            );
          })}
        </Stack>
        <Divider sx={{ my: 1.5 }} />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" onClick={handleSave}>Сохранить</Button>
          <Button variant="outlined" startIcon={<RestartAltIcon />} onClick={handleReset}>
            Сбросить
          </Button>
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Выбрано: {selected.length} из {MAX_TABS}. Меню обновится сразу после сохранения.
        </Typography>
        </AccordionDetails>
        </Accordion>
      )}

      {/* ⭐ №168: «Мои доступы» — объекты, где я участник */}
      <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
          <PeopleIcon sx={{ color: '#1976d2' }} />
          <Typography variant="subtitle1" fontWeight={700}>Мои доступы</Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Объекты, где вы участник. Личный архив включается в разделе «Объекты»
          (кнопка «Архив» в шапке) — здесь только статус. Архив личный: у остальных
          участников объект остаётся на месте, данные не удаляются.
        </Typography>
        {/* ⭐ №184: «Моя команда» — кто работает со мной (включая доступ «только проект») */}
        <Button
          variant="outlined"
          startIcon={<PeopleIcon />}
          endIcon={<ChevronRightIcon />}
          onClick={() => navigate('/users')}
          sx={{ mb: 2 }}
        >
          Моя команда
        </Button>
        {accessLoading ? (
          <Typography variant="body2" color="text.secondary">Загрузка…</Typography>
        ) : myAccessGroups.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Пока нет доступа ни к одному объекту.
          </Typography>
        ) : (
          <Stack spacing={1}>
            {myAccessGroups.map(group => {
              // Архив и отзыв считаем на уровне объекта: записей доступа может быть несколько
              const hidden = group.rows.every(r => r.isHidden);
              const revoked = group.rows.every(r => !!r.revokedAt);
              return (
                <Box
                  key={group.objectId}
                  // ⭐ №194: у отозванного объекта живого доступа нет — ведём в снимок
                  onClick={() => navigate(revoked ? '/snapshots' : '/objects')}
                  sx={{
                    p: 1.25,
                    borderRadius: 2,
                    bgcolor: revoked ? '#fdecea' : hidden ? '#eef1f5' : '#f5f7fa',
                    cursor: 'pointer',
                    '&:hover': { bgcolor: revoked ? '#fbdcd7' : '#e9f1fc' },
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={600} noWrap>
                        {group.objectName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {group.rows
                          .map(r => (r.projectId ? `📁 ${r.projectName ?? 'проект'}` : '🏗 весь объект'))
                          .join(' · ')}
                        {' · '}
                        {[...new Set(group.rows.map(r => ROLE_LABELS[r.role] ?? r.role))].join(', ')}
                      </Typography>
                    </Box>
                    {revoked ? (
                      <Chip size="small" color="error" label="🔒 Доступ отозван" />
                    ) : hidden ? (
                      <Chip size="small" label="в архиве" sx={{ bgcolor: '#e0e0e0', color: '#424242' }} />
                    ) : null}
                    <ChevronRightIcon sx={{ color: 'text.secondary' }} />
                  </Box>
                </Box>
              );
            })}
          </Stack>
        )}
      </Paper>

      {/* ⭐ Данные и конфиденциальность */}
      <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
          <SecurityIcon sx={{ color: '#1976d2' }} />
          <Typography variant="subtitle1" fontWeight={700}>Данные и конфиденциальность</Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Выгрузка и удаление персональных данных (152-ФЗ).
        </Typography>
        <Stack spacing={1}>
          <Button
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={handleExport}
            fullWidth
          >
            Выгрузить мои данные
          </Button>
          <Button
            variant="outlined"
            color="error"
            startIcon={<DeleteForeverIcon />}
            onClick={() => {
              setDeleteBlocking([]);
              setDeleteSoloObjects(false);
              setDeleteModalOpen(true);
            }}
            fullWidth
          >
            Удалить аккаунт
          </Button>
        </Stack>
      </Paper>

      {/* ⭐ О приложении */}
      <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
          <InfoIcon sx={{ color: '#1976d2' }} />
          <Typography variant="subtitle1" fontWeight={700}>О приложении</Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          FRAME — платформа для прораба: объекты, сметы, бригады, склад и аренда в одном месте.
        </Typography>
        <List disablePadding>
          <ListItemButton onClick={() => navigate('/terms')} sx={{ borderRadius: 1 }}>
            <ListItemIcon sx={{ minWidth: 36 }}><DescriptionIcon sx={{ color: '#1976d2' }} /></ListItemIcon>
            <ListItemText primary="Пользовательское соглашение" />
            <ChevronRightIcon sx={{ color: 'text.secondary' }} />
          </ListItemButton>
          <ListItemButton onClick={() => navigate('/privacy')} sx={{ borderRadius: 1 }}>
            <ListItemIcon sx={{ minWidth: 36 }}><PrivacyTipIcon sx={{ color: '#1976d2' }} /></ListItemIcon>
            <ListItemText primary="Политика конфиденциальности" />
            <ChevronRightIcon sx={{ color: 'text.secondary' }} />
          </ListItemButton>
          <ListItemButton onClick={() => navigate('/help')} sx={{ borderRadius: 1 }}>
            <ListItemIcon sx={{ minWidth: 36 }}><HelpOutlineIcon sx={{ color: '#1976d2' }} /></ListItemIcon>
            <ListItemText primary="Помощь" />
            <ChevronRightIcon sx={{ color: 'text.secondary' }} />
          </ListItemButton>
          {/* ⭐ №179/№465: «Подсказки разделов» — переключатель вместо кнопки сброса */}
          <ListItem sx={{ borderRadius: 1, pr: 0.5 }}>
            <ListItemIcon sx={{ minWidth: 36 }}>
              <InfoIcon sx={{ color: '#1976d2' }} />
            </ListItemIcon>
            <ListItemText
              primary="Подсказки разделов"
              secondary={
                introsEnabled
                  ? 'Показываются при первом входе в раздел'
                  : 'Скрыты во всех разделах'
              }
            />
            <Switch
              edge="end"
              checked={introsEnabled}
              onChange={(event) => {
                const next = event.target.checked;
                const count = setIntrosEnabled(next);
                setIntrosEnabledState(next);
                notify(
                  next
                    ? count > 0
                      ? `Подсказки включены: ${count}`
                      : 'Подсказки включены'
                    : 'Подсказки скрыты во всех разделах',
                );
              }}
              inputProps={{ 'aria-label': 'Подсказки разделов' }}
            />
          </ListItem>
        </List>
      </Paper>

      {/* Модалка подтверждения удаления аккаунта (№130, №451) */}
      <Modal open={deleteModalOpen} onClose={closeDeleteModal} disableRestoreFocus>
        <Paper sx={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%)',
          width: { xs: '90%', sm: 460 }, p: 4, borderRadius: 2,
        }}>
          <Typography variant="h6" gutterBottom>Удалить аккаунт?</Typography>
          <Alert severity="error" sx={{ mb: 2 }}>
            Аккаунт будет обезличен, вход станет невозможен. Общие данные объектов
            (сметы, акты, склад) останутся у остальных участников — они им принадлежат.
          </Alert>

          {deleteBlocking.length > 0 && (
            <>
              <Alert severity="warning" sx={{ mb: 1.5 }}>
                Вы единственный администратор этих объектов, а в них есть другие участники:
              </Alert>
              <Box component="ul" sx={{ m: 0, pl: 2.5, mb: 1.5 }}>
                {deleteBlocking.map((obj) => (
                  <Typography component="li" variant="body2" key={obj.id}>{obj.name}</Typography>
                ))}
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                Передайте админку участнику или удалите объект в разделе «Объекты». Либо отметьте
                вариант ниже — тогда эти объекты и их данные удалятся вместе с аккаунтом.
              </Typography>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={deleteSoloObjects}
                    onChange={(e) => setDeleteSoloObjects(e.target.checked)}
                    color="error"
                  />
                }
                label={<Typography variant="body2">Удалить эти объекты вместе с аккаунтом</Typography>}
                sx={{ mb: 0.5 }}
              />
              <Button
                size="small"
                variant="text"
                onClick={() => {
                  closeDeleteModal();
                  navigate('/objects');
                }}
                sx={{ textTransform: 'none', px: 0 }}
              >
                Перейти к объектам
              </Button>
            </>
          )}

          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2, mt: 2 }}>
            <Button variant="outlined" onClick={closeDeleteModal}>Отмена</Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => void handleDeleteAccount(deleteSoloObjects && deleteBlocking.length > 0)}
            >
              {deleteBlocking.length > 0 && deleteSoloObjects ? 'Удалить всё' : 'Удалить'}
            </Button>
          </Box>
        </Paper>
      </Modal>
    </Box>
  );
};

export default Settings;
