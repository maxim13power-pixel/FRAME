import React, { useEffect, useState } from 'react';
import {
  TextField,
  Button,
  Box,
  Typography,
  Paper,
  Link,
  InputAdornment,
  IconButton,
  Alert,
  Checkbox,
  FormControlLabel,
  Stack,
  Divider,
} from '@mui/material';
import api, { API_URL } from '../services/api';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { useAuth } from '../contexts/AuthContext';
import SmartCaptcha from '../components/SmartCaptcha';
// ⭐ №441: документы открываются внутри приложения (в PWA новая вкладка уводила в браузер)
import LegalDialog from '../components/LegalDialog';
import type { LegalDoc } from '../components/LegalDialog';
import { getApiErrorMessage } from '../utils/errors';
import { PASSWORD_RULE_TEXT, passwordIssue } from '../utils/password';
// ⭐ Шаг 63: регистрация ТОЛЬКО по email (переключатель убран по продуктовому решению).
// Стиль полей — ТОЧНО как на странице логина (outlined, белый фон, синяя рамка при фокусе).
const fieldSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 2,
    backgroundColor: 'white',
    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#1976d2' },
    '&.Mui-focused': {
      backgroundColor: '#e3f2fd',
      '& .MuiOutlinedInput-notchedOutline': { borderColor: '#1976d2', borderWidth: 2 },
    },
  },
};

// ⭐ №439: черновик регистрации. Раньше клик по «условиям/политике» уводил на другую
// страницу SPA и возвращался с пустой формой — человек вводил всё заново. Теперь
// документы открываются в новой вкладке, а введённое имя/e-mail/согласие ещё и
// сохраняются в sessionStorage (пароль намеренно НЕ сохраняем).
const REGISTER_DRAFT_KEY = 'frame:register:draft';

interface RegisterDraft {
  fullName: string;
  email: string;
  consent: boolean;
}

