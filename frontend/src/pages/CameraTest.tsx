// frontend/src/pages/CameraTest.tsx
// ⭐ №431: диагностика «какой способ открывает СИСТЕМНУЮ камеру на телефоне».
// Задача страницы — получить от владельца факты: какой вариант file-input открывает
// камеру, а какой галерею, в его браузере (по скриншотам похоже на Яндекс Браузер на Android).
// Ничего не загружается на сервер: файлы остаются в браузере, читаются только метаданные.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Divider, IconButton, Paper, Stack, ToggleButton, ToggleButtonGroup,
  Typography, useMediaQuery, useTheme,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CameraAltIcon from '@mui/icons-material/CameraAlt';
import { useBackNavigation } from '../hooks/useBackNavigation';
import { useMobileHeader } from '../contexts/MobileHeaderContext';
import { formatFileSize } from '../utils/photoCompress';

type VariantKey = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j';
type OpenKind = 'camera' | 'gallery' | 'fail';

interface VariantInfo {
  key: VariantKey;
  code: string;
  title: string;
  hint: string;
}

// Порядок и формулировки важны: владелец отвечает коротко «A — камера, B — галерея».
const VARIANTS: VariantInfo[] = [
  {
    key: 'a', code: 'A',
    title: 'accept="image/*" + capture="environment"',
    hint: 'Как в №427: инпут в потоке (не hidden), тап прямо по нативному контролу.',
  },
  {
    key: 'b', code: 'B',
    title: 'accept="image/*" + capture="camera"',
    hint: 'Старое значение capture (iOS 10, часть Android-оболочек понимает только его).',
  },
  {
    key: 'c', code: 'C',
    title: 'без accept, только capture="environment"',
    hint: 'Проверяем гипотезу «браузер смотрит на capture, только если нет accept».',
  },
  {
    key: 'd', code: 'D',
    title: 'без capture (эталон «галерея»)',
    hint: 'Эталон: должен открыть выбор файла/галерею. Если и тут камера — capture не при чём.',
  },
  {
    key: 'e', code: 'E',
    title: 'скрытый инпут внутри модалки',
    hint: 'Как сейчас в приложении: инпут лежит в MUI Dialog (портал), клик по кнопке внутри.',
  },
  {
    key: 'f', code: 'F',
    title: 'скрытый инпут вне модалки (кандидат)',
    hint: 'Будущий основной путь: инпут прямо на странице (не в портале), opacity/position, синхронный click().',
  },
  // ⭐ №433: раунд 2 — обход бага Chromium (Android 14+): при accept только из image/video
  // file-input уходит в системный Photo Picker, где нет пункта «Камера». Добавление
  // НЕ-картиночного MIME возвращает generic chooser (список приложений + «Камера»).
  // Источники: bug 40937303, Odoo PR #285643, addpipe 15.07.2025.
  {
    key: 'g', code: 'G',
    title: 'accept="image/*,dummy/allowAndroidCamera"',
    hint: 'Обход Photo Picker: ждём список приложений с пунктом «Камера» (и «Галерея»). Проверить, что откроется по «Камера».',
  },
  {
    key: 'h', code: 'H',
    title: 'то же + capture="environment"',
    hint: 'Тот же обход с подсказкой capture: смотрим, не открывает ли камеру сразу.',
  },
  {
    key: 'i', code: 'I',
    title: 'accept="image/jpeg,image/png"',
    hint: 'Второй способ выйти из Photo Picker: несколько конкретных типов → Chromium может отдать generic chooser.',
  },
  {
    key: 'j', code: 'J',
    title: 'accept="video/*" + capture="environment" (контроль)',
    hint: 'Контроль: для видео Chromium отключает Photo Picker отдельной фичей. Если тут камера, значит дело в типе файла.',
  },
];

interface ProbeFile {
  name: string;
  type: string;
  size: number;
  modified: string;
  age: string;
  verdict: 'камера' | 'галерея' | 'неясно';
  reasons: string;
}

// Имена снимков: Android — IMG_20261217_154033.jpg, Samsung — 20261217_154033.jpg,
// iPhone — IMG_1234.HEIC, «быстрый снимок» — image.jpg.
const CAMERA_NAME_RE = /^(img|dsc|dscn|pxl|mvimg|photo|image|снимок|фото|p)[-_ ]?\d*/i;

