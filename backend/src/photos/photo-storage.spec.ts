// backend/src/photos/photo-storage.spec.ts
// ⭐ №227: локальное хранилище — save/read/remove и защита от path traversal.
import { BadRequestException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  LocalDiskPhotoStorage,
  RoutedPhotoStorage,
  S3PhotoStorage,
  buildPhotoKey,
  buildS3PhotoKey,
  createPhotoStorage,
  isSafePhotoKey,
  isSafeS3Key,
  newPhotoUuid,
  readS3Config,
} from './photo-storage';

/** Полный набор S3-переменных для тестов. */
const S3_ENV = {
  S3_ENDPOINT: 'https://s3.twcstorage.ru',
  S3_BUCKET: 'frame-photos',
  S3_ACCESS_KEY: 'key',
  S3_SECRET_KEY: 'secret',
} as NodeJS.ProcessEnv;

describe('LocalDiskPhotoStorage', () => {
  let dir: string;
  let storage: LocalDiskPhotoStorage;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frame-photo-'));
    storage = new LocalDiskPhotoStorage(dir);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('save → read → remove, файл лежит внутри каталога', async () => {
    const key = buildPhotoKey(new Date('2026-11-08T12:00:00.000Z'), 'jpg');
    expect(isSafePhotoKey(key)).toBe(true);
    expect(key).toMatch(/^2026\/11\/[0-9a-f-]{36}\.jpg$/);

    await storage.save(key, Buffer.from('jpeg-bytes'));
    expect((await fs.readFile(path.join(dir, key))).toString()).toBe('jpeg-bytes');
    expect((await storage.read(key)).toString()).toBe('jpeg-bytes');

    await storage.remove(key);
    await expect(storage.read(key)).rejects.toBeTruthy();
  });

  it('remove отсутствующего файла не падает', async () => {
    const key = buildPhotoKey(new Date(), 'png');
    await expect(storage.remove(key)).resolves.toBeUndefined();
  });

  it('ключи с .. или чужим форматом → 400 (path traversal)', async () => {
    const bad = [
      '../secret.jpg',
      '2026/11/../../x.jpg',
      'C:/x.jpg',
      '2026/11/not-a-uuid.jpg',
      '2026/11/00000000-0000-0000-0000-000000000000.exe',
    ];
    for (const key of bad) {
      await expect(storage.read(key)).rejects.toBeInstanceOf(BadRequestException);
      await expect(storage.save(key, Buffer.from('x'))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });
});

describe('createPhotoStorage', () => {
  it('берёт PHOTO_STORAGE_DIR, иначе uploads/photos', () => {
    const custom = createPhotoStorage({
      PHOTO_STORAGE_DIR: path.join(os.tmpdir(), 'frame-photos-custom'),
    } as NodeJS.ProcessEnv);
    expect(custom).toBeInstanceOf(LocalDiskPhotoStorage);

    const fallback = createPhotoStorage({} as NodeJS.ProcessEnv);
    expect(fallback).toBeInstanceOf(LocalDiskPhotoStorage);
  });
});

describe('createPhotoStorage (⭐ №410)', () => {
  it('STORAGE_BACKEND=s3 без ключей → падаем на старте с понятным текстом', () => {
    expect(() =>
      createPhotoStorage({ STORAGE_BACKEND: 's3' } as NodeJS.ProcessEnv),
    ).toThrow(
      /не заданы переменные: S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY/,
    );
  });

  it('STORAGE_BACKEND=s3 с ключами → роутер, новые файлы в S3', () => {
    const storage = createPhotoStorage({ ...S3_ENV, STORAGE_BACKEND: 's3' });
    expect(storage).toBeInstanceOf(RoutedPhotoStorage);
    expect(storage.backend).toBe('s3');
  });

  it('disk + ключи S3 → роутер: пишем на диск, читаем и S3 (откат)', () => {
    const storage = createPhotoStorage({ ...S3_ENV, STORAGE_BACKEND: 'disk' });
    expect(storage).toBeInstanceOf(RoutedPhotoStorage);
    expect(storage.backend).toBe('disk');
  });

  it('неизвестный бэкенд → ошибка конфигурации', () => {
    expect(() =>
      createPhotoStorage({ STORAGE_BACKEND: 'gcs' } as NodeJS.ProcessEnv),
    ).toThrow(/допустимо disk или s3/);
  });
});

describe('S3-ключи (⭐ №410)', () => {
  it('ключ строится по аккаунту и объекту, uuid общий с миниатюрой', () => {
    const uuid = newPhotoUuid();
    const full = buildS3PhotoKey(45, 12, uuid, 'jpg');
    const thumb = buildS3PhotoKey(45, 12, uuid, 'webp', 'thumb');

    expect(full).toBe(`accounts/45/objects/12/${uuid}.jpg`);
    expect(thumb).toBe(`accounts/45/objects/12/${uuid}-thumb.webp`);
    expect(isSafeS3Key(full)).toBe(true);
    expect(isSafeS3Key(thumb)).toBe(true);
    // дисковый валидатор S3-ключи не пропускает — форматы разные
    expect(isSafePhotoKey(full)).toBe(false);
  });

  it('чужие/подозрительные ключи отклоняются', () => {
    const bad = [
      'accounts/45/objects/12/../../x.jpg',
      'accounts/45/objects/12/not-a-uuid.jpg',
      'accounts/45/objects/12/uuid.exe',
      'accounts/x/objects/12/uuid.jpg',
      '2026/11/00000000-0000-0000-0000-000000000000.jpg',
    ];
    for (const key of bad) expect(isSafeS3Key(key)).toBe(false);
  });
});

describe('readS3Config', () => {
  it('регион по умолчанию ru-1, ключи из env', () => {
    const { config, missing } = readS3Config(S3_ENV);
    expect(missing).toEqual([]);
    expect(config).toEqual({
      endpoint: 'https://s3.twcstorage.ru',
      bucket: 'frame-photos',
      region: 'ru-1',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
    });
  });

  it('пустой env → перечисляет, чего не хватает', () => {
    const { config, missing } = readS3Config({} as NodeJS.ProcessEnv);
    expect(config).toBeNull();
    expect(missing).toHaveLength(4);
  });
});

describe('S3PhotoStorage (подменный клиент)', () => {
  const cfg = {
    endpoint: 'https://s3.twcstorage.ru',
    bucket: 'frame-photos',
    region: 'ru-1',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
  };
  const key = buildS3PhotoKey(45, 12, newPhotoUuid(), 'jpg');

  it('save → PutObject с бакетом, ключом и типом', async () => {
    const send = jest.fn().mockResolvedValue({});
    const storage = new S3PhotoStorage(cfg, { send } as never);

    await storage.save(key, Buffer.from('jpeg'));

    const input = send.mock.calls[0][0].input;
    expect(input).toMatchObject({
      Bucket: 'frame-photos',
      Key: key,
      ContentLength: 4,
      ContentType: 'image/jpeg',
    });
  });

  it('read → буфер из потока', async () => {
    const send = jest.fn().mockResolvedValue({
      Body: { transformToByteArray: async () => new Uint8Array([1, 2]) },
    });
    const storage = new S3PhotoStorage(cfg, { send } as never);

    await expect(storage.read(key)).resolves.toEqual(Buffer.from([1, 2]));
  });

  it('remove отсутствующего объекта не падает, прочие ошибки пробрасывает', async () => {
    const notFound = Object.assign(new Error('gone'), { name: 'NoSuchKey' });
    const send = jest.fn().mockRejectedValueOnce(notFound);
    const storage = new S3PhotoStorage(cfg, { send } as never);
    await expect(storage.remove(key)).resolves.toBeUndefined();

    send.mockRejectedValueOnce(new Error('network'));
    await expect(storage.remove(key)).rejects.toThrow('network');
  });

  it('не-S3 ключ → 400 (никаких произвольных путей в бакете)', async () => {
    const send = jest.fn();
    const storage = new S3PhotoStorage(cfg, { send } as never);
    await expect(storage.read('2026/11/x.jpg')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(send).not.toHaveBeenCalled();
  });
});

describe('RoutedPhotoStorage — dual-read', () => {
  let dir: string;
  let disk: LocalDiskPhotoStorage;
  let send: jest.Mock;
  let s3: S3PhotoStorage;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frame-route-'));
    disk = new LocalDiskPhotoStorage(dir);
    send = jest.fn().mockResolvedValue({});
    s3 = new S3PhotoStorage(
      {
        endpoint: 'https://s3.twcstorage.ru',
        bucket: 'frame-photos',
        region: 'ru-1',
        accessKeyId: 'key',
        secretAccessKey: 'secret',
      },
      { send } as never,
    );
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('disk-ключ читается с диска, s3-ключ — из S3', async () => {
    const storage = new RoutedPhotoStorage(disk, s3, 's3');
    const diskKey = buildPhotoKey(new Date('2026-11-08T00:00:00Z'), 'jpg');
    const s3Key = buildS3PhotoKey(45, 12, newPhotoUuid(), 'jpg');

    await fs.mkdir(path.join(dir, '2026', '11'), { recursive: true });
    await fs.writeFile(path.join(dir, diskKey), 'disk-bytes');

    await expect(storage.read(diskKey)).resolves.toEqual(
      Buffer.from('disk-bytes'),
    );
    expect(send).not.toHaveBeenCalled();

    send.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array([9]) },
    });
    await expect(storage.read(s3Key)).resolves.toEqual(Buffer.from([9]));
    expect(send.mock.calls[0][0].input.Key).toBe(s3Key);
  });

  it('при backend=disk S3-ключ не пишется на диск (ошибка конфигурации)', async () => {
    const storage = new RoutedPhotoStorage(disk, s3, 'disk');
    const s3Key = buildS3PhotoKey(45, 12, newPhotoUuid(), 'jpg');
    await expect(storage.save(s3Key, Buffer.from('x'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('без настроенного S3 S3-ключ → 400 (сервис отвечает 404)', async () => {
    const storage = new RoutedPhotoStorage(disk, null, 's3');
    const s3Key = buildS3PhotoKey(45, 12, newPhotoUuid(), 'jpg');
    await expect(storage.read(s3Key)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