const readRegisterDraft = (): RegisterDraft | null => {
  try {
    const raw = sessionStorage.getItem(REGISTER_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RegisterDraft>;
    return {
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      consent: Boolean(parsed.consent),
    };
  } catch {
    return null;
  }
};

const clearRegisterDraft = () => {
  try {
    sessionStorage.removeItem(REGISTER_DRAFT_KEY);
  } catch {
    // приватный режим — не критично
  }
};

const Register: React.FC = () => {
  const draft = readRegisterDraft();
  const [fullName, setFullName] = useState(draft?.fullName ?? '');
  const [email, setEmail] = useState(draft?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [consent, setConsent] = useState(draft?.consent ?? false); // ⭐ 152-ФЗ: согласие обязательно
  // ⭐ №441: какой документ открыт в модалке (ничего не навигируем — форма не сбрасывается)
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // ⭐ №206: в dev без SMTP бэкенд отдаёт код в ответе — показываем его на экране
  const [devCode, setDevCode] = useState('');

  // ⭐ №122b: верификация email — 2 шага
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [expireMinutes, setExpireMinutes] = useState(15);

  const navigate = useNavigate();
  const { login } = useAuth();

  // ⭐ №439: сохраняем черновик при вводе (пароль намеренно не сохраняем)
  useEffect(() => {
    try {
      sessionStorage.setItem(
        REGISTER_DRAFT_KEY,
        JSON.stringify({ fullName, email, consent }),
      );
    } catch {
      // приватный режим — не критично
    }
  }, [fullName, email, consent]);

  // ⭐ Таймер «Отправить код повторно» (60 секунд)
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // ⭐ Таймер действия кода (15 минут)
  useEffect(() => {
    if (step !== 'code') return;
    const t = setInterval(() => setExpireMinutes((m) => (m > 0 ? m - 1 : 0)), 60000);
    return () => clearInterval(t);
  }, [step]);

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) {
      setError('Укажите ваше имя');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Укажите корректный E-mail');
      return;
    }
    const passwordProblem = passwordIssue(password);
    if (passwordProblem) {
      setError(passwordProblem);
      return;
    }
    if (!consent) {
      setError('Для продолжения необходимо согласие с условиями');
      return;
    }
    // ⭐ №420: без галочки капчи бэкенд ответит 400 — лучше сказать сразу и без запроса
    if (!captchaToken) {
      setError('Поставьте галочку «Я не робот»');
      return;
    }
    setLoading(true);
    try {
      // ⭐ №122b: пользователь НЕ создаётся — бэкенд отправляет код на email
      const response = await api.post('/auth/register', {
        fullName: fullName.trim(),
        password,
        email: email.trim(),
        captchaToken: captchaToken ?? undefined,
      });
      // ⭐ №206: dev-режим без SMTP — код пришёл в ответе
      const dev = (response.data?.devCode as string | undefined) ?? '';
      setDevCode(dev);
      if (dev) setCode(dev);
      setStep('code');
      setExpireMinutes(15);
      setResendCooldown(60);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Ошибка отправки кода'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setError('');
    setLoading(true);
    try {
      const response = await api.post('/auth/request-code', { email: email.trim() });
      const dev = (response.data?.devCode as string | undefined) ?? '';
      setDevCode(dev);
      if (dev) setCode(dev);
      setExpireMinutes(15);
      setResendCooldown(60);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Не удалось отправить код повторно'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError('');
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Введите 6 цифр из письма');
      return;
    }
    setVerifying(true);
    try {
      const response = await api.post('/auth/verify', {
        email: email.trim(),
        code,
        fullName: fullName.trim(),
        password,
      });
      // ⭐ Успех → авторизация (редирект делает App.tsx через защиту маршрута)
      login(response.data.user, response.data.sessionExpiresAt);
      // ⭐ №439: аккаунт создан — черновик больше не нужен
      clearRegisterDraft();
      // ⭐ №210: уводим со страницы регистрации явно, как в Login.tsx.
      // Иначе при неудачном ре-рендере человек остаётся на форме, жмёт
      // «Подтвердить» ещё раз — и получает 400 «код уже использован»,
      // хотя аккаунт уже создан.
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setCodeError(getApiErrorMessage(err, 'Неверный код'));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        backgroundColor: 'background.default',
        p: 0,
      }}
    >
      <Paper
        elevation={0}
        sx={{
          p: 4,
          borderRadius: 4,
          width: '100%',
          maxWidth: 400,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* ⭐ №416: возврат на лендинг приложения (единообразно с Login) */}
        <Link
          component={RouterLink}
          to="/"
          underline="hover"
          sx={{ alignSelf: 'flex-start', mb: 1, color: '#1565c0', fontSize: '0.9rem' }}
        >
          ← Вернуться на сайт
        </Link>

        {/* ⭐ Логотип: обычный img без круглой маски Avatar — иначе срезаются нижние «кирпичи» */}
        <Box
          component="img"
          src="/images/frame-logo2.svg?v=2"
          alt="FRAME"
          sx={{ width: 90, height: 90, display: 'block', mb: 1 }}
        />

        {/* ⭐ Заголовок по центру, шрифт меньше (h5), отступ 16px */}
        <Typography variant="h5" sx={{ fontWeight: 700, color: '#04164b', mb: 2, textAlign: 'center' }}>
          Регистрация
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, textAlign: 'left' }}>
          Если вы уже зарегистрированы, пожалуйста перейдите на страницу{' '}
          <Link
            component="button"
            type="button"
            onClick={() => navigate('/login')}
            underline="always"
            sx={{
              color: '#1976d2',
              fontSize: '0.9rem', // ⭐ как в Login (единообразие)
              p: 0,
              lineHeight: 'inherit',
              verticalAlign: 'baseline',
            }}
          >
            входа в систему
          </Link>
        </Typography>

        {step === 'email' ? (
          <Box component="form" noValidate width="100%" onSubmit={handleRequestCode}>
            {/* ⭐ №440: Яндекс — сверху (кнопка видна без скролла), текст без склонения */}
            <Button
              type="button"
              fullWidth
              variant="outlined"
              sx={{
                py: 1.2,
                borderRadius: 2,
                textTransform: 'none',
                fontWeight: 'bold',
                borderColor: '#fc3f1d',
                color: '#fc3f1d',
                '&:hover': { borderColor: '#e0350f', bgcolor: 'rgba(252,63,29,0.06)' },
              }}
              onClick={() => {
                window.location.href = `${API_URL}/auth/oauth/yandex/start`;
              }}
            >
              Продолжить с Яндекс
            </Button>
            <Divider sx={{ my: 2 }}>или</Divider>
            <Stack spacing={2}>
              <TextField
                fullWidth
                required
                margin="none"
                label="Ваше имя"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                sx={fieldSx}
              />
              <TextField
                fullWidth
                required
                margin="none"
                label="E-mail"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                sx={fieldSx}
              />
              <TextField
                fullWidth
                required
                margin="none"
                label="Придумайте пароль"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                helperText={PASSWORD_RULE_TEXT}
                sx={fieldSx}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton onClick={() => setShowPassword(!showPassword)} edge="end">
                          {showPassword ? <VisibilityOff /> : <Visibility />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Stack>
            {/* ⭐ Шаг 76: капча Yandex SmartCaptcha (защита от ботов) */}
            <Box sx={{ mt: 2 }}>
              <SmartCaptcha onTokenChange={(t) => setCaptchaToken(t)} />
            </Box>
            {/* ⭐ 152-ФЗ: согласие обязательно, ссылки ведут на реальные страницы */}
            <FormControlLabel
              control={<Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)} color="primary" />}
              label={
                <Typography variant="body2" sx={{ fontSize: '0.88rem' }}>
                  Я согласен с{' '}
                  <Link
                    component="button"
                    type="button"
                    onClick={() => setLegalDoc('terms')}
                    sx={{ color: '#1976d2', fontSize: '0.88rem' }}
                  >
                    условиями обслуживания
                  </Link>{' '}
                  и{' '}
                  <Link
                    component="button"
                    type="button"
                    onClick={() => setLegalDoc('privacy')}
                    sx={{ color: '#1976d2', fontSize: '0.88rem' }}
                  >
                    политикой конфиденциальности
                  </Link>
                </Typography>
              }
              sx={{ mt: 2, alignItems: 'flex-start' }}
            />

            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}

            <Button
              type="submit"
              fullWidth
              variant="contained"
              disabled={loading}
              sx={{
                mt: 2,
                py: 1.5,
                borderRadius: 2,
                bgcolor: '#1976d2',
                '&:hover': { bgcolor: '#1565c0' },
                fontWeight: 'bold',
                fontSize: '1rem',
              }}
            >
              {loading ? 'Отправляем код...' : 'Отправить код'}
            </Button>
          </Box>
        ) : (
          <Box component="form" noValidate width="100%" onSubmit={handleVerify}>
            <Alert severity="info" sx={{ mb: 2, width: '100%' }}>
              Код отправлен на <b>{email.trim()}</b>
              {!devCode && (
                <Typography variant="caption" component="span" sx={{ display: 'block', mt: 0.5 }}>
                  Письмо не пришло? Проверьте папку «Спам» и при необходимости запросите код повторно.
                </Typography>
              )}
            </Alert>
            {devCode && (
              <Alert severity="warning" sx={{ mb: 2, width: '100%' }}>
                Демо-режим без почты: код уже подставлен — <b>{devCode}</b>. Нажмите «Подтвердить».
              </Alert>
            )}
            <Stack spacing={2}>
              <TextField
                fullWidth
                autoFocus
                margin="none"
                label="6-значный код"
                type="tel"
                inputMode="numeric"
                autoComplete="one-time-code"
                inputProps={{ maxLength: 6 }}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                error={!!codeError}
                helperText={codeError || `Код действителен ${expireMinutes} мин`}
                sx={fieldSx}
              />
              {error && <Alert severity="error">{error}</Alert>}
              <Button
                type="submit"
                fullWidth
                variant="contained"
                disabled={verifying}
                sx={{
                  py: 1.5,
                  borderRadius: 2,
                  bgcolor: '#1976d2',
                  '&:hover': { bgcolor: '#1565c0' },
                  fontWeight: 'bold',
                  fontSize: '1rem',
                }}
              >
                {verifying ? 'Проверяем...' : 'Подтвердить'}
              </Button>
              <Button
                type="button"
                fullWidth
                variant="text"
                onClick={handleResend}
                disabled={resendCooldown > 0 || loading}
                sx={{ textTransform: 'none', fontSize: '0.9rem' }}
              >
                {resendCooldown > 0 ? `Отправить код повторно (${resendCooldown} с)` : 'Отправить код повторно'}
              </Button>
              <Link
                component="button"
                type="button"
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setCodeError('');
                }}
                sx={{ fontSize: '0.9rem', color: '#1976d2', textAlign: 'center' }}
              >
                Изменить email
              </Link>
            </Stack>
          </Box>
        )}
      </Paper>

      {/* ⭐ №441: документ открывается поверх формы — возврат не теряет введённое */}
      <LegalDialog doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </Box>
  );
};

export default Register;