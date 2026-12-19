// frontend/src/components/TariffSettings.tsx
// ⭐ №462: блок «Тариф и оплата» в «Настройках» — текущий тариф, лимиты, карточки тарифов.
// Онлайн-оплата ещё не подключена (ЮKassa только на юрлицо): кнопки ведут в поддержку
// с готовым письмом, а тариф включает администратор вручную.
import React, { useCallback, useEffect, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import WorkspacePremiumIcon from '@mui/icons-material/WorkspacePremium';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import TelegramIcon from '@mui/icons-material/Telegram';
import { useAuth } from '../contexts/AuthContext';
import { getApiErrorMessage } from '../utils/errors';
import { SUPPORT_EMAIL, TELEGRAM_URL } from '../utils/contacts';
import { useRefreshOnFocus } from '../hooks/useRefreshOnFocus';
import {
  confirmMockPayment,
  createPayment,
  fetchBillingMe,
  fetchBillingPlans,
  fetchMyPayments,
} from '../services/billingService';
import type {
  BillingPlanLimits,
  BillingSnapshot,
  PayablePlanCode,
  PaymentView,
} from '../services/billingService';

const SOURCE_LABELS: Record<string, string> = {
  PAYMENT: 'оплата',
  PROMO: 'промо',
  GRANDFATHER: 'grandfather',
  MANUAL: 'выдан вручную',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'ожидает оплаты',
  SUCCEEDED: 'оплачен',
  CANCELED: 'отменён',
};

const newPaymentKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const fmtPlanDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'Europe/Moscow',
      });
};

const fmtNumber = (value: number) => value.toLocaleString('ru-RU');

const LimitRow: React.FC<{
  label: string;
  used: number;
  max: number | null;
  unit?: string;
}> = ({ label, used, max, unit }) => {
  const hasMax = max != null;
  const over = hasMax && used > (max as number);
  const near = hasMax && (max as number) > 0 && !over && used / (max as number) >= 0.8;
  const pct = hasMax
    ? Math.min(
        100,
        (max as number) > 0 ? Math.round((used / (max as number)) * 100) : used > 0 ? 100 : 0,
      )
    : 0;
  const valueText = hasMax
    ? `${fmtNumber(used)} / ${fmtNumber(max as number)}${unit ? ` ${unit}` : ''}`
    : `${fmtNumber(used)}${unit ? ` ${unit}` : ''}`;
  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
        <Typography variant="body2">{label}</Typography>
        <Typography
          variant="caption"
          fontWeight={600}
          color={over ? 'error.main' : near ? 'warning.main' : 'text.secondary'}
        >
          {valueText}
        </Typography>
      </Box>
      {hasMax && (
        <LinearProgress
          variant="determinate"
          value={pct}
          color={over ? 'error' : near ? 'warning' : 'primary'}
          sx={{ height: 6, borderRadius: 3 }}
        />
      )}
    </Box>
  );
};

