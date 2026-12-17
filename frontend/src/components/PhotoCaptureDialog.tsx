// frontend/src/components/PhotoCaptureDialog.tsx
// ⭐ №228: модалка «Сделать фото / из галереи» с комментарием к каждому фото.
// Фото сжимаются на клиенте (photoCompress) — на сервер уходят ~300–400 КБ.
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, LinearProgress, Stack, TextField, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import AddAPhotoIcon from '@mui/icons-material/AddAPhoto';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CloseIcon from '@mui/icons-material/Close';
import { preparePhoto, formatFileSize } from '../utils/photoCompress';
import type { PreparedPhoto } from '../utils/photoCompress';
import { uploadMaterialPhoto } from '../services/photoService';
import { getApiErrorMessage } from '../utils/errors';

const MAX_PHOTOS_PER_UPLOAD = 10;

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
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraRef.current?.click();
      return;
    }
    if (!window.isSecureContext) {
      setCameraOpen(true);
      setCameraError('Камера доступна только на https-адресе. Откройте сайт по https://frame-app.ru');
      return;
    }
    setCameraOpen(true);
    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      attachStream();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCameraError(
        /NotAllowed|denied|Permission/i.test(msg)
          ? 'Нет доступа к камере. Разрешите камеру для этого сайта в настройках браузера и попробуйте снова.'
          : `Не удалось открыть камеру: ${msg}`,
      );
    } finally {
      setCameraStarting(false);
    }
  };

  const closeCamera = () => {
    stopCamera();
    setCameraOpen(false);
    setCameraStarting(false);
  };

  // ⭐ №429: поток уже получен в openCamera (внутри клика). Здесь только гасим его,
  // когда окно съёмки закрывают. Сам <video> вешает поток через колбэк-реф.
  useEffect(() => {
    if (!cameraOpen) stopCamera();
  }, [cameraOpen]);

  const takeShot = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      setCameraError('Не удалось сохранить снимок');
      return;
    }
    const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    // ⭐ №432: вспышка + короткая вибрация, затем возвращаемся к очереди фото.
    setFlash(true);
    if (typeof navigator.vibrate === 'function') navigator.vibrate(30);
    await new Promise((resolve) => setTimeout(resolve, 130));
    setFlash(false);
    closeCamera();
    void addFiles([file]);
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
      <Box sx={{ position: 'relative', width: '100%', height: '100%', bgcolor: '#000', overflow: 'hidden' }}>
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
                Наведите на объект и нажмите затвор
              </Typography>
              <Box
                component="button"
                type="button"
                onClick={() => void takeShot()}
                disabled={cameraStarting}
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