const humanAge = (ms: number): string => {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${Math.max(0, sec)} с назад`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} мин назад`;
  const hours = Math.round(min / 60);
  if (hours < 48) return `${hours} ч назад`;
  return `${Math.round(hours / 24)} дн назад`;
};

/**
 * Эвристика «снято камерой или выбрано из галереи». Точного признака в File нет,
 * поэтому смотрим на возраст файла (lastModified) и имя:
 *  - только что созданный файл + «камерное» имя → камера;
 *  - файл старше суток → почти наверняка из галереи.
 */
const describeFile = (file: File): ProbeFile => {
  const ageMs = Math.max(0, Date.now() - file.lastModified);
  const reasons: string[] = [];
  let score = 0;

  if (ageMs <= 2 * 60 * 1000) {
    score += 2;
    reasons.push('файл создан только что');
  } else if (ageMs <= 15 * 60 * 1000) {
    score += 1;
    reasons.push('файл моложе 15 минут');
  }
  if (CAMERA_NAME_RE.test(file.name)) {
    score += 1;
    reasons.push('имя похоже на снимок камеры');
  }
  if (ageMs >= 24 * 60 * 60 * 1000) {
    score -= 2;
    reasons.push('файл старше суток');
  }

  const verdict: ProbeFile['verdict'] = score >= 2 ? 'камера' : score <= -1 ? 'галерея' : 'неясно';
  return {
    name: file.name,
    type: file.type,
    size: file.size,
    modified: new Date(file.lastModified).toLocaleString('ru-RU'),
    age: humanAge(ageMs),
    verdict,
    reasons: reasons.length > 0 ? reasons.join(' • ') : 'признаков нет',
  };
};

const markText = (mark?: OpenKind): string => {
  if (mark === 'camera') return 'камера';
  if (mark === 'gallery') return 'галерея';
  if (mark === 'fail') return 'не открылось';
  return 'не проверял';
};

const variantInputStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  fontSize: 16,
  padding: '10px 8px',
  border: '1px dashed #90caf9',
  borderRadius: 8,
  background: '#f8fbff',
};

const hiddenInputStyle: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  opacity: 0,
  pointerEvents: 'none',
};

interface CardProps {
  info: VariantInfo;
  children: ReactNode;
  files?: ProbeFile[];
  mark?: OpenKind;
  onMark: (value: OpenKind | null) => void;
}

const VariantCard: React.FC<CardProps> = ({ info, children, files, mark, onMark }) => (
  <Paper elevation={0} sx={{ p: 2, border: '1px solid #e3edf8', borderRadius: 2, bgcolor: '#fff' }}>
    <Stack spacing={1}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Chip label={info.code} size="small" color="primary" />
        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#04164b' }}>{info.title}</Typography>
      </Box>
      <Typography variant="caption" color="text.secondary">{info.hint}</Typography>
      {children}
      <Divider />
      <Typography variant="caption" color="text.secondary">Что вернул браузер:</Typography>
      {files && files.length > 0 ? (
        <Stack spacing={1}>
          {files.map((f, index) => (
            <Box key={`${f.name}-${index}`}>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  label={f.verdict}
                  color={f.verdict === 'камера' ? 'success' : f.verdict === 'галерея' ? 'warning' : 'default'}
                />
                <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{f.name}</Typography>
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                {f.type || 'без типа'} • {formatFileSize(f.size)} • изменён {f.modified} ({f.age}) • {f.reasons}
              </Typography>
            </Box>
          ))}
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary">файлов ещё не было</Typography>
      )}
      <ToggleButtonGroup
        exclusive
        size="small"
        value={mark ?? null}
        onChange={(_event, value: OpenKind | null) => onMark(value)}
      >
        <ToggleButton value="camera">Открылась камера</ToggleButton>
        <ToggleButton value="gallery">Открылась галерея</ToggleButton>
        <ToggleButton value="fail">Не открылось</ToggleButton>
      </ToggleButtonGroup>
    </Stack>
  </Paper>
);