const TariffSettings: React.FC = () => {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const [plans, setPlans] = useState<BillingPlanLimits[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [months, setMonths] = useState('1');
  const [request, setRequest] = useState<{ plan: BillingPlanLimits; action: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  // ⭐ №464: онлайн-оплата (когда paymentsEnabled=true; иначе — заявка в поддержку)
  const [payFlow, setPayFlow] = useState<{
    plan: BillingPlanLimits;
    months: number;
    key: string;
  } | null>(null);
  const [payment, setPayment] = useState<PaymentView | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState('');
  const [payments, setPayments] = useState<PaymentView[]>([]);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const [snap, list] = await Promise.all([fetchBillingMe(), fetchBillingPlans()]);
      setSnapshot(snap);
      setPlans(list);
      if (snap.paymentsEnabled) {
        try {
          setPayments(await fetchMyPayments());
        } catch {
          // список платежей не критичен для блока тарифа
        }
      }
    } catch (err: unknown) {
      if (!silent) setLoadError(getApiErrorMessage(err, 'Не удалось загрузить тариф'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRefreshOnFocus(() => {
    void load(true);
  }, { minIntervalMs: 60_000 });

  const requestText = (plan: BillingPlanLimits, action: string) =>
    [
      'Здравствуйте!',
      '',
      `Прошу ${action.toLowerCase()} тариф «${plan.name}» на ${months} мес.`,
      `Стоимость по прайсу: ${fmtNumber(plan.priceMonthly * Number(months))} ₽.`,
      `Аккаунт: ${user?.email ?? user?.phone ?? ''}`,
      '',
      'Спасибо!',
    ].join('\n');

  const requestHref = (plan: BillingPlanLimits, action: string) => {
    const subject = `${action} тариф FRAME: ${plan.name}`;
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      requestText(plan, action),
    )}`;
  };

  const openRequest = (plan: BillingPlanLimits, action: string) => {
    setCopied(false);
    setCopyError('');
    setRequest({ plan, action });
  };

  // ⭐ №464: онлайн-оплата — создаём платёж (идемпотентный ключ на диалог), затем
  // для ЮKassa ведём на confirmationUrl, для mock — подтверждаем тестовой оплатой.
  const startPayment = (plan: BillingPlanLimits) => {
    setPayment(null);
    setPayError('');
    setPayFlow({ plan, months: Number(months), key: newPaymentKey() });
  };

  const payNow = async () => {
    if (!payFlow) return;
    setPayBusy(true);
    setPayError('');
    try {
      const created = await createPayment({
        planCode: payFlow.plan.code as PayablePlanCode,
        months: payFlow.months,
        idempotencyKey: payFlow.key,
      });
      setPayment(created);
    } catch (err: unknown) {
      setPayError(getApiErrorMessage(err, 'Не удалось создать платёж'));
    } finally {
      setPayBusy(false);
    }
  };

  const confirmMock = async () => {
    if (!payment) return;
    setPayBusy(true);
    setPayError('');
    try {
      const done = await confirmMockPayment(payment.id);
      setPayment(done);
      await load(true);
    } catch (err: unknown) {
      setPayError(getApiErrorMessage(err, 'Не удалось подтвердить оплату'));
    } finally {
      setPayBusy(false);
    }
  };

  const planNameOf = (code: string) =>
    plans.find((plan) => plan.code === code)?.name ?? code;

  const copyRequest = async () => {
    if (!request) return;
    const text = requestText(request.plan, request.action);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopied(true);
      setCopyError('');
    } catch {
      setCopyError('Не удалось скопировать — выделите текст письма и скопируйте вручную.');
    }
  };

  const currentCode = snapshot?.plan.code;

  return (
    <Accordion
      disableGutters
      elevation={0}
      sx={{ mt: 1, border: '1px solid', borderColor: 'divider', borderRadius: 2, '&:before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <WorkspacePremiumIcon sx={{ color: '#1976d2' }} />
          <Typography variant="subtitle2" fontWeight={700}>
            Тариф и оплата
          </Typography>
          {snapshot && (
            <Chip
              size="small"
              label={snapshot.plan.name}
              color={snapshot.plan.code === 'TEAM' ? 'secondary' : snapshot.plan.code === 'FOREMAN' ? 'primary' : 'default'}
              variant={snapshot.plan.code === 'FREE' ? 'outlined' : 'filled'}
            />
          )}
        </Box>
      </AccordionSummary>
      <AccordionDetails>
        {loading && !snapshot ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
            <CircularProgress />
          </Box>
        ) : loadError && !snapshot ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void load()}>
                Повторить
              </Button>
            }
          >
            {loadError}
          </Alert>
        ) : snapshot ? (
          <Stack spacing={1.5}>
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                <Typography variant="subtitle1" fontWeight={700}>
                  {snapshot.plan.name}
                </Typography>
                {snapshot.grandfather && <Chip size="small" label="бессрочно" />}
                {!snapshot.grandfather && snapshot.periodEnd && (
                  <Chip size="small" label={`до ${fmtPlanDate(snapshot.periodEnd)}`} />
                )}
                {currentCode !== 'FREE' && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={SOURCE_LABELS[snapshot.source] ?? snapshot.source}
                  />
                )}
              </Box>
              {currentCode === 'FREE' && (
                <Typography variant="body2" color="text.secondary">
                  Бесплатный тариф «Старт»: базовые лимиты для одного объекта.
                </Typography>
              )}
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                gap: 1.5,
              }}
            >
              <LimitRow label="Объекты" used={snapshot.usage.objects} max={snapshot.plan.maxObjects} />
              <LimitRow label="Строки смет" used={snapshot.usage.rows} max={snapshot.plan.maxRows} />
              {snapshot.plan.maxPhotos != null ? (
                <LimitRow
                  label="Фото (активных)"
                  used={snapshot.usage.photos}
                  max={snapshot.plan.maxPhotos}
                />
              ) : (
                <LimitRow
                  label="Объём фото"
                  used={snapshot.usage.storageMb}
                  max={snapshot.plan.maxStorageMb}
                  unit="МБ"
                />
              )}
              <LimitRow
                label="PDF-экспорты за месяц"
                used={snapshot.usage.pdfUsed}
                max={snapshot.plan.maxPdfPerMonth}
              />
              <LimitRow
                label="Участники с правом записи"
                used={snapshot.usage.writers}
                max={snapshot.plan.maxWriters}
              />
              <LimitRow label="Наблюдатели" used={snapshot.usage.viewers} max={snapshot.plan.maxViewers} />
            </Box>

            <Divider sx={{ my: 0.5 }} />

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="subtitle2" fontWeight={700} sx={{ flexGrow: 1 }}>
                Тарифы
              </Typography>
              <TextField
                select
                size="small"
                label="Срок"
                value={months}
                onChange={(event) => setMonths(event.target.value)}
                sx={{ width: 130 }}
              >
                {['1', '3', '6', '12'].map((value) => (
                  <MenuItem key={value} value={value}>
                    {value} мес.
                  </MenuItem>
                ))}
              </TextField>
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
                gap: 1.5,
              }}
            >
              {plans.map((plan) => {
                const current = plan.code === snapshot.plan.code;
                const paid = plan.priceMonthly > 0;
                const total = plan.priceMonthly * Number(months);
                return (
                  <Paper
                    key={plan.code}
                    variant="outlined"
                    sx={{
                      p: 1.5,
                      borderRadius: 2,
                      borderColor: current ? 'primary.main' : 'divider',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.75,
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="subtitle2" fontWeight={700} sx={{ flexGrow: 1 }}>
                        {plan.name}
                      </Typography>
                      {current && <Chip size="small" color="primary" label="текущий" />}
                    </Box>
                    <Typography variant="h6" fontWeight={700}>
                      {paid ? `${fmtNumber(plan.priceMonthly)} ₽/мес` : 'Бесплатно'}
                    </Typography>
                    {paid && (
                      <Typography variant="caption" color="text.secondary">
                        за {months} мес: {fmtNumber(total)} ₽
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary" display="block">
                      Объектов: {plan.maxObjects}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Строк смет: {fmtNumber(plan.maxRows)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {plan.maxPhotos != null
                        ? `Фото: ${plan.maxPhotos} активных`
                        : `Фото: ${Math.round((plan.maxStorageMb ?? 0) / 1024)} ГБ`}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      PDF/мес: {plan.maxPdfPerMonth}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mb: 0.5 }}
                    >
                      Участники: {plan.maxWriters} пис. / {plan.maxViewers} набл.
                    </Typography>
                    {paid ? (
                      <Button
                        size="small"
                        variant={current ? 'contained' : 'outlined'}
                        startIcon={
                          snapshot.paymentsEnabled ? <CreditCardIcon /> : <MailOutlineIcon />
                        }
                        onClick={() =>
                          snapshot.paymentsEnabled
                            ? startPayment(plan)
                            : openRequest(plan, current ? 'Продлить' : 'Подключить')
                        }
                        sx={{ mt: 'auto' }}
                      >
                        {snapshot.paymentsEnabled
                          ? current
                            ? 'Продлить'
                            : 'Подключить'
                          : current
                            ? 'Продлить'
                            : 'Запросить переход'}
                      </Button>
                    ) : current ? null : (
                      <Typography variant="caption" color="text.secondary">
                        Переход на «Старт» — через поддержку
                      </Typography>
                    )}
                  </Paper>
                );
              })}
            </Box>

            <Typography variant="caption" color="text.secondary">
              {snapshot.paymentsEnabled
                ? 'Оплата откроется на странице платёжного провайдера; тариф включится автоматически после оплаты.'
                : 'Онлайн-оплата подключается. Пока тариф включает администратор: нажмите на тариф — покажем готовый текст заявки, его можно скопировать или отправить в поддержку.'}
            </Typography>

            {snapshot.paymentsEnabled && payments.length > 0 && (
              <>
                <Divider sx={{ my: 0.5 }} />
                <Typography variant="subtitle2" fontWeight={700}>
                  Мои платежи
                </Typography>
                <Stack spacing={0.5}>
                  {payments.slice(0, 5).map((item) => (
                    <Box
                      key={item.id}
                      sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <Typography variant="caption" color="text.secondary">
                        {fmtPlanDate(item.createdAt)} · {planNameOf(item.planCode)} на {item.months}{' '}
                        мес. · {fmtNumber(item.amount)} ₽
                      </Typography>
                      <Chip
                        size="small"
                        variant="outlined"
                        color={item.status === 'SUCCEEDED' ? 'success' : item.status === 'CANCELED' ? 'default' : 'warning'}
                        label={PAYMENT_STATUS_LABELS[item.status] ?? item.status}
                      />
                    </Box>
                  ))}
                </Stack>
              </>
            )}
          </Stack>
        ) : null}
      </AccordionDetails>

      <Dialog
        open={!!request}
        onClose={() => setRequest(null)}
        fullWidth
        maxWidth="sm"
        PaperProps={{ sx: { borderRadius: 2, mx: { xs: 1.5, sm: 'auto' } } }}
      >
        <DialogTitle sx={{ fontWeight: 700, pb: 1 }}>
          {request ? `${request.action} тариф «${request.plan.name}»` : 'Заявка на тариф'}
        </DialogTitle>
        <DialogContent>
          {request && (
            <Stack spacing={1.5}>
              <Typography variant="body2">
                Срок: <b>{months} мес.</b>
                {request.plan.priceMonthly > 0 && (
                  <>
                    {' '}
                    · к оплате <b>{fmtNumber(request.plan.priceMonthly * Number(months))} ₽</b>
                  </>
                )}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Отправьте заявку в поддержку — администратор включит тариф после оплаты. Ниже
                готовый текст письма:
              </Typography>
              <Paper
                variant="outlined"
                sx={{ p: 1.5, borderRadius: 2, bgcolor: 'grey.50', whiteSpace: 'pre-line' }}
              >
                <Typography variant="body2">{requestText(request.plan, request.action)}</Typography>
              </Paper>
              {copyError && (
                <Typography variant="caption" color="error.main">
                  {copyError}
                </Typography>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
          <Button
            startIcon={<ContentCopyIcon />}
            onClick={() => void copyRequest()}
            disabled={!request}
          >
            {copied ? 'Скопировано' : 'Скопировать текст'}
          </Button>
          {request && (
            <>
              <Button
                component="a"
                href={requestHref(request.plan, request.action)}
                startIcon={<MailOutlineIcon />}
              >
                Открыть письмо
              </Button>
              <Button
                component="a"
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                startIcon={<TelegramIcon />}
              >
                Telegram
              </Button>
            </>
          )}
          <Button onClick={() => setRequest(null)} sx={{ ml: { sm: 'auto' } }}>
            Закрыть
          </Button>
        </DialogActions>
      </Dialog>

      {/* ⭐ №464: онлайн-оплата тарифа */}
      <Dialog
        open={!!payFlow}
        onClose={() => {
          if (!payBusy) {
            setPayFlow(null);
            setPayment(null);
          }
        }}
        fullWidth
        maxWidth="sm"
        PaperProps={{ sx: { borderRadius: 2, mx: { xs: 1.5, sm: 'auto' } } }}
      >
        <DialogTitle sx={{ fontWeight: 700, pb: 1 }}>
          {payFlow ? `Оплата тарифа «${payFlow.plan.name}»` : 'Оплата тарифа'}
        </DialogTitle>
        <DialogContent>
          {payFlow && (
            <Stack spacing={1.5}>
              <Typography variant="body2">
                Срок: <b>{payFlow.months} мес.</b> · к оплате{' '}
                <b>{fmtNumber(payFlow.plan.priceMonthly * payFlow.months)} ₽</b>
              </Typography>
              {!payment && (
                <Typography variant="body2" color="text.secondary">
                  {snapshot?.paymentProvider === 'mock'
                    ? 'Включён тестовый режим оплаты: деньги не списываются, подтверждение — кнопкой ниже.'
                    : 'После нажатия откроется защищённая страница оплаты. Тариф включится автоматически после успешной оплаты.'}
                </Typography>
              )}
              {payment && payment.status === 'SUCCEEDED' && (
                <Alert severity="success">
                  Оплата получена. Тариф подключён — обновите страницу или подождите пару секунд,
                  чтобы увидеть новый срок.
                </Alert>
              )}
              {payment && payment.status === 'CANCELED' && (
                <Alert severity="warning">
                  Платёж отменён. Создайте новый, если хотите оплатить.
                </Alert>
              )}
              {payment && payment.status === 'PENDING' && payment.provider === 'YOOKASSA' && (
                <Alert severity="info">
                  Платёж создан. Перейдите на страницу оплаты — после оплаты тариф включится сам.
                </Alert>
              )}
              {payment && payment.status === 'PENDING' && payment.provider === 'MOCK' && (
                <Alert severity="info">
                  Платёж №{payment.id} создан (тестовый режим). Нажмите «Я оплатил (тест)», чтобы
                  подтвердить оплату.
                </Alert>
              )}
              {payError && <Alert severity="error">{payError}</Alert>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
          {!payment && (
            <Button
              variant="contained"
              startIcon={<CreditCardIcon />}
              disabled={payBusy}
              onClick={() => void payNow()}
            >
              {payBusy
                ? 'Создаём платёж…'
                : `Оплатить ${
                    payFlow ? fmtNumber(payFlow.plan.priceMonthly * payFlow.months) : ''
                  } ₽`}
            </Button>
          )}
          {payment &&
            payment.status === 'PENDING' &&
            payment.provider === 'YOOKASSA' &&
            payment.confirmationUrl && (
              <Button
                variant="contained"
                component="a"
                href={payment.confirmationUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Перейти к оплате
              </Button>
            )}
          {payment && payment.status === 'PENDING' && payment.provider === 'MOCK' && (
            <Button variant="contained" disabled={payBusy} onClick={() => void confirmMock()}>
              {payBusy ? 'Подтверждаем…' : 'Я оплатил (тест)'}
            </Button>
          )}
          <Button
            onClick={() => {
              setPayFlow(null);
              setPayment(null);
            }}
            sx={{ ml: { sm: 'auto' } }}
          >
            Закрыть
          </Button>
        </DialogActions>
      </Dialog>
    </Accordion>
  );
};

export default TariffSettings;
