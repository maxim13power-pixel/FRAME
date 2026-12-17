// frontend/src/components/PhotoCaptureDialog.tsx
// ⭐ №228: модалка «Сделать фото / из галереи» с комментарием к каждому фото.
// Фото сжимаются на клиенте (photoCompress) — на сервер уходят ~300–400 КБ.
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, LinearProgress, Stack, TextField, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import AddAPhotoIcon from '@mui/icons-material/AddAPhoto';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CloseIcon from '@mui/icons-material/Close';
import FlashOnIcon from '@mui/icons-material/FlashOn';
import FlashOffIcon from '@mui/icons-material/FlashOff';
import { preparePhoto, formatFileSize } from '../utils/photoCompress';
import type { PreparedPhoto } from '../utils/photoCompress';
import { uploadMaterialPhoto } from '../services/photoService';
import { getApiErrorMessage } from '../utils/errors';

const MAX_PHOTOS_PER_UPLOAD = 10;
// ⭐ №434: свой зум щипком (страница при этом не зумится — затвор остаётся на месте).
const MAX_ZOOM = 4;

const clampZoom = (value: number): number => Math.min(MAX_ZOOM, Math.max(1, value));

const touchDistance = (touches: React.TouchList): number => {
  const a = touches[0];
  const b = touches[1];
  if (!a || !b) return 0;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
};

/** Кадр из видеопотока с кропом под текущий зум (запасной путь, если ImageCapture не сработал). */
const grabVideoFrame = (video: HTMLVideoElement, zoom: number): Promise<Blob | null> => {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return Promise.resolve(null);
  const sw = Math.round(vw / zoom);
  const sh = Math.round(vh / zoom);
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, sw, sh);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
};

/** Полноразмерный снимок ImageCapture обрезаем по центру под зум, чтобы «видел = получил». */
const cropBlobCenter = async (blob: Blob, zoom: number): Promise<Blob> => {
  if (zoom <= 1.01) return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    const sw = Math.round(bitmap.width / zoom);
    const sh = Math.round(bitmap.height / zoom);
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return blob;
    }
    ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, sw, sh);
    bitmap.close();
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    return out ?? blob;
  } catch {
    return blob;
  }
};

interface QueueItem {
  key: string;
  prepared: PreparedPhoto;
  comment: string;
  status: 'ready' | 'uploading' | 'error';
  progress: number;
  error?: string;
}

interface Props {
  open: boolean;
  materialId: number;
  materialName: string;
  onClose: () => void;
  /** Вызывается после успешной загрузки хотя бы одного фото. */
  onUploaded: () => void;
}