const CameraTest: React.FC = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const hasCoarsePointer = useMediaQuery('(pointer: coarse)');
  const goBack = useBackNavigation('/home');

  const [results, setResults] = useState<Partial<Record<VariantKey, ProbeFile[]>>>({});
  const [marks, setMarks] = useState<Partial<Record<VariantKey, OpenKind>>>({});
  const [dialogEOpen, setDialogEOpen] = useState(false);
  const [copied, setCopied] = useState('');

  const hiddenInsideDialogRef = useRef<HTMLInputElement>(null);
  const hiddenOutsideDialogRef = useRef<HTMLInputElement>(null);

  // getUserMedia проверяем отдельно: вдруг это единственный рабочий путь.
  const [gumState, setGumState] = useState<'idle' | 'pending' | 'ok' | 'error'>('idle');
  const [gumInfo, setGumInfo] = useState('');
  const [gumError, setGumError] = useState('');
  const gumVideoRef = useRef<HTMLVideoElement>(null);
  const gumStreamRef = useRef<MediaStream | null>(null);

  useMobileHeader({ title: 'Тест камеры', onBack: goBack });

  const stopGum = () => {
    gumStreamRef.current?.getTracks().forEach((track) => track.stop());
    gumStreamRef.current = null;
    if (gumVideoRef.current) gumVideoRef.current.srcObject = null;
  };

  useEffect(() => () => {
    gumStreamRef.current?.getTracks().forEach((track) => track.stop());
    gumStreamRef.current = null;
  }, []);

  const takeFiles = (key: VariantKey) => (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (list && list.length > 0) {
      const parsed = Array.from(list).map(describeFile);
      setResults((prev) => ({ ...prev, [key]: parsed }));
    }
    // Сбрасываем value: иначе повторный выбор того же файла не вызовет onChange.
    event.target.value = '';
  };

  const markVariant = (key: VariantKey) => (value: OpenKind | null) => {
    setMarks((prev) => ({ ...prev, [key]: value ?? undefined }));
  };

  const testGetUserMedia = async () => {
    setGumError('');
    setGumInfo('');
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setGumState('error');
      setGumError('navigator.mediaDevices.getUserMedia отсутствует — браузер не умеет съёмку с сайта.');
      return;
    }
    if (!window.isSecureContext) {
      setGumState('error');
      setGumError('Страница открыта не по https — браузер блокирует камеру.');
      return;
    }
    setGumState('pending');
    try {
      // Вызов идёт прямо из обработчика клика: жест пользователя не «сгорает».
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      gumStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();
      setGumInfo(
        `Поток открыт: ${track?.label || 'камера без имени'} • `
        + `${settings?.width ?? '?'}×${settings?.height ?? '?'} • facingMode: ${String(settings?.facingMode ?? '?')}`,
      );
      setGumState('ok');
    } catch (err) {
      const dome = err as DOMException;
      setGumState('error');
      setGumError(`${dome?.name || 'Ошибка'}: ${dome?.message || String(err)}`);
    }
  };

  const standalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  const envRows: Array<[string, string]> = [
    ['Браузер (User-Agent)', navigator.userAgent],
    ['https (secure context)', window.isSecureContext ? 'да' : 'НЕТ'],
    ['Тач-экран (pointer: coarse)', hasCoarsePointer ? 'да' : 'нет'],
    ['Точек касания', String(navigator.maxTouchPoints)],
    ['getUserMedia', typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'есть' : 'нет'],
    ['Открыто как приложение (standalone)', standalone ? 'да' : 'нет'],
  ];

  const summary = useMemo(() => {
    const lines = VARIANTS.map((v) => `${v.code} — ${markText(marks[v.key])}`);
    return [...lines, `Браузер: ${navigator.userAgent}`].join('\n');
  }, [marks]);

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied('Итог скопирован — можно вставить в чат');
    } catch {
      setCopied('Не удалось скопировать — сфотографируйте экран');
    }
  };

  const renderInput = (
    key: VariantKey,
    accept: string | undefined,
    capture: 'environment' | 'camera' | undefined,
    multiple = false,
  ) => {
    // capture="camera" — устаревшее, но валидное значение HTML (проверяем на телефоне).
    // В типах React его нет, поэтому приводим к типу атрибута.
    const captureAttr = capture
      ? { capture: capture as React.InputHTMLAttributes<HTMLInputElement>['capture'] }
      : {};
    return (
      <input
        type="file"
        accept={accept}
        {...captureAttr}
        multiple={multiple}
        onChange={takeFiles(key)}
        style={variantInputStyle}
      />
    );
  };

  return (
    <Box sx={{ mt: -1.5, maxWidth: 1000, mx: 'auto', width: '100%' }}>
      {!isMobile && (
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
          <IconButton
            onClick={goBack}
            aria-label="Назад"
            sx={{ mr: 1, bgcolor: 'rgba(0,0,0,0.06)', '&:hover': { bgcolor: 'rgba(0,0,0,0.10)' } }}
          >
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h4" sx={{ flexGrow: 1 }}>Тест камеры</Typography>
        </Box>
      )}

      <Alert severity="info" sx={{ mb: 2 }}>
        Проверка того, какой вариант «сделать фото» открывает системную камеру на телефоне.
        Ничего не загружается на сервер: приложение только показывает имя, тип, размер и время
        выбранного файла. По очереди нажмите A–J и отметьте, что открылось. Варианты G–J — попытка
        обойти баг Chromium на Android 14+: там выбор фото уходит в системный «Photo Picker», где нет
        пункта «Камера».
      </Alert>

      <Paper elevation={0} sx={{ p: 2, mb: 2, border: '1px solid #e3edf8', borderRadius: 2, bgcolor: '#fff' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#04164b', mb: 1 }}>
          Устройство и браузер
        </Typography>
        <Stack spacing={0.5}>
          {envRows.map(([label, value]) => (
            <Typography key={label} variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              <b>{label}:</b> {value}
            </Typography>
          ))}
        </Stack>
      </Paper>

      <Stack spacing={1.5}>
        <VariantCard info={VARIANTS[0]} files={results.a} mark={marks.a} onMark={markVariant('a')}>
          {renderInput('a', 'image/*', 'environment')}
        </VariantCard>

        <VariantCard info={VARIANTS[1]} files={results.b} mark={marks.b} onMark={markVariant('b')}>
          {renderInput('b', 'image/*', 'camera')}
        </VariantCard>

        <VariantCard info={VARIANTS[2]} files={results.c} mark={marks.c} onMark={markVariant('c')}>
          {renderInput('c', undefined, 'environment')}
        </VariantCard>

        <VariantCard info={VARIANTS[3]} files={results.d} mark={marks.d} onMark={markVariant('d')}>
          {renderInput('d', 'image/*', undefined, true)}
        </VariantCard>

        <VariantCard info={VARIANTS[4]} files={results.e} mark={marks.e} onMark={markVariant('e')}>
          <Button variant="contained" onClick={() => setDialogEOpen(true)} sx={{ textTransform: 'none' }}>
            Открыть модалку и снять (E)
          </Button>
        </VariantCard>

        <VariantCard info={VARIANTS[5]} files={results.f} mark={marks.f} onMark={markVariant('f')}>
          <Button
            variant="contained"
            onClick={() => hiddenOutsideDialogRef.current?.click()}
            sx={{ textTransform: 'none' }}
          >
            Снять (F, кандидат)
          </Button>
          <input
            ref={hiddenOutsideDialogRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={takeFiles('f')}
            style={hiddenInputStyle}
          />
        </VariantCard>

        <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#04164b', pt: 1 }}>
          Раунд 2 — обход бага Android 14+ (Photo Picker без «Камеры»)
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Если в G/H/I появится список приложений с пунктом «Камера» — значит системную камеру всё-таки
          можно открыть. Прогоните эти варианты и в браузере, и в установленном приложении.
        </Typography>

        <VariantCard info={VARIANTS[6]} files={results.g} mark={marks.g} onMark={markVariant('g')}>
          {renderInput('g', 'image/*,dummy/allowAndroidCamera', undefined)}
        </VariantCard>

        <VariantCard info={VARIANTS[7]} files={results.h} mark={marks.h} onMark={markVariant('h')}>
          {renderInput('h', 'image/*,dummy/allowAndroidCamera', 'environment')}
        </VariantCard>

        <VariantCard info={VARIANTS[8]} files={results.i} mark={marks.i} onMark={markVariant('i')}>
          {renderInput('i', 'image/jpeg,image/png', undefined)}
        </VariantCard>

        <VariantCard info={VARIANTS[9]} files={results.j} mark={marks.j} onMark={markVariant('j')}>
          {renderInput('j', 'video/*', 'environment')}
        </VariantCard>
      </Stack>

      <Paper elevation={0} sx={{ p: 2, mt: 2, border: '1px solid #e3edf8', borderRadius: 2, bgcolor: '#fff' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#04164b', mb: 0.5 }}>
          <CameraAltIcon sx={{ fontSize: 18, verticalAlign: 'text-bottom', mr: 0.5 }} />
          getUserMedia (наша камера в приложении)
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Проверяем, даёт ли браузер живой поток с камеры. Если да — резервный путь рабочий.
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
          <Button
            variant="outlined"
            onClick={() => void testGetUserMedia()}
            disabled={gumState === 'pending'}
            sx={{ textTransform: 'none' }}
          >
            {gumState === 'pending' ? 'Запрашиваем доступ…' : 'Проверить getUserMedia'}
          </Button>
          {gumState === 'ok' && (
            <Button onClick={stopGum} sx={{ textTransform: 'none' }}>Остановить поток</Button>
          )}
          {gumState === 'pending' && <CircularProgress size={18} />}
        </Stack>
        {gumState === 'ok' && (
          <>
            <Typography variant="caption" color="success.main" sx={{ display: 'block', mt: 1 }}>
              {gumInfo}
            </Typography>
            <Box
              component="video"
              ref={(el: HTMLVideoElement | null) => {
                gumVideoRef.current = el;
                if (el && gumStreamRef.current) {
                  el.srcObject = gumStreamRef.current;
                  void el.play().catch(() => undefined);
                }
              }}
              autoPlay
              muted
              playsInline
              sx={{ mt: 1, width: '100%', maxHeight: 240, bgcolor: '#000', borderRadius: 2 }}
            />
          </>
        )}
        {gumState === 'error' && (
          <Alert severity="warning" sx={{ mt: 1 }}>{gumError}</Alert>
        )}
      </Paper>

      <Paper elevation={0} sx={{ p: 2, mt: 2, border: '1px solid #e3edf8', borderRadius: 2, bgcolor: '#fff' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#04164b', mb: 0.5 }}>
          Итог (это и пришлите)
        </Typography>
        <Box
          component="pre"
          sx={{
            m: 0, p: 1.5, bgcolor: '#f8fbff', borderRadius: 1, fontSize: 13,
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          }}
        >
          {summary}
        </Box>
        <Stack direction="row" spacing={1} sx={{ mt: 1 }} useFlexGap flexWrap="wrap">
          <Button variant="contained" onClick={() => void copySummary()} sx={{ textTransform: 'none' }}>
            Скопировать итог
          </Button>
          <Button
            onClick={() => {
              setResults({});
              setMarks({});
              setCopied('');
            }}
            sx={{ textTransform: 'none' }}
          >
            Сбросить
          </Button>
        </Stack>
        {copied && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {copied}
          </Typography>
        )}
      </Paper>

      {/* Вариант E: инпут внутри MUI Dialog — так устроен текущий PhotoCaptureDialog */}
      <Dialog open={dialogEOpen} onClose={() => setDialogEOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Вариант E — инпут внутри модалки</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary">
            Кнопка кликает по скрытому инпуту, который лежит в этом же Dialog (портал).
            После выбора закройте модалку и отметьте результат в карточке E.
          </Typography>
          <Button
            variant="contained"
            onClick={() => hiddenInsideDialogRef.current?.click()}
            sx={{ mt: 2, textTransform: 'none' }}
          >
            Снять (E)
          </Button>
          <input
            ref={hiddenInsideDialogRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={takeFiles('e')}
            style={hiddenInputStyle}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogEOpen(false)} sx={{ textTransform: 'none' }}>Закрыть</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default CameraTest;

