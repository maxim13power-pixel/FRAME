// frontend/src/pages/Landing.tsx
// ⭐ №426: лендинг переписан с нуля. Прошлая версия читалась как «шаблонный SaaS»:
// одинаковые карточки, абстрактные иллюстрации, H1 не про человека.
// Здесь: тёмный «инженерный» первый экран с живым мокапом приложения (те же цифры,
// что в демо-объекте), лента фактов, блок «план → факт», роли, честные тексты и
// липкая кнопка на телефоне. Контакты — из utils/contacts.ts.
import React from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Container,
  Stack,
  Typography,
} from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import FactCheckRoundedIcon from '@mui/icons-material/FactCheckRounded';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import Inventory2RoundedIcon from '@mui/icons-material/Inventory2Rounded';
import QueryStatsRoundedIcon from '@mui/icons-material/QueryStatsRounded';
import { CONTACT_LINKS } from '../utils/contacts';

const C = {
  ink: '#0a1a30',
  blue: '#1976d2',
  blueLight: '#4d9bf0',
  pale: '#e9f2fe',
  orange: '#f0823a',
  green: '#1f8a6d',
  muted: '#5a6b82',
  border: '#e2e9f3',
  canvas: '#f4f7fb',
};

const features = [
  {
    icon: <FactCheckRoundedIcon />,
    title: 'Смета: план и факт',
    text: 'Работы и материалы, объём, процент выполнения и сумма — в одной строке.',
  },
  {
    icon: <PhotoCameraRoundedIcon />,
    title: 'Фото к строке сметы',
    text: 'Снимок привязан к конкретной работе, а не теряется в переписках.',
  },
  {
    icon: <UploadFileRoundedIcon />,
    title: 'Импорт сметы из Excel',
    text: 'Строки заводятся списком, без перебивания вручную.',
  },
  {
    icon: <GroupsRoundedIcon />,
    title: 'Доступ по ролям',
    text: 'Прораб, заказчик, наблюдатель. Цены можно скрыть от выбранных ролей.',
  },
  {
    icon: <Inventory2RoundedIcon />,
    title: 'Склад, бригады, аренда',
    text: 'Приход и списание материалов, выходы смен, техника — рядом с проектом.',
  },
  {
    icon: <QueryStatsRoundedIcon />,
    title: 'Где факт обгоняет план',
    text: 'Проценты и суммы по строкам собираются в аналитике — без сводных таблиц.',
  },
];

const steps = [
  { n: '01', title: 'Заведите объект', text: 'Название, адрес, сроки. Занимает меньше минуты.' },
  { n: '02', title: 'Перенесите смету', text: 'Импортом из Excel или из своего справочника цен.' },
  { n: '03', title: 'Отмечайте сделанное', text: 'Фиксации объёмов и фото прямо с телефона на объекте.' },
];

const roles = [
  { title: 'Прораб', text: 'Ведёт смету, фиксирует объёмы и фото, видит прогресс по участкам.' },
  { title: 'Заказчик', text: 'Смотрит план и факт, не заходя в чужие объекты, цены — по настройке.' },
  { title: 'Наблюдатель', text: 'Только чтение: видит ход работ, но ничего не меняет.' },
];

const faq = [
  {
    q: 'Можно загрузить существующую смету?',
    a: 'Да. Смета импортируется из Excel, после чего её можно править и фиксировать прогресс в FRAME.',
  },
  {
    q: 'Кто увидит цены и данные объекта?',
    a: 'Доступ настраивается по ролям. Цены скрываются от выбранных ролей, приглашённые видят только свой объект.',
  },
  {
    q: 'Что будет сразу после регистрации?',
    a: 'В аккаунте уже есть демо-объект со сметой, фиксациями и фото: можно посмотреть, ничего не заполняя.',
  },
  {
    q: 'Нужно ли что-то устанавливать?',
    a: 'Нет. FRAME работает в браузере на телефоне и компьютере, вход — по почте с кодом или через Яндекс ID.',
  },
];

