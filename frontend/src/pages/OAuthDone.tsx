// frontend/src/pages/OAuthDone.tsx
// ⭐ №421: возврат от Яндекса. Бэкенд уже поставил HttpOnly-cookie, но профиля в
// localStorage ещё нет — поэтому спрашиваем /auth/me и уводим сразу в приложение.
// Раньше редирект шёл на «/», и человек видел лендинг с кнопкой «Войти».
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { getApiErrorMessage } from '../utils/errors';

const OAuthDone: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    // login/navigate меняются от рендера к рендеру — запускаем ровно один раз на попытку
    if (started.current) return;
    started.current = true;
    let cancelled = false;

    api
      .get('/auth/me')
      .then(({ data }) => {
        if (cancelled) return;
        if (!data?.id) throw new Error('Сервер не вернул профиль');
        login(data);
        navigate('/home', { replace: true });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Cookie нет/просрочена — честно говорим и предлагаем войти заново
        setError(getApiErrorMessage(err, 'Не удалось завершить вход через Яндекс'));
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const retry = () => {
    started.current = false;
    setError('');
    setAttempt((n) => n + 1);
  };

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
        bgcolor: '#f3f4f6',
      }}
    >
      {error ? (
        <>
          <Alert severity="error" sx={{ maxWidth: 420 }}>
            {error}. Попробуйте войти ещё раз.
          </Alert>
          <Box sx={{ display: 'flex', gap: 2 }}>
            <Button variant="contained" onClick={retry}>
              Повторить
            </Button>
            <Button variant="outlined" onClick={() => navigate('/login', { replace: true })}>
              Войти по паролю
            </Button>
          </Box>
        </>
      ) : (
        <>
          <CircularProgress />
          <Typography color="text.secondary">Входим в приложение…</Typography>
        </>
      )}
    </Box>
  );
};

export default OAuthDone;
