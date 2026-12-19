// frontend/src/components/NotificationsBell.tsx
// ⭐ №460: колокольчик объявлений на Главной (мобильная шапка + десктоп над «Расчёт по всем объектам»).
// Показывается при наличии непрочитанных активных объявлений; после открытия все считаются
// прочитанными, и колокольчик исчезает до следующего объявления.
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Badge,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Popover,
  Typography,
} from '@mui/material';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import CloseIcon from '@mui/icons-material/Close';
import {
  fetchActiveAnnouncements,
  markAllAnnouncementsRead,
} from '../services/announcementsService';
import type { AnnouncementItem } from '../services/announcementsService';
import { useRefreshOnFocus } from '../hooks/useRefreshOnFocus';
import { getApiErrorMessage } from '../utils/errors';

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
};

const NotificationsBell: React.FC = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const load = useCallback(async (silent: boolean) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchActiveAnnouncements();
      setItems(data.items);
      setUnread(data.unread);
      setError('');
    } catch (err: unknown) {
      if (!silent) {
        setError(getApiErrorMessage(err, 'Не удалось загрузить уведомления'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  // ⭐ №460: новые объявления подтягиваем без перезагрузки — опрос раз в 30 с,
  // пока вкладка/приложение на экране (при возврате на вкладку — ещё и useRefreshOnFocus).
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useRefreshOnFocus(() => {
    void load(true);
  }, { minIntervalMs: 60_000 });

  const open = Boolean(anchorEl);

  const handleOpen = async (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
    if (unread === 0) return;
    setItems((prev) => prev.map((item) => ({ ...item, read: true })));
    setUnread(0);
    try {
      await markAllAnnouncementsRead();
    } catch {
      void load(true);
    }
  };

  const handleClose = () => setAnchorEl(null);

  const handleLink = (url: string) => {
    handleClose();
    if (/^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      navigate(url);
    }
  };

  // Нет непрочитанных (или ещё грузится) и попап закрыт — колокольчик не показываем.
  if (!open && (loading || unread === 0 || items.length === 0)) return null;

  return (
    <>
      <IconButton
        onClick={(event) => void handleOpen(event)}
        aria-label="Уведомления"
        sx={{
          bgcolor: 'rgba(0,0,0,0.06)',
          color: '#424242',
          '&:hover': { bgcolor: 'rgba(0,0,0,0.10)' },
          flexShrink: 0,
        }}
      >
        <Badge badgeContent={unread} color="error" max={99}>
          <NotificationsNoneIcon />
        </Badge>
      </IconButton>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              width: { xs: 'calc(100vw - 24px)', sm: 380 },
              maxWidth: '100vw',
              maxHeight: '70vh',
              overflowY: 'auto',
              p: 2,
              borderRadius: 2,
            },
          },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
          <Typography variant="subtitle2" fontWeight={700} sx={{ flexGrow: 1 }}>
            Уведомления
          </Typography>
          <IconButton size="small" onClick={handleClose} aria-label="Закрыть уведомления">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
        {loading && items.length === 0 ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={24} />
          </Box>
        ) : error ? (
          <Typography variant="body2" color="error">
            {error}
          </Typography>
        ) : items.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Пока нет уведомлений.
          </Typography>
        ) : (
          items.map((item) => (
            <Box
              key={item.id}
              sx={{
                py: 1.25,
                borderBottom: '1px solid',
                borderColor: 'divider',
                '&:last-of-type': { borderBottom: 'none', pb: 0.5 },
              }}
            >
              <Typography variant="body2" fontWeight={700}>
                {item.title}
              </Typography>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ whiteSpace: 'pre-line', mt: 0.5 }}
              >
                {item.body}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                {fmtDate(item.startsAt)}
              </Typography>
              {item.linkUrl && (
                <Button
                  size="small"
                  sx={{ mt: 0.5, px: 0 }}
                  onClick={() => handleLink(item.linkUrl as string)}
                >
                  Подробнее
                </Button>
              )}
            </Box>
          ))
        )}
      </Popover>
    </>
  );
};

export default NotificationsBell;
