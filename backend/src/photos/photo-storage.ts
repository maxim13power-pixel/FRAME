// backend/src/photos/photo-storage.ts
// ⭐ №227: хранилище фото за интерфейсом. ⭐ №410: добавлен S3 (Timeweb), диск остался
// дефолтом. Ключи генерируем сами, ничего от клиента не берём:
//  • диск: YYYY/MM/<uuid>.<ext>                            (прежний формат)
//  • S3:   accounts/{accountId}/objects/{objectId}/<uuid>[-thumb].<ext>
// Dual-read: ключ S3-формы читается из S3, ключ диска — с диска, поэтому откат
// STORAGE_BACKEND=s3 → disk работает, пока живы локальные копии.
import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export type PhotoStorageBackend = 'disk' | 's3';

export interface PhotoStorage {
  /** Куда пишутся НОВЫЕ файлы (чтение всегда по форме ключа — dual-read). */
  readonly backend: PhotoStorageBackend;
  /** Сохранить файл по ключу (каталоги создаются автоматически). */
  save(key: string, data: Buffer): Promise<void>;
  /** Прочитать файл; ENOENT/NoSuchKey пробрасываются как есть (сервис отдаёт 404). */
  read(key: string): Promise<Buffer>;
  /** Удалить файл; отсутствующий файл — не ошибка. */
  remove(key: string): Promise<void>;
}

export const PHOTO_STORAGE = 'PHOTO_STORAGE';

/** Ключ, который мы сами сгенерировали для диска: YYYY/MM/uuid.jpg|png|webp */
const KEY_PATTERN = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
/** Ключ S3: accounts/{accountId}/objects/{objectId}/uuid[-thumb].jpg|png|webp */
const S3_KEY_PATTERN =
  /^accounts\/\d+\/objects\/\d+\/[0-9a-f-]{36}(-thumb)?\.(jpg|png|webp)$/;

export function isSafePhotoKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

export function isSafeS3Key(key: string): boolean {
  return S3_KEY_PATTERN.test(key);
}

function normalizeExtension(extension: string): string {
  return extension.replace(/[^a-z]/gi, '').toLowerCase() || 'jpg';
}

