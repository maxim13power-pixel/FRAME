import React, { useEffect, useState } from 'react';
import {
  Box,
  Paper,
  Typography,
  Button,
  CircularProgress,
  Alert,
  Chip,
  Stack,
  Divider,
} from '@mui/material';
import HomeWorkIcon from '@mui/icons-material/HomeWork';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useParams, useNavigate } from 'react-router-dom';
import { getInviteInfo, getInviteStatus, acceptInvite } from '../services/inviteService';
import { useAuth } from '../contexts/AuthContext';
import type { AccessRole } from '../services/accessService';
import { useTheme, useMediaQuery } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { STORE_URLS } from '../config';
import { getApiErrorMessage } from '../utils/errors';

// ⭐ Инфа о приглашении (приходит с публичного эндпоинта)
interface InviteInfo {
  token: string;
  role: AccessRole;
  hidePrices: boolean;
  creator: { id: number; fullName: string | null; email: string | null; phone: string | null };
  object: { id: number; name: string; address: string };
  project?: { id: number; name: string } | null;
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
}

const roleLabel = (role: AccessRole) => {
  switch (role) {
    case 'CUSTOMER': return '👑 Администратор объекта';
    case 'FOREMAN': return '👷 Прораб';
    case 'VIEWER': return '👁 Наблюдатель';
    default: return role;
  }
};

