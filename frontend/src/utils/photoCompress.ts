// frontend/src/utils/photoCompress.ts
// ⭐ №228: сжатие фото ДО загрузки (главное — не гонять 10–20 МБ с телефона).
// canvas → JPEG 1600 px q=0.8 (~250–450 КБ) + миниатюра 320 px (~20–40 КБ).
// Побочные плюсы: HEIC с iPhone превращается в JPEG, EXIF/GPS теряются,
// поворот по EXIF применяется браузером при декодировании.
export const PHOTO_MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_THUMB_SIDE = 320;
export const PHOTO_JPEG_QUALITY = 0.8;
export const PHOTO_THUMB_QUALITY = 0.75;

/** Поворот, кратный 90°. Храним явно, чтобы UI и canvas не расходились. */
export type PhotoRotation = 0 | 90 | 180 | 270;

export interface PreparedPhoto {
  /** Основной файл (JPEG), готов к отправке. */
  file: Blob;
  /** Миниатюра 320 px (JPEG). */
  thumb: Blob;
  width: number;
  height: number;
  /** objectURL для превью — вызывающий обязан revoke. */
  previewUrl: string;
  /** Текущий поворот готового изображения. */
  rotation: PhotoRotation;
  /** Сжатые кадры ДО поворота: повторный поворот не копит потери JPEG. */
  base: {
    file: Blob;
    thumb: Blob;
  };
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

/**
 * Готовит фото к отправке. Больше 20 МБ — отказ (телефон отдаст RAW/панораму).
 * HEIC/HEIF: если браузер не умеет декодировать — понятная ошибка (Safari умеет).
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (file.size > PHOTO_MAX_SOURCE_BYTES) {
    throw new Error('Файл больше 20 МБ — выберите другое фото');
  }
  const { img, url } = await loadImage(file);
  try {
    const main = await drawScaled(img, PHOTO_MAX_SIDE, PHOTO_JPEG_QUALITY);
    const thumb = await drawScaled(img, PHOTO_THUMB_SIDE, PHOTO_THUMB_QUALITY);
    return {
      file: main.blob,
      thumb: thumb.blob,
      width: main.width,
      height: main.height,
      previewUrl: URL.createObjectURL(main.blob),
      rotation: 0,
      base: {
        file: main.blob,
        thumb: thumb.blob,
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Поворот уже подготовленного фото. Источник — `base` (сжатые кадры до поворота),
 * поэтому повторные нажатия не накапливают потери перекодировки.
 */
export async function rotatePreparedPhoto(
  prepared: PreparedPhoto,
  rotation: number,
): Promise<PreparedPhoto> {
  const nextRotation = normalizePhotoRotation(rotation);
  if (nextRotation === prepared.rotation) return prepared;

  const mainSource = await loadImage(prepared.base.file);
  const thumbSource = await loadImage(prepared.base.thumb);
  try {
    const main = await drawScaled(
      mainSource.img,
      PHOTO_MAX_SIDE,
      PHOTO_JPEG_QUALITY,
      nextRotation,
    );
    const thumb = await drawScaled(
      thumbSource.img,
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
      base: prepared.base,
    };
  } finally {
    URL.revokeObjectURL(mainSource.url);
    URL.revokeObjectURL(thumbSource.url);
  }
}

/** «0,4 МБ» для подписи под превью. */
export const formatFileSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
