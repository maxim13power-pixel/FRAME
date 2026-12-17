// frontend/src/components/ErrorBoundary.tsx
// ⭐ №430: белый экран при переходах. Причина: после каждого деплоя имена чанков меняются,
// старая вкладка просит уже удалённый файл → lazy-страница падает → React размонтирует
// всё дерево и остаётся пустота. Плюс любая ошибка рендера раньше тоже давала пустоту.
// Теперь: один автоматический reload при ошибке загрузки чанка и понятный экран для остальных.
import React from 'react';
import { Box, Button, Typography } from '@mui/material';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

const CHUNK_ERROR =
  /dynamically imported module|Importing a module script failed|Loading chunk .* failed|ChunkLoadError/i;

const RELOAD_KEY = 'frame:chunk-reload-at';

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Ошибка интерфейса:', error, info.componentStack);
    if (!CHUNK_ERROR.test(error.message)) return;
    // Один reload на 10 секунд — защита от бесконечного цикла, если файл реально битый
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last > 10000) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 3,
          textAlign: 'center',
          bgcolor: '#f4f7fb',
        }}
      >
        <Typography sx={{ fontSize: 20, fontWeight: 800, color: '#0a1a30' }}>
          Не удалось открыть раздел
        </Typography>
        <Typography sx={{ maxWidth: 420, color: '#5a6b82', lineHeight: 1.6 }}>
          Скорее всего страница обновилась на сервере. Нажмите кнопку — данные и вход сохранены.
        </Typography>
        <Button
          variant="contained"
          disableElevation
          onClick={() => window.location.reload()}
          sx={{ minHeight: 46, px: 3, borderRadius: 2.5, fontWeight: 800 }}
        >
          Обновить страницу
        </Button>
        <Button onClick={() => window.location.assign('/home')} sx={{ textTransform: 'none' }}>
          На главную
        </Button>
      </Box>
    );
  }
}
