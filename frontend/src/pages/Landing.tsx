import React, { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  Container,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import FactCheckRoundedIcon from '@mui/icons-material/FactCheckRounded';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import Inventory2RoundedIcon from '@mui/icons-material/Inventory2Rounded';
import QueryStatsRoundedIcon from '@mui/icons-material/QueryStatsRounded';
import { CONTACT_LINKS } from '../utils/contacts'; // ⭐ №423: MAX / Telegram / почта

const colors = {
  ink: '#152b45',
  muted: '#607086',
  blue: '#1d5fd0',
  paleBlue: '#eaf2ff',
  green: '#17866b',
  border: '#e4eaf2',
  canvas: '#f5f8fc',
};

const features = [
  {
    icon: <FactCheckRoundedIcon />,
    title: 'Смета и факт рядом',
    description:
      'Плановые объёмы и выполненные работы собраны в одном месте. Видно, что уже сделано и что ещё предстоит.',
  },
  {
    icon: <PhotoCameraRoundedIcon />,
    title: 'Фото привязаны к работе',
    description:
      'Добавляйте фотографии к позициям сметы, чтобы история объекта не терялась в переписках.',
  },
  {
    icon: <GroupsRoundedIcon />,
    title: 'Доступ для команды',
    description:
      'Приглашайте участников на объект и настраивайте доступ. Цены можно скрыть от выбранных ролей.',
  },
  {
    icon: <UploadFileRoundedIcon />,
    title: 'Импорт сметы из Excel',
    description:
      // ⭐ №425: убрано обещание «выгружайте в удобном формате» — экспорт из меню
      // скрыт (App.tsx: отчёты закомментированы), обещать его на лендинге нельзя.
      'Смету можно загрузить из таблицы: строки заводятся списком, без перебивания вручную.',
  },
  {
    icon: <Inventory2RoundedIcon />,
    title: 'Склад, бригады и аренда',
    description:
      'Приход и списание материалов, выходы смен, аренда оборудования — рядом с данными проекта.',
  },
  {
    icon: <QueryStatsRoundedIcon />,
    title: 'Видно, где факт обгоняет план',
    description:
      'Проценты и суммы план/факт по строкам собираются в аналитике — без ручных сводных таблиц.',
  },
];

const faq = [
  {
    question: 'Можно загрузить существующую смету?',
    answer:
      'Да. Смету можно импортировать из Excel, а затем редактировать и фиксировать прогресс в FRAME.',
  },
  {
    question: 'Кто увидит цены и данные объекта?',
    // ⭐ №425: раньше это были два разных вопроса с почти одинаковым ответом
    answer:
      'Доступ настраивается по ролям: заказчик, прораб, наблюдатель. Цены можно скрыть от выбранных ролей, а приглашённые видят только свой объект.',
  },
  {
    question: 'Что будет сразу после регистрации?',
    // ⭐ №425: честный ответ вместо дубля про цены — демо-объект создаётся автоматически
    answer:
      'В аккаунте уже есть демо-объект со сметой, фиксациями и фото: можно посмотреть, как всё устроено, ничего не заполняя.',
  },
];

// ⭐ №423: слот под РЕАЛЬНЫЕ скриншоты приложения. Файла ещё нет — показываем прежнюю
// иллюстрацию (fallback), чтобы деплой не ломал первый экран. Достаточно положить
// frontend/public/images/app-estimate.png и app-progress.png — подхватится само.
const Shot: React.FC<{ src: string; fallback: string; alt: string }> = ({ src, fallback, alt }) => {
  const [current, setCurrent] = useState(src);
  return (
    <Box
      component="img"
      src={current}
      alt={alt}
      loading="lazy"
      onError={() => {
        if (current !== fallback) setCurrent(fallback);
      }}
      sx={{
        display: 'block',
        width: '100%',
        aspectRatio: { xs: '16 / 11', md: '1.28' },
        objectFit: 'cover',
      }}
    />
  );
};

const ProductPreview: React.FC = () => (
  <Box
    aria-label="Скриншоты интерфейса FRAME"
    sx={{
      position: 'relative',
      // ⭐ №423: на телефоне вторая карточка не наезжает — резерв под неё не нужен
      pb: { xs: 0, sm: 9 },
    }}
  >
    <Paper
      elevation={0}
      sx={{
        overflow: 'hidden',
        borderRadius: { xs: 4, sm: 5 },
        boxShadow: '0 30px 80px rgba(27, 54, 91, .18)',
      }}
    >
      <Shot
        src="/images/app-estimate.png"
        fallback="/images/landing-construction.svg"
        alt="Смета FRAME: план и факт по работам"
      />
    </Paper>
    <Paper
      elevation={0}
      sx={{
        position: 'absolute',
        right: { xs: 0, sm: -12 },
        bottom: 0,
        width: { xs: '58%', sm: '54%' },
        overflow: 'hidden',
        border: '5px solid #fff',
        borderRadius: { xs: 3, sm: 4 },
        boxShadow: '0 18px 42px rgba(24, 48, 78, .2)',
      }}
    >
      <Shot
        src="/images/app-progress.png"
        fallback="/images/landing-work-plan.svg"
        alt="Фиксации объёмов и фото работ в FRAME"
      />
    </Paper>
  </Box>
);

const SectionHeading: React.FC<{
  eyebrow: string;
  title: string;
  description?: string;
  align?: 'left' | 'center';
}> = ({ eyebrow, title, description, align = 'center' }) => (
  <Box sx={{ maxWidth: 680, mx: align === 'center' ? 'auto' : 0, textAlign: align }}>
    <Typography
      sx={{
        color: colors.blue,
        fontSize: 12,
        fontWeight: 800,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
      }}
    >
      {eyebrow}
    </Typography>
    <Typography
      component="h2"
      sx={{
        mt: 1,
        color: colors.ink,
        fontSize: { xs: 29, sm: 36, md: 42 },
        fontWeight: 800,
        lineHeight: 1.12,
        letterSpacing: '-1.1px',
      }}
    >
      {title}
    </Typography>
    {description && (
      <Typography sx={{ mt: 1.5, color: colors.muted, fontSize: 16, lineHeight: { xs: 1.55, md: 1.7 } }}>
        {description}
      </Typography>
    )}
  </Box>
);

const Landing: React.FC = () => {
  const navigate = useNavigate();

  const startRegistration = () => navigate('/register');

  return (
    <Box sx={{ overflow: 'hidden', bgcolor: '#fff', color: colors.ink }}>
      <Box
        component="header"
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 1100,
          bgcolor: 'rgba(255,255,255,.92)',
          backdropFilter: 'blur(14px)',
          borderBottom: `1px solid ${colors.border}`,
        }}
      >
        <Container maxWidth="xl">
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ minHeight: { xs: 60, md: 76 } }}>
            <Box
              component={RouterLink}
              to="/"
              aria-label="FRAME — главная"
              sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'inherit', textDecoration: 'none' }}
            >
              <Box component="img" src="/images/frame-logo2.svg" alt="" sx={{ width: 38, height: 38 }} />
              <Typography sx={{ fontSize: 21, fontWeight: 900, letterSpacing: 1.2 }}>FRAME</Typography>
            </Box>

            <Stack
              direction="row"
              spacing={{ md: 3, lg: 4 }}
              alignItems="center"
              sx={{ display: { xs: 'none', md: 'flex' } }}
            >
              {[
                ['Возможности', '#features'],
                ['Как это работает', '#how-it-works'],
                ['Вопросы', '#faq'],
              ].map(([label, href]) => (
                <Box
                  key={href}
                  component="a"
                  href={href}
                  sx={{
                    color: colors.muted,
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                    '&:hover': { color: colors.blue },
                  }}
                >
                  {label}
                </Box>
              ))}
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center">
              <Button
                onClick={() => navigate('/login')}
                sx={{ display: { xs: 'none', sm: 'inline-flex' }, color: colors.ink, fontWeight: 700 }}
              >
                Войти
              </Button>
              <Button
                variant="contained"
                disableElevation
                onClick={startRegistration}
                endIcon={<ArrowForwardRoundedIcon />}
                sx={{
                  px: { xs: 1.75, sm: 2.25 },
                  minHeight: 44,
                  borderRadius: 2.5,
                  bgcolor: colors.blue,
                  fontWeight: 700,
                  '&:hover': { bgcolor: '#174eae' },
                }}
              >
                Начать
              </Button>
            </Stack>
          </Stack>
        </Container>
      </Box>

      <Box
        component="main"
        sx={{
          background:
            'radial-gradient(ellipse at 82% 10%, rgba(198, 219, 251, .52), transparent 35%), linear-gradient(180deg, #f7faff 0%, #fff 86%)',
        }}
      >
        <Container maxWidth="xl" sx={{ pt: { xs: 3, md: 11 }, pb: { xs: 5, md: 12 } }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              alignItems: 'center',
              gap: { xs: 3.5, md: 8 },
            }}
          >
            <Box>
              <Chip
                icon={<CheckCircleRoundedIcon />}
                label="Для прорабов и подрядчиков"
                sx={{
                  bgcolor: '#eaf2ff',
                  color: colors.blue,
                  fontWeight: 700,
                  '& .MuiChip-icon': { color: colors.blue, fontSize: 18 },
                }}
              />
              <Typography
                component="h1"
                sx={{
                  mt: { xs: 1.5, md: 2.5 },
                  maxWidth: 620,
                  color: colors.ink,
                  fontSize: { xs: 34, sm: 48, md: 56, lg: 66 },
                  fontWeight: 850,
                  lineHeight: { xs: 1.1, md: 1.04 },
                  letterSpacing: { xs: '-0.8px', md: '-2.4px' },
                }}
              >
                {/* ⭐ №425: H1 про человека и результат, а не про «место» */}
                Что сделано на объекте
                <Box component="span" sx={{ display: 'block', color: colors.blue }}>
                  — видно сразу
                </Box>
              </Typography>
              <Typography
                sx={{
                  mt: { xs: 2, md: 2.5 },
                  maxWidth: 550,
                  color: colors.muted,
                  fontSize: { xs: 17, md: 19 },
                  lineHeight: { xs: 1.55, md: 1.7 },
                }}
              >
                Смета, фиксации объёмов и фото работ по каждому объекту. План и факт считаются сами.
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: { xs: 2.5, md: 3.5 } }}>
                <Button
                  variant="contained"
                  disableElevation
                  onClick={startRegistration}
                  endIcon={<ArrowForwardRoundedIcon />}
                  sx={{
                    minHeight: 54,
                    px: 3,
                    borderRadius: 2.5,
                    bgcolor: colors.blue,
                    fontSize: 15,
                    fontWeight: 800,
                    '&:hover': { bgcolor: '#174eae', boxShadow: '0 10px 24px rgba(29,95,208,.2)' },
                  }}
                >
                  Попробовать бесплатно
                </Button>
                <Button
                  href="#features"
                  variant="outlined"
                  sx={{
                    // ⭐ №423: на телефоне вторая кнопка съедала треть первого экрана
                    display: { xs: 'none', sm: 'inline-flex' },
                    minHeight: 54,
                    px: 3,
                    borderRadius: 2.5,
                    borderColor: '#cbd7e7',
                    color: colors.ink,
                    fontSize: 15,
                    fontWeight: 700,
                    '&:hover': { borderColor: colors.blue, bgcolor: '#fff' },
                  }}
                >
                  Посмотреть возможности
                </Button>
              </Stack>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: { xs: 2, md: 3 } }}>
                <CheckCircleRoundedIcon sx={{ color: colors.green, fontSize: 17 }} />
                <Typography sx={{ color: colors.muted, fontSize: 13, fontWeight: 600 }}>
                  {/* ⭐ №425: вместо «без оплаты» (намёк на будущий платный тариф) — факт о входе */}
                  Без установки: почта и код или Яндекс ID
                </Typography>
              </Stack>
            </Box>
            <ProductPreview />
          </Box>
        </Container>
      </Box>

      {/* ⭐ №425: главный сниматель страха — «а что внутри после регистрации?» */}
      <Box
        sx={{
          bgcolor: colors.paleBlue,
          borderTop: `1px solid ${colors.border}`,
          borderBottom: `1px solid ${colors.border}`,
        }}
      >
        <Container maxWidth="xl">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={{ xs: 0.5, sm: 1.25 }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            sx={{ py: { xs: 1.5, md: 2 } }}
          >
            <CheckCircleRoundedIcon sx={{ color: colors.green, fontSize: 18 }} />
            <Typography
              sx={{ fontSize: { xs: 13.5, md: 15 }, color: colors.muted, lineHeight: 1.5 }}
            >
              После регистрации в аккаунте уже есть{' '}
              <Box component="span" sx={{ color: colors.ink, fontWeight: 700 }}>
                демо-объект со сметой, фиксациями и фото
              </Box>{' '}
              — можно посмотреть, ничего не заполняя.
            </Typography>
          </Stack>
        </Container>
      </Box>

      <Box id="features" sx={{ py: { xs: 5, md: 12 }, scrollMarginTop: 96 }}>
        <Container maxWidth="xl">
          <SectionHeading
            eyebrow="Рабочие инструменты прораба"
            title="От сметы до факта — без разрозненных таблиц"
            description="FRAME помогает держать основные данные по объекту рядом: плановые работы, фактический прогресс, фото и доступ команды."
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
              gap: 2,
              mt: { xs: 3, md: 5 },
            }}
          >
            {features.map((feature) => (
              <Paper
                key={feature.title}
                elevation={0}
                sx={{
                  p: { xs: 2.5, md: 3 },
                  // ⭐ №423: на телефоне карточка не тянется до 205px — половина была пустой
                  minHeight: { xs: 'auto', md: 205 },
                  border: `1px solid ${colors.border}`,
                  borderRadius: 3.5,
                  transition: 'transform .2s ease, box-shadow .2s ease, border-color .2s ease',
                  '&:hover': {
                    transform: 'translateY(-3px)',
                    borderColor: '#c8d8ef',
                    boxShadow: '0 16px 36px rgba(25, 50, 82, .08)',
                  },
                }}
              >
                <Box
                  sx={{
                    width: 46,
                    height: 46,
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: 2.5,
                    bgcolor: colors.paleBlue,
                    color: colors.blue,
                    '& svg': { fontSize: 24 },
                  }}
                >
                  {feature.icon}
                </Box>
                <Typography sx={{ mt: 2.25, color: colors.ink, fontSize: 17, fontWeight: 800 }}>
                  {feature.title}
                </Typography>
                <Typography sx={{ mt: 0.75, color: colors.muted, fontSize: 14, lineHeight: 1.7 }}>
                  {feature.description}
                </Typography>
              </Paper>
            ))}
          </Box>
        </Container>
      </Box>

      <Box id="how-it-works" sx={{ py: { xs: 5, md: 11 }, bgcolor: colors.canvas, scrollMarginTop: 96 }}>
        <Container maxWidth="xl">
          <SectionHeading
            eyebrow="Простой рабочий процесс"
            title="Начните с одного объекта"
            description="Без долгого внедрения: перенесите смету и отмечайте выполненное по мере работы."
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
              gap: 2,
              mt: { xs: 3, md: 5 },
            }}
          >
            {[
              {
                number: '01',
                title: 'Создайте объект',
                description: 'Добавьте объект и проект, чтобы собрать рабочую информацию в одном пространстве.',
              },
              {
                number: '02',
                title: 'Добавьте смету',
                description: 'Загрузите Excel или внесите позиции из справочника и задайте плановые объёмы.',
              },
              {
                number: '03',
                title: 'Фиксируйте прогресс',
                description: 'Записывайте выполненные объёмы и прикладывайте фото к соответствующим работам.',
              },
            ].map((step) => (
              <Paper
                key={step.number}
                elevation={0}
                sx={{
                  display: 'flex',
                  gap: 2,
                  p: { xs: 2.5, md: 3 },
                  border: `1px solid ${colors.border}`,
                  borderRadius: 3.5,
                  bgcolor: '#fff',
                }}
              >
                <Typography
                  sx={{
                    flexShrink: 0,
                    color: '#b7c8df',
                    fontSize: 30,
                    lineHeight: 1,
                    fontWeight: 900,
                    letterSpacing: -1,
                  }}
                >
                  {step.number}
                </Typography>
                <Box>
                  <Typography sx={{ color: colors.ink, fontSize: 17, fontWeight: 800 }}>
                    {step.title}
                  </Typography>
                  <Typography sx={{ mt: 0.75, color: colors.muted, fontSize: 14, lineHeight: 1.7 }}>
                    {step.description}
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Box>
        </Container>
      </Box>

      <Box id="start" sx={{ py: { xs: 5, md: 12 }, scrollMarginTop: 96 }}>
        <Container maxWidth="lg">
          <Paper
            elevation={0}
            sx={{
              position: 'relative',
              overflow: 'hidden',
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1.2fr .8fr' },
              gap: { xs: 2.5, md: 4 },
              p: { xs: 3, sm: 5, md: 7 },
              borderRadius: { xs: 4, md: 6 },
              bgcolor: '#142f50',
              color: '#fff',
              '&:after': {
                content: '""',
                position: 'absolute',
                width: { xs: 220, md: 360 },
                height: { xs: 220, md: 360 },
                right: -120,
                top: -190,
                borderRadius: '50%',
                background: 'rgba(82, 145, 232, .24)',
              },
            }}
          >
            <Box sx={{ position: 'relative', zIndex: 1 }}>
              <Typography sx={{ color: '#a9c8f5', fontSize: 12, fontWeight: 800, letterSpacing: 1.5 }}>
                ОТ ПЛАНА К РЕЗУЛЬТАТУ
              </Typography>
              <Typography
                component="h2"
                sx={{
                  mt: 1.25,
                  maxWidth: 540,
                  fontSize: { xs: 30, md: 40 },
                  lineHeight: 1.12,
                  fontWeight: 800,
                  letterSpacing: '-1px',
                }}
              >
                Проверьте FRAME на своём объекте
              </Typography>
              <Typography sx={{ mt: 1.5, maxWidth: 540, color: 'rgba(255,255,255,.76)', fontSize: 16, lineHeight: 1.7 }}>
                Соберите смету, фиксируйте выполненные объёмы и держите фото работ рядом с данными объекта.
              </Typography>
              <Button
                variant="contained"
                disableElevation
                onClick={startRegistration}
                endIcon={<ArrowForwardRoundedIcon />}
                sx={{
                  mt: 3,
                  minHeight: 52,
                  px: 2.5,
                  borderRadius: 2.5,
                  bgcolor: '#fff',
                  color: colors.ink,
                  fontWeight: 800,
                  '&:hover': { bgcolor: '#edf4ff' },
                }}
              >
                Завести свой объект
              </Button>
            </Box>
            <Stack
              spacing={1.5}
              sx={{
                position: 'relative',
                zIndex: 1,
                alignSelf: 'center',
                // ⭐ №423: на телефоне чек-лист дублировал текст выше и добавлял ~140px пустоты
                display: { xs: 'none', md: 'flex' },
                p: { xs: 2.25, sm: 3 },
                border: '1px solid rgba(255,255,255,.16)',
                borderRadius: 3.5,
                bgcolor: 'rgba(255,255,255,.07)',
                backdropFilter: 'blur(8px)',
              }}
            >
              {[
                'Смета и фактический прогресс',
                'Фото к работам и материалам',
                'Приглашения и настройки доступа',
              ].map((item) => (
                <Stack key={item} direction="row" spacing={1.25} alignItems="center">
                  <CheckCircleRoundedIcon sx={{ color: '#80d4b8', fontSize: 20 }} />
                  <Typography sx={{ color: 'rgba(255,255,255,.9)', fontSize: 14, fontWeight: 600 }}>
                    {item}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Paper>
        </Container>
      </Box>

      <Box id="faq" sx={{ py: { xs: 4.5, md: 10 }, bgcolor: colors.canvas, scrollMarginTop: 96 }}>
        <Container maxWidth="md">
          <SectionHeading eyebrow="Вопросы и ответы" title="Перед началом работы" />
          <Box sx={{ mt: { xs: 2.5, md: 4 } }}>
            {faq.map((item) => (
              <Accordion
                key={item.question}
                elevation={0}
                // ⭐ №423: на телефоне первый открытый вопрос съедал ~90px и отодвигал контакты
                defaultExpanded={false}
                sx={{
                  mb: 1.25,
                  overflow: 'hidden',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '14px !important',
                  bgcolor: '#fff',
                  '&:before': { display: 'none' },
                  '&.Mui-expanded': { m: '0 0 10px' },
                }}
              >
                <AccordionSummary
                  expandIcon={<ExpandMoreRoundedIcon />}
                  sx={{ minHeight: 60, px: { xs: 2, sm: 2.5 } }}
                >
                  <Typography sx={{ color: colors.ink, fontSize: 15, fontWeight: 750 }}>
                    {item.question}
                  </Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ px: { xs: 2, sm: 2.5 }, pt: 0, pb: 2.5 }}>
                  <Typography sx={{ color: colors.muted, fontSize: 14, lineHeight: 1.75 }}>
                    {item.answer}
                  </Typography>
                </AccordionDetails>
              </Accordion>
            ))}
          </Box>
        </Container>
      </Box>

      <Box component="footer" sx={{ py: 3, bgcolor: '#fff', borderTop: `1px solid ${colors.border}` }}>
        <Container maxWidth="xl">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            alignItems="center"
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <Box component="img" src="/images/frame-logo2.svg" alt="" sx={{ width: 28, height: 28 }} />
              <Typography sx={{ color: colors.ink, fontSize: 14, fontWeight: 800 }}>
                FRAME © 2026
              </Typography>
            </Stack>
            <Stack direction="row" spacing={{ xs: 2, sm: 3 }} alignItems="center">
              <Box
                component={RouterLink}
                to="/terms"
                sx={{ color: colors.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: colors.blue } }}
              >
                Условия
              </Box>
              <Box
                component={RouterLink}
                to="/privacy"
                sx={{ color: colors.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: colors.blue } }}
              >
                Конфиденциальность
              </Box>
              {/* ⭐ №417: связаться — MAX, Telegram и почта (раньше только Telegram) */}
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Box sx={{ color: colors.muted, fontSize: 13 }}>Связаться:</Box>
                {CONTACT_LINKS.map((contact) => (
                  <Box
                    key={contact.label}
                    component="a"
                    href={contact.href}
                    title={contact.href.startsWith('mailto') ? `Написать на ${contact.href.replace('mailto:', '')}` : undefined}
                    onClick={() => {
                      // ⭐ №423: если на устройстве нет почтового клиента, mailto молча
                      // ничего не делает — кладём адрес в буфер, чтобы было что вставить.
                      if (contact.href.startsWith('mailto')) {
                        void navigator.clipboard?.writeText(contact.href.replace('mailto:', '')).catch(() => undefined);
                      }
                    }}
                    {...(contact.href.startsWith('mailto')
                      ? {}
                      : { target: '_blank', rel: 'noopener noreferrer' })}
                    sx={{ color: colors.muted, fontSize: 13, textDecoration: 'none', '&:hover': { color: colors.blue } }}
                  >
                    {contact.label}
                  </Box>
                ))}
              </Stack>
            </Stack>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
};

export default Landing;
