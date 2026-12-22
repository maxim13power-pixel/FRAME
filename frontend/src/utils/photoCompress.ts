// frontend/src/utils/photoCompress.ts
// ⭐ №228: сжатие фото ДО загрузки (главное — не гонять 10–20 МБ с телефона).
// ⭐ №470: три режима — «Сильно» (1280 px), «Слабо» (1920 px) и «Как есть»
// (оригинал, если он не больше 15 МБ и сервер принимает формат).
// ⭐ №471: «Как есть» тоже можно повернуть — тогда кадр пересохраняется в JPEG
// высокого качества в пределах 15 МБ. Исходник ограничен 20 МБ.
export const PHOTO_MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const PHOTO_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const PHOTO_THUMB_SIDE = 320;
export const PHOTO_THUMB_QUALITY = 0.75;

/** Поворот, кратный 90°. Храним явно, чтобы UI и canvas не расходились. */
export type PhotoRotation = 0 | 90 | 180 | 270;

export type PhotoPreset = 'strong' | 'light' | 'original';
export const DEFAULT_PHOTO_PRESET: PhotoPreset = 'light';

export const PHOTO_PRESETS: Record<
  Exclude<PhotoPreset, 'original'>,
  { label: string; maxSide: number; quality: number; hint: string }
> = {
  strong: {
    label: 'Сильно',
    maxSide: 1280,
    quality: 0.7,
    hint: 'Сильное сжатие: 1280 px, JPEG q=0.70',
  },
  light: {
    label: 'Слабо',
    maxSide: 1920,
    quality: 0.85,
    hint: 'Лёгкое сжатие: 1920 px, JPEG q=0.85',
  },
};

export interface PreparedPhoto {
  /** Основной файл, готовый к отправке (JPEG или оригинал для «Как есть»). */
  file: Blob;
  /** Миниатюра 320 px (JPEG). */
  thumb: Blob;
  width: number;
  height: number;
  /** objectURL для превью — вызывающий обязан revoke. */
  previewUrl: string;
  /** Текущий ручной поворот готового изображения. */
  rotation: PhotoRotation;
  preset: PhotoPreset;
  /** Исходный файл: из него можно пересобрать другой пресет без потерь. */
  source: File;
  /** Можно ли отправить исходник как есть (≤15 МБ и формат принимает сервер). */
  originalAvailable: boolean;
}

export const normalizePhotoRotation = (value: number): PhotoRotation => {
  const normalized = ((Math.round(value / 90) * 90) % 360 + 360) % 360;
  return (normalized === 90 || normalized === 180 || normalized === 270
    ? normalized
    : 0) as PhotoRotation;
};

const loadImage = (file: Blob): Promise<{ img: HTMLImageElement; url: string }> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать изображение'));
    };
    img.src = url;
  });

const canvasToBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Не удалось сжать фото'))),
      'image/jpeg',
      quality,
    );
  });