const PhotoCaptureDialog: React.FC<Props> = ({
  open, materialId, materialName, onClose, onUploaded,
}) => {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  // ⭐ №427: «Сфотографировать» — только на тач-устройствах. С ноутбука фото не снимают,
  // а лишняя кнопка путает (владелец попросил убрать её в веб-версии).
  const hasCamera = useMediaQuery('(pointer: coarse)');
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  // ⭐ №428: камера внутри приложения. `capture="environment"` многие мобильные браузеры
  // игнорируют (открывают галерею), поэтому снимаем через getUserMedia прямо в модалке.
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  // ⭐ №432: короткая «вспышка» при съёмке — по ощущениям ближе к настоящей камере.
  const [flash, setFlash] = useState(false);
  // ⭐ №434: фонарик (LED), зум щипком и защита от двойного срабатывания затвора.
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [capturing, setCapturing] = useState(false);
  const zoomRef = useRef(1);
  const pinchRef = useRef<{ startDistance: number; startZoom: number } | null>(null);
  const shootingRef = useRef(false);
  // ⭐ №434: защита от повторного getUserMedia и от «позднего» потока, если окно закрыли,
  // пока висел запрос разрешения (иначе камера остаётся включённой).
  const openingRef = useRef(false);
  const sessionRef = useRef(0);
  // objectURL превью нужно освобождать — храним актуальный список для cleanup
  const urlsRef = useRef<string[]>([]);

  const revokeAll = () => {
    urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    urlsRef.current = [];
  };

  useEffect(() => {
    if (!open) {
      revokeAll();
      setItems([]);
      setError('');
      setPreparing(false);
      setUploading(false);
    }
  }, [open]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const attachStream = () => {
    const v = videoRef.current;
    const s = streamRef.current;
    if (!v || !s) return;
    if (v.srcObject !== s) v.srcObject = s;
    void v.play().catch(() => undefined);
  };

  // ⭐ №429: getUserMedia вызываем ПРЯМО в обработчике клика (жест пользователя).
  // Раньше он дёргался из useEffect — это уже «после» жеста, и Safari / часть
  // Android-браузеров такой запрос молча отклоняли: окно открывалось, камера — нет.
  const openCamera = async () => {
    if (openingRef.current) return; // ⭐ №434: двойной тап не открывает вторую камеру
    openingRef.current = true;
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      openingRef.current = false;
      cameraRef.current?.click();
      return;
    }
    if (!window.isSecureContext) {
      setCameraOpen(true);
      setCameraError('Камера доступна только на https-адресе. Откройте сайт по https://frame-app.ru');
      openingRef.current = false;
      return;
    }
    setCameraOpen(true);
    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // ideal, а не exact: часть устройств иначе даёт OverconstrainedError.
        // Разрешение побольше — лучше кадр, если ImageCapture недоступен.
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      // Окно закрыли/переоткрыли, пока висел запрос разрешения — поток не нужен.
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      // ⭐ №434: есть ли у этой камеры LED-фонарик (torch)
      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
      setTorchSupported(Boolean(caps?.torch));
      setTorchOn(false);
      attachStream();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (session === sessionRef.current) {
        setCameraError(
          /NotAllowed|denied|Permission/i.test(msg)
            ? 'Нет доступа к камере. Разрешите камеру для этого сайта в настройках браузера и попробуйте снова.'
            : `Не удалось открыть камеру: ${msg}`,
        );
      }
    } finally {
      if (session === sessionRef.current) setCameraStarting(false);
      openingRef.current = false;
    }
  };

  const closeCamera = () => {
    sessionRef.current += 1; // «поздний» поток после этого считается неактуальным
    stopCamera();
    setCameraOpen(false);
    setCameraStarting(false);
    setTorchOn(false);
    setZoom(1);
    zoomRef.current = 1;
    pinchRef.current = null;
  };

  // ⭐ №429: поток уже получен в openCamera (внутри клика). Здесь только гасим его,
  // когда окно съёмки закрывают. Сам <video> вешает поток через колбэк-реф.
  useEffect(() => {
    if (!cameraOpen) stopCamera();
  }, [cameraOpen]);

  const takeShot = async () => {
    if (shootingRef.current) return; // ⭐ №434: двойной тап по затвору — один снимок
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    shootingRef.current = true;
    setCapturing(true);
    try {
      // ⭐ №434: полноразмерный снимок (ImageCapture) вместо кадра из видео — как у камеры.
      const track = streamRef.current?.getVideoTracks()[0];
      let blob: Blob | null = null;
      if (track && typeof ImageCapture !== 'undefined') {
        try {
          blob = await new ImageCapture(track).takePhoto();
        } catch {
          blob = null; // часть устройств/браузеров не умеет takePhoto
        }
      }
      blob = blob
        ? await cropBlobCenter(blob, zoomRef.current)
        : await grabVideoFrame(video, zoomRef.current);
      if (!blob) {
        closeCamera();
        setError('Не удалось сохранить снимок — попробуйте ещё раз.');
        return;
      }
      const file = new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
      // ⭐ №432: вспышка + короткая вибрация, затем возвращаемся к очереди фото.
      setFlash(true);
      if (typeof navigator.vibrate === 'function') navigator.vibrate(30);
      await new Promise((resolve) => setTimeout(resolve, 130));
      setFlash(false);
      closeCamera();
      void addFiles([file]);
    } finally {
      shootingRef.current = false;
      setCapturing(false);
    }
  };

  // ⭐ №434: фонарик — только если камера отдала capabilities.torch.
  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  // ⭐ №434: зум щипком по превью (страница не зумится — затвор остаётся на месте).
  const onZoomTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length === 2) {
      pinchRef.current = { startDistance: touchDistance(event.touches), startZoom: zoomRef.current };
    }
  };

  const onZoomTouchMove = (event: React.TouchEvent) => {
    const pinch = pinchRef.current;
    if (!pinch || event.touches.length !== 2 || pinch.startDistance === 0) return;
    const next = clampZoom(pinch.startZoom * (touchDistance(event.touches) / pinch.startDistance));
    zoomRef.current = next;
    setZoom(next);
  };

  const onZoomTouchEnd = () => {
    pinchRef.current = null;
  };

  const addFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const free = MAX_PHOTOS_PER_UPLOAD - items.length;
    if (free <= 0) {
      setError(`За один раз можно добавить не больше ${MAX_PHOTOS_PER_UPLOAD} фото`);
      return;
    }
    const chosen = Array.from(files).slice(0, free);
    setPreparing(true);
    const added: QueueItem[] = [];
    const failed: string[] = [];
    for (const file of chosen) {
      try {
        const prepared = await preparePhoto(file);
        urlsRef.current.push(prepared.previewUrl);
        added.push({
          key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          prepared,
          comment: '',
          status: 'ready',
          progress: 0,
        });
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : 'ошибка'}`);
      }
    }
    setItems((prev) => [...prev, ...added]);
    setPreparing(false);
    if (failed.length > 0) {
      setError(`Не удалось обработать: ${failed.join('; ')}. Для HEIC сохраните фото как JPEG.`);
    }
  };

  const removeItem = (key: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.key === key);
      if (target) URL.revokeObjectURL(target.prepared.previewUrl);
      urlsRef.current = urlsRef.current.filter((u) => u !== target?.prepared.previewUrl);
      return prev.filter((i) => i.key !== key);
    });
  };

  const updateItem = (key: string, patch: Partial<QueueItem>) => {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  };

  const uploadAll = async () => {
    const ready = items.filter((i) => i.status !== 'error');
    if (ready.length === 0) return;
    setUploading(true);
    setError('');
    let uploaded = 0;
    for (const item of ready) {
      updateItem(item.key, { status: 'uploading', progress: 0, error: undefined });
      try {
        await uploadMaterialPhoto(materialId, {
          file: item.prepared.file,
          thumb: item.prepared.thumb,
          comment: item.comment,
          width: item.prepared.width,
          height: item.prepared.height,
          onProgress: (percent) => updateItem(item.key, { progress: percent }),
        });
        uploaded++;
        // Успешное фото убираем из очереди и освобождаем превью
        URL.revokeObjectURL(item.prepared.previewUrl);
        urlsRef.current = urlsRef.current.filter((u) => u !== item.prepared.previewUrl);
        setItems((prev) => prev.filter((i) => i.key !== item.key));
      } catch (err) {
        updateItem(item.key, {
          status: 'error',
          progress: 0,
          error: getApiErrorMessage(err, 'Не удалось загрузить фото'),
        });
      }
    }
    setUploading(false);
    if (uploaded > 0) onUploaded();
  };

  const readyCount = items.filter((i) => i.status !== 'error').length;

  return (
    <>
    <Dialog open={open} onClose={uploading ? undefined : onClose} fullScreen={fullScreen} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 6 }}>
        Фото: {materialName}
        <IconButton
          onClick={onClose}
          disabled={uploading}
          sx={{ position: 'absolute', right: 8, top: 8 }}
          aria-label="Закрыть"
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
          {hasCamera && (
            <Button
              variant="contained"
              startIcon={<AddAPhotoIcon />}
              disabled={preparing || uploading || items.length >= MAX_PHOTOS_PER_UPLOAD}
              onClick={openCamera}
              sx={{ flex: 1, textTransform: 'none' }}
            >
              Сфотографировать
            </Button>
          )}
          <Button
            variant={hasCamera ? 'outlined' : 'contained'}
            startIcon={<PhotoLibraryIcon />}
            disabled={preparing || uploading || items.length >= MAX_PHOTOS_PER_UPLOAD}
            onClick={() => galleryRef.current?.click()}
            sx={{ flex: 1, textTransform: 'none' }}
          >
            {hasCamera ? 'Из галереи' : 'Выбрать фото'}
          </Button>
        </Stack>
        {/* ⭐ №427: инпуты БЕЗ атрибута hidden. На iOS и в части Android-оболочек
            display:none у file-input ломает открытие камеры/выбора — прячем визуально,
            оставляя элемент в потоке. */}
        {hasCamera && (
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        )}
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          multiple
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Фото сжимаются автоматически (до 1600 px, JPEG) — исходный размер не влияет на скорость.
          До {MAX_PHOTOS_PER_UPLOAD} фото за раз.
        </Typography>
        {preparing && (
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <CircularProgress size={18} />
            <Typography variant="caption">Готовим фото…</Typography>
          </Stack>
        )}
        {error && <Alert severity="warning" sx={{ mb: 1 }}>{error}</Alert>}
        <Stack spacing={1.5}>
          {items.map((item) => (
            <Box
              key={item.key}
              sx={{ display: 'flex', gap: 1.5, p: 1, border: '1px solid #e0e0e0', borderRadius: 2 }}
            >
              <Box
                component="img"
                src={item.prepared.previewUrl}
                alt="Превью фото"
                sx={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 1, flexShrink: 0 }}
              />
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Комментарий к фото (до 500 символов)"
                  value={item.comment}
                  onChange={(e) => updateItem(item.key, { comment: e.target.value.slice(0, 500) })}
                  disabled={item.status === 'uploading'}
                  multiline
                  maxRows={4}
                  inputProps={{ maxLength: 500 }}
                  // ⭐ №229: слитный текст без пробелов переносится, а не уезжает вправо
                  sx={{ '& textarea': { overflowWrap: 'anywhere', wordBreak: 'break-word' } }}
                />
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 0.5, gap: 1 }}>
                  {/* ⭐ №229: счётчик виден всегда — понятно, что лимит 500, а не «обрезало молча» */}
                  <Typography
                    variant="caption"
                    color={item.comment.length >= 500 ? 'warning.main' : 'text.secondary'}
                    fontWeight={item.comment.length >= 500 ? 600 : 400}
                  >
                    {formatFileSize(item.prepared.file.size)} • {item.prepared.width}×{item.prepared.height}
                    {` • ${item.comment.length}/500`}
                    {item.comment.length >= 500 ? ' — лимит' : ''}
                  </Typography>
                  <IconButton
                    size="small"
                    onClick={() => removeItem(item.key)}
                    disabled={item.status === 'uploading'}
                    aria-label="Убрать фото"
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Box>
                {item.status === 'uploading' && (
                  <LinearProgress variant="determinate" value={item.progress} sx={{ mt: 0.5, borderRadius: 1 }} />
                )}
                {item.error && (
                  <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.5 }}>
                    {item.error}
                  </Typography>
                )}
              </Box>
            </Box>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={uploading} sx={{ textTransform: 'none' }}>Отмена</Button>
        <Button
          variant="contained"
          onClick={() => void uploadAll()}
          disabled={uploading || preparing || readyCount === 0}
          sx={{ textTransform: 'none' }}
        >
          {uploading ? 'Загружаем…' : `Загрузить${readyCount > 0 ? ` (${readyCount})` : ''}`}
        </Button>
      </DialogActions>
    </Dialog>

    {/* ⭐ №432: съёмка — ПОЛНОЭКРАННАЯ, как системная камера. Владелец проверил /camera-test:
        в его браузере ЛЮБОЙ file-input с capture открывает галерею, поэтому системный выбор
        невозможен — делаем свою камеру иммерсивной: видео на весь экран, без заголовка и рамки. */}
    <Dialog
      open={cameraOpen}
      onClose={closeCamera}
      fullScreen
      slotProps={{ paper: { sx: { bgcolor: '#000', backgroundImage: 'none' } } }}
    >
      <Box
        onTouchStart={onZoomTouchStart}
        onTouchMove={onZoomTouchMove}
        onTouchEnd={onZoomTouchEnd}
        onTouchCancel={onZoomTouchEnd}
        sx={{
          position: 'relative',
          width: '100%',
          height: '100%',
          bgcolor: '#000',
          overflow: 'hidden',
          // ⭐ №434: страница не зумится щипком — зумим превью сами, затвор остаётся на месте
          touchAction: 'none',
          overscrollBehavior: 'none',
        }}
      >
        {cameraError ? (
          <Stack
            spacing={2}
            sx={{ height: '100%', px: 3, justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}
          >
            <Alert severity="warning" sx={{ maxWidth: 420, textAlign: 'left' }}>{cameraError}</Alert>
            {/* ⭐ №429: не оставляем человека в тупике — можно выбрать фото из галереи */}
            <Button
              variant="contained"
              startIcon={<PhotoLibraryIcon />}
              onClick={() => {
                closeCamera();
                galleryRef.current?.click();
              }}
              sx={{ textTransform: 'none' }}
            >
              Выбрать из галереи
            </Button>
            <Button onClick={closeCamera} sx={{ color: 'rgba(255,255,255,0.8)', textTransform: 'none' }}>
              Закрыть
            </Button>
          </Stack>
        ) : (
          <>
            {/* Видео на весь экран: object-fit cover — как в камере, без «окошка» и полей */}
            <video
              ref={(el) => {
                // ⭐ №429: поток могли получить ДО монтирования <video> — вешаем здесь
                videoRef.current = el;
                if (el && streamRef.current) {
                  el.srcObject = streamRef.current;
                  void el.play().catch(() => undefined);
                }
              }}
              autoPlay
              muted
              playsInline
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                background: '#000',
                display: 'block',
                // ⭐ №434: наш цифровой зум (щипок) — превью масштабируется, затвор не двигается
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
                willChange: 'transform',
              }}
            />

            {cameraStarting && (
              <Box
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                  color: '#fff',
                }}
              >
                <CircularProgress size={20} sx={{ color: '#fff' }} />
                <Typography variant="body2">Включаем камеру…</Typography>
              </Box>
            )}

            {/* ⭐ №432: вспышка затвора */}
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                bgcolor: '#fff',
                opacity: flash ? 0.85 : 0,
                transition: 'opacity 120ms ease-out',
                pointerEvents: 'none',
              }}
            />

            {/* ⭐ №434: фонарик — только если камера отдаёт capabilities.torch */}
            {torchSupported && (
              <IconButton
                onClick={() => void toggleTorch()}
                aria-label={torchOn ? 'Выключить фонарик' : 'Включить фонарик'}
                sx={{
                  position: 'absolute',
                  top: 'calc(8px + env(safe-area-inset-top))',
                  left: 8,
                  color: torchOn ? '#04164b' : '#fff',
                  bgcolor: torchOn ? '#ffd54f' : 'rgba(0,0,0,0.35)',
                  '&:hover': { bgcolor: torchOn ? '#ffca28' : 'rgba(0,0,0,0.55)' },
                }}
              >
                {torchOn ? <FlashOnIcon /> : <FlashOffIcon />}
              </IconButton>
            )}

            {/* ⭐ №434: индикатор зума — тап сбрасывает на ×1 */}
            {zoom > 1.05 && (
              <Chip
                label={`×${zoom.toFixed(1)}`}
                size="small"
                onClick={() => {
                  zoomRef.current = 1;
                  setZoom(1);
                }}
                sx={{
                  position: 'absolute',
                  top: 'calc(8px + env(safe-area-inset-top))',
                  left: torchSupported ? 64 : 8,
                  height: 32,
                  color: '#fff',
                  bgcolor: 'rgba(0,0,0,0.45)',
                }}
              />
            )}

            {/* Закрыть — сверху справа, с отступом под «челку» */}
            <IconButton
              onClick={closeCamera}
              aria-label="Закрыть камеру"
              sx={{
                position: 'absolute',
                top: 'calc(8px + env(safe-area-inset-top))',
                right: 8,
                color: '#fff',
                bgcolor: 'rgba(0,0,0,0.35)',
                '&:hover': { bgcolor: 'rgba(0,0,0,0.55)' },
              }}
            >
              <CloseIcon />
            </IconButton>

            {/* Нижняя панель: подсказка, крупный затвор, галерея */}
            <Box
              sx={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                px: 2,
                pt: 3,
                pb: 'calc(16px + env(safe-area-inset-bottom))',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 1,
                background: 'linear-gradient(to top, rgba(0,0,0,0.65), rgba(0,0,0,0))',
              }}
            >
              <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.8)' }}>
                Наведите на объект • щипок — зум
              </Typography>
              <Box
                component="button"
                type="button"
                onClick={() => void takeShot()}
                disabled={cameraStarting || capturing}
                aria-label="Снять"
                sx={{
                  width: 76,
                  height: 76,
                  p: 0,
                  borderRadius: '50%',
                  border: '4px solid #fff',
                  bgcolor: 'rgba(255,255,255,0.25)',
                  cursor: 'pointer',
                  transition: 'transform 80ms ease-out, background-color 80ms ease-out',
                  '&:active': { bgcolor: '#fff', transform: 'scale(0.94)' },
                  '&:disabled': { opacity: 0.5, cursor: 'default' },
                }}
              />
              <Button
                size="small"
                startIcon={<PhotoLibraryIcon />}
                onClick={() => {
                  closeCamera();
                  galleryRef.current?.click();
                }}
                sx={{ color: 'rgba(255,255,255,0.85)', textTransform: 'none' }}
              >
                Из галереи
              </Button>
            </Box>
          </>
        )}
      </Box>
    </Dialog>
    </>
  );
};

export default PhotoCaptureDialog;