const SectionTitle: React.FC<{
  eyebrow: string;
  title: string;
  sub?: string;
  light?: boolean;
}> = ({ eyebrow, title, sub, light }) => (
  <Box sx={{ maxWidth: 720, mb: { xs: 3, md: 5 } }}>
    <Typography
      sx={{
        fontSize: 12,
        fontWeight: 800,
        letterSpacing: 1.6,
        textTransform: 'uppercase',
        color: light ? C.blueLight : C.blue,
      }}
    >
      {eyebrow}
    </Typography>
    <Typography
      component="h2"
      sx={{
        mt: 1,
        fontSize: { xs: 26, sm: 34, md: 42 },
        fontWeight: 850,
        lineHeight: 1.12,
        letterSpacing: { xs: '-0.6px', md: '-1.4px' },
        color: light ? '#fff' : C.ink,
      }}
    >
      {title}
    </Typography>
    {sub && (
      <Typography
        sx={{
          mt: 1.25,
          fontSize: { xs: 15, md: 17 },
          lineHeight: { xs: 1.55, md: 1.65 },
          color: light ? 'rgba(255,255,255,.72)' : C.muted,
        }}
      >
        {sub}
      </Typography>
    )}
  </Box>
);

// ⭐ №426: «скриншот» приложения прямо в вёрстке — без картинок и без ожидания загрузки.
// Цифры те же, что в демо-объекте, который создаётся новому аккаунту.
const AppMock: React.FC = () => (
  <Box sx={{ position: 'relative', width: '100%', maxWidth: 400, mx: 'auto' }}>
    <Box
      sx={{
        position: 'absolute',
        inset: '-16% -10%',
        background: 'radial-gradient(closest-side, rgba(77,155,240,.38), transparent 72%)',
        filter: 'blur(10px)',
        zIndex: 0,
      }}
    />
    <Box
      sx={{
        position: 'relative',
        zIndex: 1,
        borderRadius: 5,
        bgcolor: '#fff',
        color: C.ink,
        p: { xs: 2, sm: 2.5 },
        border: '1px solid rgba(255,255,255,.6)',
        boxShadow: '0 28px 70px rgba(3,14,35,.55)',
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center">
        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: C.blue }} />
        <Typography sx={{ fontSize: 14, fontWeight: 800 }}>Расчёт по всем объектам</Typography>
      </Stack>
      <Typography sx={{ mt: 0.5, fontSize: 12, color: C.muted }}>
        Объекты 1 · Проекты 3 · Позиций 11
      </Typography>

      <Stack direction="row" sx={{ mt: 1.75 }} justifyContent="space-between">
        <Box>
          <Typography sx={{ fontSize: 11, color: C.muted, letterSpacing: 0.4 }}>Смета</Typography>
          <Typography sx={{ fontSize: { xs: 21, sm: 24 }, fontWeight: 850 }}>405 732 ₽</Typography>
        </Box>
        <Box sx={{ textAlign: 'right' }}>
          <Typography sx={{ fontSize: 11, color: C.muted, letterSpacing: 0.4 }}>Факт</Typography>
          <Typography sx={{ fontSize: { xs: 21, sm: 24 }, fontWeight: 850, color: C.blue }}>
            280 190 ₽
          </Typography>
        </Box>
      </Stack>

      <Stack direction="row" justifyContent="space-between" sx={{ mt: 1.75 }}>
        <Typography sx={{ fontSize: 12, color: C.muted }}>Объём работ</Typography>
        <Typography sx={{ fontSize: 12, fontWeight: 800 }}>82 %</Typography>
      </Stack>
      <Box sx={{ mt: 0.75, height: 8, borderRadius: 99, bgcolor: '#e6eef8', overflow: 'hidden' }}>
        <Box sx={{ width: '82%', height: '100%', borderRadius: 99, bgcolor: C.blue }} />
      </Box>

      <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
        {['Стяжка', 'Штукатурка', 'Электрика'].map((name, i) => (
          <Box key={name} sx={{ flex: 1, minWidth: 0 }}>
            <Box
              sx={{
                height: 56,
                borderRadius: 2,
                background:
                  i === 0
                    ? 'linear-gradient(140deg,#c9b6a4,#8d7a69)'
                    : i === 1
                      ? 'linear-gradient(140deg,#b8c2cc,#7d8894)'
                      : 'linear-gradient(140deg,#a9b6c8,#6c7a90)',
              }}
            />
            <Typography sx={{ mt: 0.5, fontSize: 10, color: C.muted }}>17 дек.</Typography>
            <Typography sx={{ fontSize: 10.5, fontWeight: 700, lineHeight: 1.2 }}>{name}</Typography>
          </Box>
        ))}
      </Stack>

      <Stack direction="row" spacing={1} alignItems="flex-end" sx={{ mt: 2, height: 46 }}>
        {[3, 3, 2, 5, 0, 0, 0].map((v, i) => (
          <Box key={i} sx={{ flex: 1, textAlign: 'center' }}>
            <Box
              sx={{
                height: v ? Math.max(v * 6, 12) : 4,
                borderRadius: 1.25,
                bgcolor: v === 5 ? C.orange : v ? '#9cc7f5' : '#e2e9f3',
              }}
            />
          </Box>
        ))}
      </Stack>
      <Stack direction="row" sx={{ mt: 0.5 }}>
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d, i) => (
          <Typography
            key={d}
            sx={{ flex: 1, textAlign: 'center', fontSize: 9.5, color: i === 3 ? C.orange : C.muted, fontWeight: i === 3 ? 800 : 500 }}
          >
            {d}
          </Typography>
        ))}
      </Stack>
    </Box>
  </Box>
);