const drawScaled = (
  img: HTMLImageElement,
  maxSide: number,
  quality: number,
  rotation: PhotoRotation = 0,
): Promise<{ blob: Blob; width: number; height: number }> => {
  const swap = rotation === 90 || rotation === 270;
  const sourceWidth = swap ? img.naturalHeight : img.naturalWidth;
  const sourceHeight = swap ? img.naturalWidth : img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas недоступен'));
  // Прозрачный PNG → белый фон (JPEG не умеет альфу)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  // Рисуем вокруг центра: так 90/180/270 не зависят от исходных пропорций.
  ctx.translate(width / 2, height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  const drawWidth = swap ? height : width;
  const drawHeight = swap ? width : height;
  ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  ctx.restore();
  return canvasToBlob(canvas, quality).then((blob) => ({ blob, width, height }));
};

/** Формат по magic bytes — тот же контракт, что у backend photo-validation. */
const detectUploadableMime = async (
  file: Blob,
): Promise<'image/jpeg' | 'image/png' | 'image/webp' | null> => {
  if (file.size < 12) return null;
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const startsWith = (bytes: number[], offset = 0) =>
    bytes.every((byte, index) => head[offset + index] === byte);
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  const ascii = String.fromCharCode(...head.slice(0, 12));
  if (ascii.slice(0, 4) === 'RIFF' && ascii.slice(8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
};

const canUseOriginal = async (file: File): Promise<boolean> =>
  file.size <= PHOTO_MAX_UPLOAD_BYTES && (await detectUploadableMime(file)) != null;

/**
 * Повёрнутый «Как есть»: сохраняем кадр в исходном разрешении, но JPEG высокого
 * качества. Если файл не влезает в 15 МБ — снижаем качество, затем (в крайнем
 * случае) разрешение. Это лучше, чем запрещать поворот «Как есть».
 */
const ORIGINAL_ROTATE_QUALITIES = [0.95, 0.92, 0.9, 0.85, 0.8, 0.72, 0.65];

const rotateOriginal = async (
  img: HTMLImageElement,
  rotation: PhotoRotation,
): Promise<{ blob: Blob; width: number; height: number }> => {
  let maxSide = Math.max(img.naturalWidth, img.naturalHeight);
  while (maxSide >= 1) {
    for (const quality of ORIGINAL_ROTATE_QUALITIES) {
      const result = await drawScaled(img, maxSide, quality, rotation);
      if (result.blob.size <= PHOTO_MAX_UPLOAD_BYTES) return result;
    }
    const nextSide = Math.floor(maxSide * 0.85);
    if (nextSide >= maxSide) break;
    maxSide = nextSide;
  }
  throw new Error(
    'Не удалось сохранить «Как есть» после поворота в пределах 15 МБ — выберите «Слабо»',
  );
};

/**
 * Готовит фото к отправке в выбранном режиме. «Как есть» при повороте
 * пересохраняется в JPEG высокого качества; HEIC/HEIF без поддержки браузера —
 * понятная ошибка (Safari умеет декодировать).
 */
export async function preparePhoto(
  file: File,
  preset: PhotoPreset = DEFAULT_PHOTO_PRESET,
  rotation: PhotoRotation = 0,
): Promise<PreparedPhoto> {
  if (file.size > PHOTO_MAX_SOURCE_BYTES) {
    throw new Error('Файл больше 20 МБ — выберите другое фото');
  }
  const nextRotation = normalizePhotoRotation(rotation);
  const originalAvailable = await canUseOriginal(file);
  if (preset === 'original' && !originalAvailable) {
    throw new Error(
      'Оригинал нельзя загрузить как есть: он больше 15 МБ или формат не поддерживается — выберите сжатие',
    );
  }

  const { img, url } = await loadImage(file);
  try {
    if (preset === 'original') {
      if (nextRotation === 0) {
        const thumb = await drawScaled(img, PHOTO_THUMB_SIDE, PHOTO_THUMB_QUALITY);
        return {
          file,
          thumb: thumb.blob,
          width: img.naturalWidth,
          height: img.naturalHeight,
          previewUrl: URL.createObjectURL(file),
          rotation: 0,
          preset,
          source: file,
          originalAvailable: true,
        };
      }
      const main = await rotateOriginal(img, nextRotation);
      const thumb = await drawScaled(
        img,
        PHOTO_THUMB_SIDE,
        PHOTO_THUMB_QUALITY,
        nextRotation,
      );
      return {
        file: main.blob,
        thumb: thumb.blob,
        width: main.width,
        height: main.height,
        previewUrl: URL.createObjectURL(main.blob),
        rotation: nextRotation,
        preset,
        source: file,
        originalAvailable: true,
      };
    }
    const config = PHOTO_PRESETS[preset];
    const main = await drawScaled(img, config.maxSide, config.quality, nextRotation);
    const thumb = await drawScaled(
      img,
      PHOTO_THUMB_SIDE,
      PHOTO_THUMB_QUALITY,
      nextRotation,
    );
    return {
      file: main.blob,
      thumb: thumb.blob,
      width: main.width,
      height: main.height,
      previewUrl: URL.createObjectURL(main.blob),
      rotation: nextRotation,
      preset,
      source: file,
      originalAvailable,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Пересобрать фото в другом режиме из исходника. Так переключение
 * «Сильно → Слабо → Как есть» не накапливает потери JPEG.
 */
export async function applyPhotoPreset(
  prepared: PreparedPhoto,
  preset: PhotoPreset,
): Promise<PreparedPhoto> {
  if (prepared.preset === preset) return prepared;
  return preparePhoto(prepared.source, preset, prepared.rotation);
}

/**
 * Поворот уже подготовленного фото. Для сжатых режимов источник — исходный файл,
 * поэтому повторные нажатия не накапливают потери перекодировки.
 */
export async function rotatePreparedPhoto(
  prepared: PreparedPhoto,
  rotation: number,
): Promise<PreparedPhoto> {
  const nextRotation = normalizePhotoRotation(rotation);
  if (nextRotation === prepared.rotation) return prepared;
  return preparePhoto(prepared.source, prepared.preset, nextRotation);
}

/** «0,4 МБ» для подписи под превью. */
export const formatFileSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
