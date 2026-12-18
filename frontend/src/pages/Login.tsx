import React, { useState } from 'react';
import {
  TextField,
  Button,
  Box,
  Typography,
  Paper,
  Checkbox,
  FormControlLabel,
  Link,
  Alert,
  Stack,
  Divider,
} from '@mui/material';
import api, { API_URL } from '../services/api';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { useAuth } from '../contexts/AuthContext'; // добавить эту строку
import { getApiErrorMessage } from '../utils/errors';
import SmartCaptcha from '../components/SmartCaptcha'; // ⭐ №217

interface LoginErrorPayload {
  code?: string;
  message?: string;
  attemptsLeft?: number;
  retryAfterSeconds?: number;
  captchaRequired?: boolean;
}

const Login: React.FC = () => {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  // ⭐ №160: по умолчанию «Запомнить меня» включён — сессия живёт 180 дней
  // (без галочки — 15 дней). Оба срока безопасны: токен можно отозвать
  // кнопкой «Выйти на всех устройствах» (tokenVersion).
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const handleClickShowPassword = () => setShowPassword((show) => !show);
  const [error, setError] = useState('');
  // ⭐ №217: после нескольких неудач сервер требует капчу (защита от перебора)
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // ключ пересоздаёт виджет: токен капчи одноразовый, после ошибки нужен новый
  const [captchaKey, setCaptchaKey] = useState(0);
  const [loading, setLoading] = useState(false); // ⭐ кнопка не выглядит мёртвой при запросе
  const navigate = useNavigate();
  const location = useLocation();
  // ⭐ Шаг 99 (P1-6): возвращаем юзера на страницу, с которой его выбросило на логин
  // (ProtectedRoute кладёт исходный адрес в location.state.from)
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';
  const { login } = useAuth();

  // ⭐ ФИКС БАГА: страница перезагружалась при ошибке входа из-за нативного
  // сабмита формы. Теперь логика в doLogin() БЕЗ события формы, а кнопка
  // имеет type="button" — нативный сабмит полностью исключён.
  // Ошибка входа остаётся на экране, юзер её видит и понимает что неверный пароль.
  const doLogin = async () => {
    setError(''); // сбрасываем прошлую ошибку перед новой попыткой
    setLoading(true);
    try {
      const response = await api.post('/auth/login', {
        phone,
        password,
        rememberMe,
        // ⭐ №217: токен уходит только когда его требует сервер
        captchaToken: captchaToken ?? undefined,
      });
      login(response.data.user, response.data.sessionExpiresAt);
      navigate(from, { replace: true });
    } catch (err: unknown) {
      const payload = (err as { response?: { data?: LoginErrorPayload } })?.response?.data;
      const message = getApiErrorMessage(err, 'Ошибка входа');

      if (payload?.code === 'CAPTCHA_REQUIRED') {
        setCaptchaRequired(true);
        setCaptchaToken(null);
        setCaptchaKey((k) => k + 1); // одноразовый токен — новый виджет
        setError(message);
      } else if (payload?.code === 'LOGIN_LOCKED') {
        setError(message);
      } else if (payload?.code === 'BAD_CREDENTIALS') {
        if (payload.captchaRequired) {
          setCaptchaRequired(true);
          setCaptchaToken(null);
          setCaptchaKey((k) => k + 1);
        }
        const left =
          typeof payload.attemptsLeft === 'number' && payload.attemptsLeft > 0
            ? ` Осталось попыток: ${payload.attemptsLeft}.`
            : '';
        setError(message + left);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  // ⭐ Enter в любом поле формы → логин (сохраняем удобство как было)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      doLogin();
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        backgroundColor: '#f0f4fa',
        position: 'relative', // ⭐ Шаг 68: внешние отступы как у Register
      }}
    >
      <Paper
        elevation={0}
        sx={{
          p: 4,
          borderRadius: 4,
          width: '100%',
          maxWidth: 400, // ⭐ Шаг 68: ширина как у Register (было 380)
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* ⭐ №416: возврат на лендинг приложения (раньше вело во внешний мессенджер) */}
        <Link
          component={RouterLink}
          to="/"
          underline="hover"
          sx={{ alignSelf: 'flex-start', mb: 1, color: '#1565c0', fontSize: '0.9rem' }}
        >
          ← Вернуться на сайт
        </Link>
        {/* Логотип + название — ⭐ №417: ведёт на главную (раньше в Telegram-канал) */}
        <Box
          component={RouterLink}
          to="/"
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textDecoration: 'none',
            color: 'inherit',
            mb: 2,
            transition: 'transform 0.2s ease-in-out',
            '&:hover': {
              transform: 'scale(1.02)',
            },
          }}
        >
          {/* ⭐ Логотип: обычный img без круглой маски Avatar — иначе срезаются нижние «кирпичи» */}
          <Box
            component="img"
            src="/images/frame-logo2.svg?v=2"
            alt="FRAME"
            sx={{
              width: 100,
              height: 100,
              display: 'block',
              mb: 0.1,
              animation: 'pulse 5s infinite ease-in-out',
              '@keyframes pulse': {
                '0%': { transform: 'scale(1)' },
                '50%': { transform: 'scale(1.05)' },
                '100%': { transform: 'scale(1)' },
              },
            }}
          />
          <Typography
            component="h1"
            variant="h4"
            sx={{
              fontWeight: 780,
              letterSpacing: '1px',
              color: '#04164b',
              textShadow: '1px 1px 2px rgba(0,0,0,0.05)',
              fontSize: '1.8rem',
            }}
          >
            FRAME
          </Typography>
        </Box>
        {/* ⭐ Строка-переход на регистрацию (стиль Smetter) */}
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ width: '100%', mb: 2, textAlign: 'left', fontSize: '0.9rem' }}
        >
          Если вы еще не зарегистрированы, пожалуйста, перейдите на страницу{' '}
          <Link
            component="button"
            type="button"
            onClick={() => navigate('/register')}
            underline="always"
            sx={{
              color: '#1976d2',
              fontSize: '0.9rem',
              p: 0,
              lineHeight: 'inherit',
              verticalAlign: 'baseline',
            }}
          >
            регистрации
          </Link>
        </Typography>
        {/* Форма */}
        <Box component="form" noValidate width="100%" onKeyDown={handleKeyDown}>
          {/* ⭐ №440: вход через Яндекс — сверху, чтобы кнопка была видна без скролла
              на невысоких экранах; текст без склонения («с Яндекс»). */}
          <Button
            type="button"
            fullWidth
            variant="outlined"
            onClick={() => {
              window.location.href = `${API_URL}/auth/oauth/yandex/start`;
            }}
            sx={{
              py: 1.2,
              borderRadius: 2,
              textTransform: 'none',
              fontWeight: 'bold',
              borderColor: '#fc3f1d',
              color: '#fc3f1d',
              '&:hover': { borderColor: '#e0350f', bgcolor: 'rgba(252,63,29,0.06)' },
            }}
          >
            Войти с Яндекс
          </Button>
          <Divider sx={{ my: 2 }}>или</Divider>
          {/* ⭐ Шаг 68: поля в Stack с единым шагом 16px, как в Register (было margin="normal" = 32px между полями) */}
          <Stack spacing={2}>
            <TextField
              fullWidth
              required
              margin="none"
              label="Email"
              autoComplete="username"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              sx={{
                '& .MuiOutlinedInput-root': {
                  backgroundColor: 'white',
                  borderRadius: 2,
                  transition: 'background-color 0.2s', // ⭐ плавный переход как у поля пароля
                  '&:hover .MuiOutlinedInput-notchedOutline': {
                    borderColor: '#1976d2',
                  },
                  '&.Mui-focused': {
                    backgroundColor: '#e3f2fd', // ⭐ голубая заливка как у поля пароля
                    '& .MuiOutlinedInput-notchedOutline': {
                      borderColor: '#1976d2',
                      borderWidth: 2,
                    },
                  },
                },
              }}
            />
            <TextField
              fullWidth
              required
              margin="none"
              label="Пароль"
              autoComplete="current-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        aria-label="toggle password visibility"
                        onClick={handleClickShowPassword}
                        edge="end"
                        disableRipple
                        sx={{
                          backgroundColor: 'transparent !important',
                          '&:hover': { backgroundColor: 'transparent !important' },
                          '&:focus': { outline: 'none' },
                        }}
                      >
                        {showPassword ? <VisibilityOff /> : <Visibility />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  backgroundColor: 'white',
                  borderRadius: 2,
                  transition: 'background-color 0.2s',
                  '&:hover .MuiOutlinedInput-notchedOutline': {
                    borderColor: '#1976d2',
                  },
                  '&.Mui-focused': {
                    backgroundColor: '#e3f2fd', // голубая заливка при фокусе
                    '& .MuiOutlinedInput-notchedOutline': {
                      borderColor: '#1976d2',
                      borderWidth: 2,
                    },
                  },
                },
                // прозрачный фон у области глазка всегда
                '& .MuiInputAdornment-root': {
                  backgroundColor: 'transparent !important',
                },
                '& .MuiIconButton-root': {
                  backgroundColor: 'transparent !important',
                  outline: 'none',
                },
                // дополнительно при фокусе (чтобы перебить возможные стили)
                '& .MuiOutlinedInput-root.Mui-focused .MuiInputAdornment-root': {
                  backgroundColor: 'transparent !important',
                },
                '& .MuiOutlinedInput-root.Mui-focused .MuiIconButton-root': {
                  backgroundColor: 'transparent !important',
                },
              }}
            />
          </Stack>
          {/* ⭐ Строка: «Запомнить меня» (мелкий шрифт) + «Забыли пароль?» справа (стиль Smetter) */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2 }}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  color="primary"
                  sx={{
                    '&.Mui-checked': {
                      color: '#1976d2',
                    },
                  }}
                />
              }
              label="Запомнить меня"
              sx={{
                mr: 0,
                '& .MuiFormControlLabel-label': { fontSize: '0.9rem' },
              }}
            />
            <Link
              component="button"
              type="button"
      onClick={() => navigate('/forgot-password')}
      underline="always"
      sx={{
        color: '#1976d2',
        fontSize: '0.9rem',
        p: 0,
        lineHeight: 'inherit',
        verticalAlign: 'baseline',
      }}
    >
      Забыли пароль?
            </Link>
          </Box>
          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
          {/* ⭐ №419: возврат от Яндекса с ошибкой (?oauth=error) */}
          {!error &&
            new URLSearchParams(location.search).get('oauth') === 'error' && (
              <Alert severity="error" sx={{ mt: 2 }}>
                Не удалось войти через Яндекс. Попробуйте ещё раз или войдите по паролю.
              </Alert>
            )}
          {/* ⭐ №217: капча появляется, когда сервер её требует (после 3 неудач) */}
          {captchaRequired && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Подтвердите, что вы не робот:
              </Typography>
              <SmartCaptcha key={captchaKey} onTokenChange={setCaptchaToken} />
            </Box>
          )}
          <Button
            type="button"
            onClick={doLogin}
            disabled={loading || (captchaRequired && !captchaToken)}
            fullWidth
            variant="contained"
            sx={{
              mt: 2,
              py: 1.5,
              borderRadius: 2,
              bgcolor: '#1976d2',
              '&:hover': {
                bgcolor: '#1565C0',
              },
              fontWeight: 'bold',
              fontSize: '1rem',
            }}
          >
            {loading ? 'Входим...' : 'Войти'}
          </Button>
        </Box>
      </Paper>
    </Box>
  );
};

export default Login;