function mimeForKey(key: string): string {
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

/** Ключ для нового файла на диске: 2026/11/<uuid>.jpg */
export function buildPhotoKey(now: Date, extension: string): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}/${month}/${randomUUID()}.${normalizeExtension(extension)}`;
}

/**
 * ⭐ №410: ключ S3. UUID общий для фото и миниатюры (`-thumb`), поэтому `photoId`
 * в ключе не нужен — он появляется только после INSERT в БД (без CopyObject).
 */
export function buildS3PhotoKey(
  accountId: number,
  objectId: number,
  photoUuid: string,
  extension: string,
  variant: 'full' | 'thumb' = 'full',
): string {
  const suffix = variant === 'thumb' ? '-thumb' : '';
  return `accounts/${accountId}/objects/${objectId}/${photoUuid}${suffix}.${normalizeExtension(extension)}`;
}

/** Новый UUID файла (общий для полного файла и миниатюры). */
export function newPhotoUuid(): string {
  return randomUUID();
}

export class LocalDiskPhotoStorage implements PhotoStorage {
  readonly backend: PhotoStorageBackend = 'disk';

  constructor(private readonly baseDir: string) {}

  /** Абсолютный путь внутри baseDir; всё остальное — 400 (path traversal). */
  private resolveKey(key: string): string {
    if (!isSafePhotoKey(key)) {
      throw new BadRequestException('Недопустимый ключ файла');
    }
    const base = path.resolve(this.baseDir);
    const full = path.resolve(base, key);
    if (full !== base && !full.startsWith(base + path.sep)) {
      throw new BadRequestException('Недопустимый ключ файла');
    }
    return full;
  }

  async save(key: string, data: Buffer): Promise<void> {
    const full = this.resolveKey(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  }

  async read(key: string): Promise<Buffer> {
    return fs.readFile(this.resolveKey(key));
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.resolveKey(key), { force: true });
  }
}

export interface S3StorageConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const S3_REQUIRED = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
] as const;
/** Timeweb: регион бакета в подписи — ru-1 (см. docs, presigned URL). */
const S3_REGION_DEFAULT = 'ru-1';

/**
 * ⭐ №410: конфигурация S3 из env. `missing` — незаполненные переменные: при
 * STORAGE_BACKEND=s3 это повод упасть на старте, а не на первой загрузке фото.
 */
export function readS3Config(env: NodeJS.ProcessEnv = process.env): {
  config: S3StorageConfig | null;
  missing: string[];
} {
  const missing = S3_REQUIRED.filter((name) => !(env[name] ?? '').trim());
  if (missing.length > 0) return { config: null, missing };
  return {
    config: {
      endpoint: (env.S3_ENDPOINT as string).trim(),
      bucket: (env.S3_BUCKET as string).trim(),
      region: (env.S3_REGION ?? '').trim() || S3_REGION_DEFAULT,
      accessKeyId: (env.S3_ACCESS_KEY as string).trim(),
      secretAccessKey: (env.S3_SECRET_KEY as string).trim(),
    },
    missing,
  };
}

const isS3NotFound = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === 'NoSuchKey' ||
    e.name === 'NotFound' ||
    e.$metadata?.httpStatusCode === 404
  );
};

/** Приватный бакет: файлы отдаются только через API (proxy), прямые URL — 403. */
export class S3PhotoStorage implements PhotoStorage {
  readonly backend: PhotoStorageBackend = 's3';
  private readonly client: S3Client;

  constructor(
    private readonly config: S3StorageConfig,
    /** Для тестов: подменный клиент. */
    client?: S3Client,
  ) {
    this.client =
      client ??
      new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        // Timeweb отдаёт объекты по пути /<bucket>/<key> — виртуальные хосты не нужны
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        maxAttempts: 3,
      });
  }

  private assertKey(key: string): void {
    if (!isSafeS3Key(key)) throw new BadRequestException('Недопустимый ключ файла');
  }

  async save(key: string, data: Buffer): Promise<void> {
    this.assertKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: data,
        ContentLength: data.length,
        ContentType: mimeForKey(key),
      }),
    );
  }

  async read(key: string): Promise<Buffer> {
    this.assertKey(key);
    const out = await this.client.send(
      new GetObjectCommand({ Bucket: this.config.bucket, Key: key }),
    );
    const body = out.Body as
      | { transformToByteArray?: () => Promise<Uint8Array> }
      | undefined;
    if (!body || typeof body.transformToByteArray !== 'function') {
      throw new Error('S3: пустой ответ при чтении файла');
    }
    return Buffer.from(await body.transformToByteArray());
  }

  async remove(key: string): Promise<void> {
    this.assertKey(key);
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }),
      );
    } catch (error) {
      if (isS3NotFound(error)) return; // удалять отсутствующее — не ошибка
      throw error;
    }
  }
}

/** Фабрика: PHOTO_STORAGE_DIR (volume) или backend/uploads/photos по умолчанию. */
/**
 * ⭐ №410: маршрутизация по форме ключа (dual-read/dual-delete). Запись — только
 * в бэкенд из `backend`: S3-ключ при disk-бэкенде — ошибка конфигурации, а не
 * тихая запись в другое место.
 */
export class RoutedPhotoStorage implements PhotoStorage {
  constructor(
    private readonly disk: LocalDiskPhotoStorage,
    private readonly s3: S3PhotoStorage | null,
    readonly backend: PhotoStorageBackend,
  ) {}

  private route(key: string): PhotoStorage {
    if (isSafeS3Key(key)) {
      if (!this.s3) {
        throw new BadRequestException('S3-хранилище не настроено');
      }
      return this.s3;
    }
    return this.disk;
  }

  async save(key: string, data: Buffer): Promise<void> {
    const matches = this.backend === 's3' ? isSafeS3Key(key) : isSafePhotoKey(key);
    if (!matches) {
      throw new BadRequestException('Ключ файла не соответствует STORAGE_BACKEND');
    }
    await this.route(key).save(key, data);
  }

  async read(key: string): Promise<Buffer> {
    return this.route(key).read(key);
  }

  async remove(key: string): Promise<void> {
    await this.route(key).remove(key);
  }
}

/**
 * ⭐ №410: фабрика по env (docs/S3-MIGRATION.md):
 *  • disk (по умолчанию) — прежнее поведение; при заданных ключах S3 умеем читать
 *    уже перенесённые файлы (dual-read), новых в S3 не пишем;
 *  • s3 — новые файлы в S3, старые читаются с диска; без ключей падаем на старте,
 *    а не на первой загрузке фото.
 */
export function createPhotoStorage(
  env: NodeJS.ProcessEnv = process.env,
): PhotoStorage {
  const raw = (env.STORAGE_BACKEND ?? '').trim().toLowerCase();
  if (raw !== '' && raw !== 'disk' && raw !== 's3') {
    throw new Error(`STORAGE_BACKEND=${raw}: допустимо disk или s3`);
  }
  const backend: PhotoStorageBackend = raw === 's3' ? 's3' : 'disk';

  const dir = env.PHOTO_STORAGE_DIR?.trim();
  const baseDir =
    dir && dir.length > 0
      ? path.resolve(dir)
      : path.resolve(process.cwd(), 'uploads', 'photos');
  const disk = new LocalDiskPhotoStorage(baseDir);

  const { config, missing } = readS3Config(env);
  if (backend === 's3') {
    if (!config) {
      throw new Error(
        `STORAGE_BACKEND=s3, но не заданы переменные: ${missing.join(', ')}`,
      );
    }
    return new RoutedPhotoStorage(disk, new S3PhotoStorage(config), 's3');
  }

  return config
    ? new RoutedPhotoStorage(disk, new S3PhotoStorage(config), 'disk')
    : disk;
}
