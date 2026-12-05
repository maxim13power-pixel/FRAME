// backend/scripts/migrate-photos-to-s3.js
// ⭐ №410: перенос фото с локального диска в S3 (Timeweb) со сверкой sha256 и размера
// (полный файл + миниатюра). Идемпотентно: строки со storageKey пропускаются, поэтому
// повторный запуск безопасен. Локальные копии НЕ удаляются без --prune.
//
//   node scripts/migrate-photos-to-s3.js --dry-run
//   node scripts/migrate-photos-to-s3.js [--limit N] [--prune]
//
// Переменные: DATABASE_URL (или backend/.env), S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY,
// S3_SECRET_KEY, S3_REGION (по умолчанию ru-1), PHOTO_STORAGE_DIR (иначе uploads/photos).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} = require('@aws-sdk/client-s3');

const BACKEND = path.resolve(__dirname, '..');

/** .env читаем только если переменных нет в окружении (на стенде они уже заданы). */
const loadEnv = () => {
  const envPath = path.join(BACKEND, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
};

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const argValue = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const DRY_RUN = hasFlag('--dry-run');
const PRUNE = hasFlag('--prune');
const LIMIT = Number(argValue('--limit', '0')) || 0;

const s3Config = () => {
  const required = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'];
  const missing = required.filter((k) => !(process.env[k] || '').trim());
  if (missing.length) {
    console.error(`не заданы переменные: ${missing.join(', ')}`);
    process.exit(2);
  }
  return {
    endpoint: process.env.S3_ENDPOINT.trim(),
    bucket: process.env.S3_BUCKET.trim(),
    region: (process.env.S3_REGION || '').trim() || 'ru-1',
    accessKeyId: process.env.S3_ACCESS_KEY.trim(),
    secretAccessKey: process.env.S3_SECRET_KEY.trim(),
  };
};

const photoDir = path.resolve(
  process.env.PHOTO_STORAGE_DIR || path.join(BACKEND, 'uploads', 'photos'),
);

const contentType = (key) => {
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
};

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const readLocal = (key) => {
  const data = fs.readFileSync(path.join(photoDir, key));
  return { data, size: data.length, sha256: sha256(data) };
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const extOf = (key, fallback = 'jpg') =>
  path.extname(key).slice(1).toLowerCase() || fallback;

const main = async () => {
  loadEnv();
  const cfg = s3Config();
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    maxAttempts: 3,
  });
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();

  const rows = await prisma.materialPhoto.findMany({
    where: { storageKey: null },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      materialId: true,
      fileName: true,
      thumbName: true,
      sizeBytes: true,
    },
    ...(LIMIT > 0 ? { take: LIMIT } : {}),
  });

  console.log(
    `фото на диске: ${rows.length}${LIMIT ? ` (лимит ${LIMIT})` : ''}; ` +
      `бакет=${cfg.bucket} endpoint=${cfg.endpoint}${DRY_RUN ? ' [dry-run]' : ''}`,
  );

  const stats = { moved: 0, failed: 0, bytes: 0, pruned: 0 };
  const errors = [];

  for (const row of rows) {
    try {
      const material = await prisma.material.findUnique({
        where: { id: row.materialId },
        select: { projectId: true, project: { select: { objectId: true } } },
      });
      if (!material) throw new Error('материал не найден');
      const objectId = material.project.objectId;
      const owner = await prisma.objectAccess.findFirst({
        where: { objectId, role: 'CUSTOMER', revokedAt: null },
        select: { userId: true },
        orderBy: { id: 'asc' },
      });
      if (!owner) throw new Error(`у объекта ${objectId} нет владельца (CUSTOMER)`);

      const base = path.basename(row.fileName).replace(/\.[a-z0-9]+$/i, '');
      const uuid = UUID_RE.test(base) ? base : crypto.randomUUID();
      const storageKey = `accounts/${owner.userId}/objects/${objectId}/${uuid}.${extOf(row.fileName)}`;
      const thumbKey = row.thumbName
        ? `accounts/${owner.userId}/objects/${objectId}/${uuid}-thumb.${extOf(row.thumbName)}`
        : null;

      const full = readLocal(row.fileName);
      const thumb = row.thumbName ? readLocal(row.thumbName) : null;
      if (full.size !== row.sizeBytes) {
        throw new Error(
          `размер на диске ${full.size} ≠ sizeBytes в БД ${row.sizeBytes}`,
        );
      }
      stats.bytes += full.size + (thumb ? thumb.size : 0);

      if (DRY_RUN) {
        console.log(
          `  #${row.id}: ${row.fileName} → ${storageKey}` +
            (thumbKey ? ` (+ миниатюра)` : ''),
        );
        stats.moved += 1;
        continue;
      }

      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: storageKey,
          Body: full.data,
          ContentLength: full.size,
          ContentType: contentType(storageKey),
          Metadata: { sha256: full.sha256 },
        }),
      );
      if (thumb && thumbKey) {
        await client.send(
          new PutObjectCommand({
            Bucket: cfg.bucket,
            Key: thumbKey,
            Body: thumb.data,
            ContentLength: thumb.size,
            ContentType: contentType(thumbKey),
            Metadata: { sha256: thumb.sha256 },
          }),
        );
      }

      const checks = [[storageKey, full]];
      if (thumb && thumbKey) checks.push([thumbKey, thumb]);
      for (const [key, local] of checks) {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }),
        );
        const remoteSha = head.Metadata ? head.Metadata.sha256 : undefined;
        if (head.ContentLength !== local.size || remoteSha !== local.sha256) {
          throw new Error(
            `сверка не прошла для ${key}: размер ${head.ContentLength}/${local.size}, ` +
              `sha256 ${remoteSha}/${local.sha256}`,
          );
        }
      }

      await prisma.materialPhoto.update({
        where: { id: row.id },
        data: {
          storageKey,
          thumbKey,
          thumbBytes: thumb ? thumb.size : null,
        },
      });
      stats.moved += 1;
      console.log(`  ✓ #${row.id} → ${storageKey}`);

      if (PRUNE) {
        fs.unlinkSync(path.join(photoDir, row.fileName));
        if (row.thumbName) fs.unlinkSync(path.join(photoDir, row.thumbName));
        stats.pruned += 1;
      }
    } catch (error) {
      stats.failed += 1;
      errors.push(`#${row.id} ${row.fileName}: ${error.message}`);
      console.error(`  ✗ #${row.id}: ${error.message}`);
    }
  }

  await prisma.$disconnect();

  console.log(
    `\nитого: перенесено ${stats.moved}, ошибок ${stats.failed}, ` +
      `объём ${(stats.bytes / 1024 / 1024).toFixed(2)} МБ, ` +
      `удалено копий ${stats.pruned}` +
      `${DRY_RUN ? ' (dry-run, ничего не записано)' : ''}`,
  );
  if (errors.length) {
    console.error('ошибки:\n' + errors.map((e) => '  ' + e).join('\n'));
    process.exitCode = 1;
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