// ⭐ №426: липкая кнопка на телефоне — главный CTA всегда в зоне большого пальца.
const StickyCta: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <Box
    sx={{
      position: 'fixed',
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 1090,
      display: { xs: 'block', md: 'none' },
      px: 2,
      pt: 1.25,
      pb: 'calc(12px + env(safe-area-inset-bottom))',
      bgcolor: 'rgba(10,26,48,.92)',
      backdropFilter: 'blur(10px)',
      borderTop: '1px solid rgba(255,255,255,.12)',
    }}
  >
    <Button
      fullWidth
      onClick={onClick}
      endIcon={<ArrowForwardRoundedIcon />}
      sx={{
        minHeight: 50,
        borderRadius: 2.5,
        bgcolor: C.orange,
        color: '#fff',
        fontWeight: 800,
        fontSize: 15,
        '&:hover': { bgcolor: '#dc6f28' },
      }}
    >
      Завести свой объект
    </Button>
  </Box>
);


const Landing: React.FC = () => {
  const navigate = useNavigate();
  const start = () => navigate('/register');

  return (
    <Box sx={{ bgcolor: '#fff', color: C.ink, overflowX: 'hidden', pb: { xs: '72px', md: 0 } }}>
      {/* ═══ Шапка ═══ */}
      <Box
        component="header"
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 1100,
          bgcolor: 'rgba(10,26,48,.88)',
          backdropFilter: 'blur(14px)',
          borderBottom: '1px solid rgba(255,255,255,.08)',
        }}
      >
        <Container maxWidth="xl">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ minHeight: { xs: 60, md: 74 } }}
          >
            <Box
              component={RouterLink}
              to="/"
              aria-label="FRAME — главная"
              sx={{ display: 'flex', alignItems: 'center', gap: 1, color: '#fff', textDecoration: 'none' }}
            >
              <Box component="img" src="/images/frame-logo2.svg" alt="" sx={{ width: 34, height: 34 }} />
              <Typography sx={{ fontSize: 20, fontWeight: 900, letterSpacing: 1.4 }}>FRAME</Typography>
            </Box>

            <Stack direction="row" spacing={{ md: 3, lg: 4 }} sx={{ display: { xs: 'none', md: 'flex' } }}>
              {[
                ['Возможности', '#features'],
                ['Как начать', '#how'],
                ['Вопросы', '#faq'],
              ].map(([label, href]) => (
                <Box
                  key={href}
                  component="a"
                  href={href}
                  sx={{
                    color: 'rgba(255,255,255,.72)',
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                    '&:hover': { color: '#fff' },
                  }}
                >
                  {label}
                </Box>
              ))}
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center">
              <Button
                onClick={() => navigate('/login')}
                sx={{
                  display: { xs: 'none', sm: 'inline-flex' },
                  color: '#fff',
                  fontWeight: 700,
                  '&:hover': { bgcolor: 'rgba(255,255,255,.08)' },
                }}
              >
                Войти
              </Button>
              <Button
                variant="contained"
                disableElevation
                onClick={start}
                endIcon={<ArrowForwardRoundedIcon />}
                sx={{
                  px: { xs: 1.75, sm: 2.25 },
                  minHeight: 42,
                  borderRadius: 2.5,
                  bgcolor: C.orange,
                  fontWeight: 800,
                  '&:hover': { bgcolor: '#dc6f28' },
                }}
              >
                Начать
              </Button>
            </Stack>
          </Stack>
        </Container>
      </Box>


      {/* ═══ Первый экран ═══ */}
      <Box
        sx={{
          position: 'relative',
          color: '#fff',
          background:
            'radial-gradient(1100px 480px at 78% -10%, rgba(56,132,255,.34), transparent 62%), linear-gradient(180deg, #0a1a30 0%, #0e2444 100%)',
          '&:before': {
            content: '""',
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'linear-gradient(180deg, rgba(0,0,0,.9), transparent 78%)',
            WebkitMaskImage: 'linear-gradient(180deg, rgba(0,0,0,.9), transparent 78%)',
            pointerEvents: 'none',
          },
        }}
      >
        <Container maxWidth="xl" sx={{ position: 'relative', zIndex: 1, pt: { xs: 4, md: 8 }, pb: { xs: 5, md: 9 } }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1.05fr .95fr' },
              gap: { xs: 4, md: 7 },
              alignItems: 'center',
            }}
          >
            <Box>
              <Typography
                component="span"
                sx={{
                  display: 'inline-block',
                  px: 1.5,
                  py: 0.6,
                  borderRadius: 99,
                  bgcolor: 'rgba(77,155,240,.14)',
                  border: '1px solid rgba(77,155,240,.35)',
                  color: '#9ecbff',
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: 0.6,
                }}
              >
                ДЛЯ ПРОРАБОВ И ПОДРЯДЧИКОВ
              </Typography>

              <Typography
                component="h1"
                sx={{
                  mt: 2,
                  fontSize: { xs: 34, sm: 46, md: 56 },
                  fontWeight: 900,
                  lineHeight: { xs: 1.08, md: 1.03 },
                  letterSpacing: { xs: '-0.8px', md: '-2px' },
                }}
              >
                Что сделано на объекте
                <Box component="span" sx={{ display: 'block', color: '#7fb8ff' }}>
                  — видно сразу
                </Box>
              </Typography>

              <Typography
                sx={{
                  mt: 2,
                  maxWidth: 540,
                  fontSize: { xs: 16.5, md: 18.5 },
                  lineHeight: { xs: 1.55, md: 1.62 },
                  color: 'rgba(255,255,255,.76)',
                }}
              >
                Смета, фиксации объёмов и фото работ по каждому объекту. План и факт считаются сами.
              </Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: { xs: 2.5, md: 3.5 } }}>
                <Button
                  variant="contained"
                  disableElevation
                  onClick={start}
                  endIcon={<ArrowForwardRoundedIcon />}
                  sx={{
                    minHeight: 54,
                    px: 3,
                    borderRadius: 2.5,
                    bgcolor: C.orange,
                    fontSize: 15.5,
                    fontWeight: 800,
                    '&:hover': { bgcolor: '#dc6f28', boxShadow: '0 12px 28px rgba(240,130,58,.35)' },
                  }}
                >
                  Завести свой объект
                </Button>
                <Button
                  href="#features"
                  sx={{
                    display: { xs: 'none', sm: 'inline-flex' },
                    minHeight: 54,
                    px: 3,
                    borderRadius: 2.5,
                    color: '#fff',
                    border: '1px solid rgba(255,255,255,.28)',
                    fontWeight: 700,
                    '&:hover': { bgcolor: 'rgba(255,255,255,.06)' },
                  }}
                >
                  Что внутри
                </Button>
              </Stack>

              <Stack direction="row" spacing={2.5} useFlexGap flexWrap="wrap" sx={{ mt: { xs: 2.25, md: 3 } }}>
                {['Демо-объект уже в аккаунте', 'Без установки: почта и код или Яндекс ID'].map((t) => (
                  <Stack key={t} direction="row" spacing={0.75} alignItems="center">
                    <CheckCircleRoundedIcon sx={{ color: '#6fd3b0', fontSize: 18 }} />
                    <Typography sx={{ fontSize: 13, color: 'rgba(255,255,255,.74)', fontWeight: 600 }}>
                      {t}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Box>

            <AppMock />
          </Box>
        </Container>
      </Box>


      {/* ═══ Лента фактов ═══ */}
      <Box sx={{ bgcolor: C.ink, color: '#fff', borderTop: '1px solid rgba(255,255,255,.08)' }}>
        <Container maxWidth="xl">
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
              gap: { xs: 2, md: 3 },
              py: { xs: 2.5, md: 3 },
            }}
          >
            {[
              ['72 часа', 'на исправление фиксации объёма'],
              ['Excel', 'импорт сметы списком, без перебивания'],
              ['Без установки', 'браузер на телефоне и компьютере'],
            ].map(([v, t]) => (
              <Stack key={v} direction="row" spacing={1.25} alignItems="baseline">
                <Typography sx={{ fontSize: { xs: 17, md: 19 }, fontWeight: 850, color: '#7fb8ff', whiteSpace: 'nowrap' }}>
                  {v}
                </Typography>
                <Typography sx={{ fontSize: 13.5, color: 'rgba(255,255,255,.62)', lineHeight: 1.35 }}>
                  {t}
                </Typography>
              </Stack>
            ))}
          </Box>
        </Container>
      </Box>

      {/* ═══ Что внутри ═══ */}
      <Box id="features" sx={{ py: { xs: 5, md: 10 }, scrollMarginTop: { xs: 68, md: 84 } }}>
        <Container maxWidth="xl">
          <SectionTitle
            eyebrow="Что внутри"
            title="Не «система», а рабочий инструмент прораба"
            sub="Шесть вещей, которые каждый день нужны на объекте: смета, фиксации, фото, импорт из Excel, доступ по ролям и склад с бригадами."
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
              gap: { xs: 1.5, md: 2.25 },
            }}
          >
            {features.map((f) => (
              <Box
                key={f.title}
                sx={{
                  p: { xs: 2.25, md: 2.75 },
                  borderRadius: 3,
                  border: `1px solid ${C.border}`,
                  bgcolor: '#fff',
                  transition: 'border-color .18s ease, box-shadow .18s ease, transform .18s ease',
                  '&:hover': {
                    transform: 'translateY(-2px)',
                    borderColor: '#c6d8ef',
                    boxShadow: '0 14px 34px rgba(17,42,79,.09)',
                  },
                }}
              >
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Box
                    sx={{
                      width: 42,
                      height: 42,
                      flexShrink: 0,
                      display: 'grid',
                      placeItems: 'center',
                      borderRadius: 2,
                      bgcolor: C.pale,
                      color: C.blue,
                      '& svg': { fontSize: 22 },
                    }}
                  >
                    {f.icon}
                  </Box>
                  <Typography sx={{ fontSize: 16.5, fontWeight: 800, lineHeight: 1.25 }}>{f.title}</Typography>
                </Stack>
                <Typography sx={{ mt: 1.25, fontSize: 14, lineHeight: 1.6, color: C.muted }}>{f.text}</Typography>
              </Box>
            ))}
          </Box>
        </Container>
      </Box>


      {/* ═══ Как начать ═══ */}
      <Box id="how" sx={{ py: { xs: 5, md: 10 }, bgcolor: C.canvas, scrollMarginTop: { xs: 68, md: 84 } }}>
        <Container maxWidth="xl">
          <SectionTitle
            eyebrow="Как начать"
            title="Один объект — и уже через десять минут видно прогресс"
            sub="Ничего не надо внедрять: заводите объект, переносите смету и отмечайте сделанное."
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
              gap: { xs: 1.5, md: 2.25 },
            }}
          >
            {steps.map((s) => (
              <Box
                key={s.n}
                sx={{
                  p: { xs: 2.25, md: 2.75 },
                  borderRadius: 3,
                  bgcolor: '#fff',
                  border: `1px solid ${C.border}`,
                }}
              >
                <Typography sx={{ fontSize: 13, fontWeight: 900, color: C.orange, letterSpacing: 1 }}>{s.n}</Typography>
                <Typography sx={{ mt: 0.75, fontSize: 17, fontWeight: 800 }}>{s.title}</Typography>
                <Typography sx={{ mt: 0.75, fontSize: 14, lineHeight: 1.6, color: C.muted }}>{s.text}</Typography>
              </Box>
            ))}
          </Box>

          {/* Демо-объект: снимает страх «а что там внутри?» */}
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={{ xs: 1, sm: 2 }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            sx={{
              mt: { xs: 2, md: 3 },
              p: { xs: 2, md: 2.25 },
              borderRadius: 3,
              bgcolor: C.pale,
              border: '1px solid #cfe0f8',
            }}
          >
            <CheckCircleRoundedIcon sx={{ color: C.green, fontSize: 22 }} />
            <Typography sx={{ fontSize: { xs: 14, md: 15 }, lineHeight: 1.5, color: C.ink }}>
              <b>Демо-объект уже в аккаунте.</b> После регистрации там смета, фиксации и фото — можно
              посмотреть, как всё устроено, ничего не заполняя.
            </Typography>
          </Stack>
        </Container>
      </Box>

      {/* ═══ Роли ═══ */}
      <Box sx={{ py: { xs: 5, md: 10 } }}>
        <Container maxWidth="xl">
          <SectionTitle
            eyebrow="Кто в системе"
            title="Каждый видит своё"
            sub="Доступ настраивается на объект: приглашённый не попадёт в чужие проекты, а цены можно скрыть."
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
              gap: { xs: 1.5, md: 2.25 },
            }}
          >
            {roles.map((r) => (
              <Box
                key={r.title}
                sx={{
                  p: { xs: 2.25, md: 2.75 },
                  borderRadius: 3,
                  border: `1px solid ${C.border}`,
                  borderTop: `3px solid ${C.blue}`,
                }}
              >
                <Typography sx={{ fontSize: 17, fontWeight: 800 }}>{r.title}</Typography>
                <Typography sx={{ mt: 0.75, fontSize: 14, lineHeight: 1.6, color: C.muted }}>{r.text}</Typography>
              </Box>
            ))}
          </Box>
        </Container>
      </Box>


      {/* ═══ Вопросы ═══ */}
      <Box id="faq" sx={{ py: { xs: 4.5, md: 9 }, bgcolor: C.canvas, scrollMarginTop: { xs: 68, md: 84 } }}>
        <Container maxWidth="md">
          <SectionTitle eyebrow="Вопросы и ответы" title="Перед началом работы" />
          <Box>
            {faq.map((item) => (
              <Accordion
                key={item.q}
                elevation={0}
                defaultExpanded={false}
                sx={{
                  mb: 1.25,
                  border: `1px solid ${C.border}`,
                  borderRadius: '12px !important',
                  bgcolor: '#fff',
                  '&:before': { display: 'none' },
                }}
              >
                <AccordionSummary
                  expandIcon={<ExpandMoreRoundedIcon />}
                  sx={{ minHeight: 58, px: { xs: 2, sm: 2.5 } }}
                >
                  <Typography sx={{ fontSize: 15, fontWeight: 750 }}>{item.q}</Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ px: { xs: 2, sm: 2.5 }, pt: 0, pb: 2.25 }}>
                  <Typography sx={{ fontSize: 14, lineHeight: 1.65, color: C.muted }}>{item.a}</Typography>
                </AccordionDetails>
              </Accordion>
            ))}
          </Box>
        </Container>
      </Box>

      {/* ═══ Финал ═══ */}
      <Box
        sx={{
          position: 'relative',
          color: '#fff',
          background:
            'radial-gradient(800px 360px at 20% 0%, rgba(56,132,255,.3), transparent 65%), linear-gradient(180deg,#0e2444 0%, #0a1a30 100%)',
        }}
      >
        <Container maxWidth="lg">
          <Box sx={{ py: { xs: 5, md: 8 }, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.6, color: '#9ecbff' }}>
              НАЧНИТЕ С ОДНОГО ОБЪЕКТА
            </Typography>
            <Typography
              component="h2"
              sx={{
                mt: 1.25,
                mx: 'auto',
                maxWidth: 720,
                fontSize: { xs: 27, md: 38 },
                fontWeight: 850,
                lineHeight: 1.15,
                letterSpacing: { xs: '-0.4px', md: '-1px' },
              }}
            >
              Заведите объект и посмотрите, как выглядит план и факт
            </Typography>
            <Typography
              sx={{
                mt: 1.5,
                mx: 'auto',
                maxWidth: 520,
                fontSize: { xs: 15, md: 16.5 },
                lineHeight: 1.6,
                color: 'rgba(255,255,255,.72)',
              }}
            >
              Регистрация за минуту: почта с кодом из письма или вход через Яндекс ID.
            </Typography>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              justifyContent="center"
              sx={{ mt: { xs: 2.5, md: 3.5 } }}
            >
              <Button
                variant="contained"
                disableElevation
                onClick={start}
                endIcon={<ArrowForwardRoundedIcon />}
                sx={{
                  minHeight: 52,
                  px: 3,
                  borderRadius: 2.5,
                  bgcolor: C.orange,
                  fontWeight: 800,
                  fontSize: 15,
                  '&:hover': { bgcolor: '#dc6f28' },
                }}
              >
                Завести свой объект
              </Button>
              <Button
                onClick={() => navigate('/login')}
                sx={{
                  minHeight: 52,
                  px: 3,
                  borderRadius: 2.5,
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,.3)',
                  fontWeight: 700,
                  '&:hover': { bgcolor: 'rgba(255,255,255,.06)' },
                }}
              >
                У меня уже есть аккаунт
              </Button>
            </Stack>
          </Box>
        </Container>
      </Box>


      {/* ═══ Подвал ═══ */}
      <Box component="footer" sx={{ py: { xs: 2.5, md: 3 }, bgcolor: '#fff', borderTop: `1px solid ${C.border}` }}>
        <Container maxWidth="xl">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={{ xs: 1.5, sm: 2 }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <Box component="img" src="/images/frame-logo2.svg" alt="" sx={{ width: 26, height: 26 }} />
              <Typography sx={{ fontSize: 14, fontWeight: 800, color: C.ink }}>FRAME © 2026</Typography>
            </Stack>

            <Stack direction="row" spacing={{ xs: 2, sm: 3 }} alignItems="center" useFlexGap flexWrap="wrap">
              <Box
                component={RouterLink}
                to="/terms"
                sx={{ color: C.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: C.blue } }}
              >
                Условия
              </Box>
              <Box
                component={RouterLink}
                to="/privacy"
                sx={{ color: C.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: C.blue } }}
              >
                Конфиденциальность
              </Box>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Box sx={{ color: C.muted, fontSize: 13 }}>Связаться:</Box>
                {CONTACT_LINKS.map((contact) => (
                  <Box
                    key={contact.label}
                    component="a"
                    href={contact.href}
                    title={
                      contact.href.startsWith('mailto')
                        ? `Написать на ${contact.href.replace('mailto:', '')}`
                        : undefined
                    }
                    onClick={() => {
                      // ⭐ №423: если почтового клиента нет, mailto молчит — кладём адрес в буфер
                      if (contact.href.startsWith('mailto')) {
                        void navigator.clipboard
                          ?.writeText(contact.href.replace('mailto:', ''))
                          .catch(() => undefined);
                      }
                    }}
                    {...(contact.href.startsWith('mailto')
                      ? {}
                      : { target: '_blank', rel: 'noopener noreferrer' })}
                    sx={{ color: C.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: C.blue } }}
                  >
                    {contact.label}
                  </Box>
                ))}
              </Stack>
            </Stack>
          </Stack>
        </Container>
      </Box>

      <StickyCta onClick={start} />
    </Box>
  );
};

export default Landing;