const AcceptInvite: React.FC = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  // ⭐ Есть ли в сторах наше приложение (появится позже)?
  const hasAppInStores = Boolean(STORE_URLS.ruStore || STORE_URLS.appStore || STORE_URLS.playMarket);
  const { token: inviteToken } = useParams<{ token: string }>();
  const { token } = useAuth();
  const navigate = useNavigate();

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  // ⭐ №341: что будет при принятии — уже есть доступ / понижение роли
  const [status, setStatus] = useState<{
    alreadyHasAccess: 'object' | 'project' | null;
    role?: AccessRole;
    // ⭐ №354: ссылка понизила бы последнего администратора — блокируем
    blocked?: boolean;
    blockedMessage?: string;
    changes?: {
      role: { from: AccessRole; to: AccessRole } | null;
      hidePrices: { from: boolean; to: boolean } | null;
      canCreateProjects: { from: boolean; to: boolean } | null;
    };
    downgrade?: { fromRole: AccessRole; toRole: AccessRole; projects: string[] };
  } | null>(null);
  // ⭐ №342: текст экрана после успеха (принятие или обновление прав)
  const [resultText, setResultText] = useState('Приглашение принято!');

  // ⭐ Загружаем инфу о приглашении (публичный эндпоинт, без JWT)
  useEffect(() => {
    if (!inviteToken) return;
    const load = async () => {
      try {
        setLoading(true);
        const data = await getInviteInfo(inviteToken);
        setInfo(data);
      } catch (err: unknown) {
        setError(getApiErrorMessage(err, 'Не удалось загрузить приглашение'));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [inviteToken]);

  // ⭐ №341: если пользователь уже вошёл — спросим, что даст ссылка
  useEffect(() => {
    if (!inviteToken || !token) return;
    let alive = true;
    getInviteStatus(inviteToken)
      .then((data) => {
        if (alive) setStatus(data);
      })
      .catch(() => {
        if (alive) setStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [inviteToken, token]);

  // ⭐ Принять приглашение (для залогиненных)
  const handleAccept = async (confirmDowngrade = false) => {
    if (!token || !inviteToken) return;
    setAccepting(true);
    setError('');
    try {
      const acceptedInvite = await acceptInvite(inviteToken, confirmDowngrade);
      if (acceptedInvite.alreadyHasAccess) {
        // ссылка не «сгорела», просто доступа уже не нужно
        setStatus({
          alreadyHasAccess: acceptedInvite.scope ?? 'object',
          role: acceptedInvite.role,
        });
        return;
      }
      if (acceptedInvite.updated) {
        // ⭐ №342: ссылка поменяла роль/цены у существующего объектного доступа
        setResultText('Права обновлены по ссылке');
        setAccepted(true);
        setTimeout(() => navigate('/objects'), 1500);
        return;
      }
      setAccepted(true);
      // Через 1.5 сек уводим в объект или сразу в проект
      setTimeout(
        () =>
          navigate(
            acceptedInvite.projectId
              ? `/objects/${acceptedInvite.objectId}/projects/${acceptedInvite.projectId}/materials`
              : '/objects',
          ),
        1500,
      );
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Не удалось принять приглашение'));
    } finally {
      setAccepting(false);
    }
  };

  // ⭐ Для незалогиненных: запоминаем ссылку и ведём на логин
  const handleGoLogin = () => {
    if (!inviteToken) return;
    localStorage.setItem('pendingInviteToken', inviteToken);
    navigate('/login');
  };
      // TODO(P2): плашка «скоро в сторах» СЕЙЧАС НЕ РЕНДЕРИТСЯ — блок стоит ВНЕ return.
      // UI молча не меняем (нужно дизайн-решение) — помечаем выражение намеренно неиспользуемым.
      // Перенести блок в разметку ниже — задача P2.
      void (
      isMobile && !hasAppInStores && (
        <Alert
          severity="info"
          icon={<DownloadIcon />}
          sx={{ mb: 2, mx: 'auto', maxWidth: 500 }}
        >
          <b>📱 Скоро здесь будет кнопка «Открыть в приложении»</b>
          <br />
          <small>
            Пока FRAME доступен только через браузер. Приложение для iOS / Android
            появится в следующих версиях — ссылка-приглашение будет открывать
            приложение сразу на нужном экране.
          </small>
        </Alert>
      ));
  return (    
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
      }}
    >
      <Paper sx={{ p: 4, borderRadius: 3, maxWidth: 440, width: '100%', textAlign: 'center' }}>
        {loading ? (
          <Box sx={{ py: 4 }}><CircularProgress /></Box>
        ) : error && !info ? (
          /* Ссылка не найдена / отозвана / истекла */
          <>
            <Typography variant="h6" gutterBottom>😕 Что-то пошло не так</Typography>
            <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>
            <Button variant="contained" onClick={() => navigate('/')}>На главную</Button>
          </>
        ) : accepted ? (
          /* Успешное принятие */
          <>
            <CheckCircleIcon sx={{ fontSize: 64, color: '#4caf50', mb: 2 }} />
            <Typography variant="h6" gutterBottom>{resultText}</Typography>
            <Typography color="text.secondary">Перенаправляем вас в список объектов…</Typography>
          </>
        ) : info ? (
          /* Карточка приглашения */
          <>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
              📩 Приглашение в <span style={{ color: '#1976d2' }}>FRAME</span>
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              {info.creator.fullName || info.creator.email || info.creator.phone} приглашает вас
            </Typography>

            <Box sx={{ bgcolor: '#f5f7fa', borderRadius: 2, p: 2, mb: 2, textAlign: 'left' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <HomeWorkIcon sx={{ color: '#1976d2' }} />
                <Typography variant="h6">{info.object.name}</Typography>
              </Box>
              <Typography variant="body2" color="text.secondary">{info.object.address}</Typography>
              {info.project && (
                <>
                  <Divider sx={{ my: 1.5 }} />
                  <Typography variant="body2">
                    Проект: <b>{info.project.name}</b>
                  </Typography>
                </>
              )}
              <Divider sx={{ my: 1.5 }} />
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2">Ваша роль:</Typography>
                <Chip
                  label={roleLabel(info.role)}
                  size="small"
                  color={info.role === 'CUSTOMER' ? 'success' : 'primary'}
                />
              </Stack>
              {info.hidePrices && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 1 }}
                >
                  <VisibilityOffIcon sx={{ fontSize: 16 }} />
                  Цены будут скрыты для вас — вы увидите объёмы и прогресс работ.
                </Typography>
              )}
            </Box>

            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

            {token ? (
              status?.blocked ? (
                <>
                  <Alert severity="error" sx={{ mb: 2, textAlign: 'left' }}>
                    {status.blockedMessage ||
                      'Эту ссылку нельзя применить: она понизит права последнего администратора объекта.'}
                  </Alert>
                  <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    onClick={() => navigate('/objects')}
                  >
                    Открыть объекты
                  </Button>
                </>
              ) : status?.changes ? (
                (() => {
                  const roleWeight: Record<AccessRole, number> = {
                    CUSTOMER: 3,
                    FOREMAN: 2,
                    VIEWER: 1,
                  };
                  const c = status.changes;
                  const worse =
                    (c.role != null && roleWeight[c.role.to] < roleWeight[c.role.from]) ||
                    (c.hidePrices?.to === true && c.hidePrices?.from === false) ||
                    (c.canCreateProjects?.from === true &&
                      c.canCreateProjects?.to === false);
                  const lines: string[] = [];
                  if (c.role) {
                    lines.push(
                      `сейчас роль «${roleLabel(c.role.from)}», по ссылке — «${roleLabel(c.role.to)}»`,
                    );
                  }
                  if (c.hidePrices) {
                    lines.push(
                      c.hidePrices.to
                        ? 'цены будут скрыты'
                        : 'цены будут открыты',
                    );
                  }
                  if (c.canCreateProjects) {
                    lines.push(
                      c.canCreateProjects.to
                        ? 'появится право создавать проекты'
                        : 'право создавать проекты будет снято',
                    );
                  }
                  return (
                    <>
                      <Alert severity={worse ? 'warning' : 'info'} sx={{ mb: 2, textAlign: 'left' }}>
                        Ссылка изменит ваш доступ: {lines.join('; ')}.
                        {worse ? ' Это уменьшит ваши права.' : ''}
                      </Alert>
                      <Button
                        variant="contained"
                        size="large"
                        fullWidth
                        color={worse ? 'warning' : 'primary'}
                        onClick={() => void handleAccept(false)}
                        disabled={accepting}
                      >
                        {accepting ? <CircularProgress size={24} /> : 'Применить изменения'}
                      </Button>
                      <Button fullWidth sx={{ mt: 1 }} onClick={() => navigate('/objects')}>
                        Отмена
                      </Button>
                    </>
                  );
                })()
              ) : status?.alreadyHasAccess ? (
                <>
                  <Alert severity="info" sx={{ mb: 2, textAlign: 'left' }}>
                    {status.alreadyHasAccess === 'object'
                      ? 'У вас уже есть доступ ко всему объекту и всем его проектам — принимать ссылку не нужно.'
                      : 'У вас уже есть доступ к этому проекту — ссылка ничего не изменит.'}
                  </Alert>
                  <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    onClick={() => navigate('/objects')}
                  >
                    Открыть объекты
                  </Button>
                </>
              ) : status?.downgrade ? (
                <>
                  <Alert severity="warning" sx={{ mb: 2, textAlign: 'left' }}>
                    Сейчас у вас роль «{roleLabel(status.downgrade.fromRole)}»
                    {status.downgrade.projects.length > 0
                      ? ` в проекте «${status.downgrade.projects.join('», «')}»`
                      : ''}
                    . По этой ссылке вы получите роль «
                    {roleLabel(status.downgrade.toRole)}» и права прораба потеряете.
                  </Alert>
                  <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    color="warning"
                    onClick={() => void handleAccept(true)}
                    disabled={accepting}
                  >
                    {accepting ? <CircularProgress size={24} /> : 'Продолжить'}
                  </Button>
                  <Button fullWidth sx={{ mt: 1 }} onClick={() => navigate('/objects')}>
                    Отмена
                  </Button>
                </>
              ) : (
                <Button
                  variant="contained"
                  size="large"
                  fullWidth
                  onClick={() => void handleAccept(false)}
                  disabled={accepting}
                >
                  {accepting ? <CircularProgress size={24} /> : '✅ Принять приглашение'}
                </Button>
              )
            ) : (
              <>
                <Button variant="contained" size="large" fullWidth onClick={handleGoLogin}>
                  🔑 Войти и принять
                </Button>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                  После входа вы автоматически вернётесь на эту страницу.
                </Typography>
              </>
            )}
          </>
        ) : null}
      </Paper>
    </Box>
  );
};

export default AcceptInvite;