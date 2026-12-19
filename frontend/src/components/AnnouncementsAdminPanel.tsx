// frontend/src/components/AnnouncementsAdminPanel.tsx
// ⭐ №460: управление объявлениями в админке (создать / изменить / скрыть / удалить).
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
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useFeedback } from '../contexts/FeedbackContext';
import { getApiErrorMessage } from '../utils/errors';
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  fetchAdminAnnouncements,
  updateAdminAnnouncement,
} from '../services/adminService';
import type { AdminAnnouncement } from '../services/adminService';

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU');
};

const fmtDateTime = (iso: string | null | undefined) => {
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

const toDateInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const AnnouncementsAdminPanel: React.FC = () => {
  const { success, error: notifyError, confirm } = useFeedback();
  const [items, setItems] = useState<AdminAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AdminAnnouncement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setItems(await fetchAdminAnnouncements());
    } catch (err: unknown) {
      setLoadError(getApiErrorMessage(err, 'Не удалось загрузить объявления'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setBody('');
    setLinkUrl('');
    setExpiresAt('');
    setIsActive(true);
    setDialogOpen(true);
  };

  const openEdit = (item: AdminAnnouncement) => {
    setEditing(item);
    setTitle(item.title);
    setBody(item.body);
    setLinkUrl(item.linkUrl ?? '');
    setExpiresAt(toDateInput(item.expiresAt));
    setIsActive(item.isActive);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (title.trim().length < 3) {
      notifyError('Заголовок: минимум 3 символа');
      return;
    }
    if (body.trim().length < 3) {
      notifyError('Текст: минимум 3 символа');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        body: body.trim(),
        linkUrl: linkUrl.trim() || null,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
        isActive,
      };
      if (editing) {
        await updateAdminAnnouncement(editing.id, payload);
        success('Объявление обновлено');
      } else {
        await createAdminAnnouncement(payload);
        success('Объявление опубликовано');
      }
      setDialogOpen(false);
      void load();
    } catch (err: unknown) {
      notifyError(getApiErrorMessage(err, 'Не удалось сохранить объявление'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: AdminAnnouncement) => {
    const ok = await confirm({
      title: 'Удалить объявление?',
      text: `«${item.title}» пропадёт у всех пользователей. Прочтения тоже удалятся.`,
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteAdminAnnouncement(item.id);
      success('Объявление удалено');
      void load();
    } catch (err: unknown) {
      notifyError(getApiErrorMessage(err, 'Не удалось удалить объявление'));
    }
  };

  return (
    <>
      <Paper sx={{ p: 2, borderRadius: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
          <Typography variant="h6" fontWeight={700} sx={{ flexGrow: 1 }}>
            Объявления
          </Typography>
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
            Добавить
          </Button>
        </Box>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
          Показываются в «колокольчике» на Главной, пока активны и не истёк срок. После открытия
          пользователем объявление считается прочитанным.
        </Typography>
        {loadError && (
          <Alert
            severity="error"
            sx={{ mb: 1.5 }}
            action={
              <Button color="inherit" size="small" onClick={() => void load()}>
                Повторить
              </Button>
            }
          >
            {loadError}
          </Alert>
        )}
        {loading && items.length === 0 ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : items.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
            Объявлений пока нет.
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {items.map((item) => (
              <Paper key={item.id} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                  <Typography fontWeight={600} sx={{ flexGrow: 1 }}>
                    {item.title}
                  </Typography>
                  <Chip
                    size="small"
                    label={item.isActive ? 'Активно' : 'Скрыто'}
                    color={item.isActive ? 'success' : 'default'}
                    variant={item.isActive ? 'filled' : 'outlined'}
                  />
                </Box>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ whiteSpace: 'pre-line', mt: 0.5 }}
                >
                  {item.body}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                  Создано {fmtDateTime(item.createdAt)} · прочитали: {item.readCount}
                  {item.expiresAt ? ` · до ${fmtDate(item.expiresAt)}` : ''}
                  {item.linkUrl ? ` · ${item.linkUrl}` : ''}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                  <Button size="small" variant="outlined" onClick={() => openEdit(item)}>
                    Редактировать
                  </Button>
                  <Button size="small" color="error" onClick={() => void handleDelete(item)}>
                    Удалить
                  </Button>
                </Box>
              </Paper>
            ))}
          </Stack>
        )}
      </Paper>
      <Dialog
        open={dialogOpen}
        onClose={() => {
          if (!saving) setDialogOpen(false);
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{editing ? 'Изменить объявление' : 'Новое объявление'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Заголовок"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              inputProps={{ maxLength: 120 }}
              fullWidth
              required
            />
            <TextField
              label="Текст"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              multiline
              minRows={3}
              maxRows={8}
              inputProps={{ maxLength: 2000 }}
              fullWidth
              required
            />
            <TextField
              label="Ссылка (необязательно)"
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="/pricing или https://..."
              helperText="Внутренний путь (/...) или http(s)://; пусто — без кнопки"
              fullWidth
            />
            <TextField
              label="Действует до (необязательно)"
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              InputLabelProps={{ shrink: true }}
              helperText="Пусто — бессрочно. Объявление показывается сразу после сохранения"
              fullWidth
            />
            <FormControlLabel
              control={
                <Switch
                  checked={isActive}
                  onChange={(event) => setIsActive(event.target.checked)}
                />
              }
              label="Показывать пользователям"
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>
            Отмена
          </Button>
          <Button variant="contained" onClick={() => void handleSave()} disabled={saving}>
            {saving ? 'Сохраняем…' : 'Сохранить'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default AnnouncementsAdminPanel;
