// backend/scripts/backup-remote.js
// ⭐ №458: внесерверная копия бэкапа в S3 (offsite) под префиксом backups/.
// Раскладка: backups/<YYYY-MM-DD_HH-mm>/<дамп, фото, sha256> + manifest.json.
// После загрузки каждый файл проверяется HeadObject (размер), старые запуски
// удаляются по keep (по умолчанию 14). Бакет тот же, что для фото (приватный),
// но префикс backups/ не пересекается с accounts/ (sweep и фото-бэкап его не трогают).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REQUIRED = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'];

/** Подхватить S3_/BACKUP_/STORAGE_BACKEND из backend/.env (переменные окружения приоритетнее). */
function loadEnvFile(envPath = path.join(__dirname, '..', '.env')) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(
      /^\s*(S3_[A-Z0-9_]+|BACKUP_[A-Z0-9_]+|STORAGE_BACKEND)\s*=\s*"?([^"\r\n]*)"?\s*$/,
    );
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

function resolveRemoteConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !(env[name] || '').trim());
  if (missing.length > 0) {
    throw new Error(`не заданы переменные ${missing.join(', ')}`);
  }
  const rawPrefix = (env.BACKUP_S3_PREFIX || 'backups/').trim().replace(/^\/+/, '');
  const prefix = rawPrefix.endsWith('/') ? rawPrefix : `${rawPrefix}/`;
  return {
    endpoint: env.S3_ENDPOINT.trim(),
    region: (env.S3_REGION || '').trim() || 'ru-1',
    bucket: (env.BACKUP_S3_BUCKET || env.S3_BUCKET).trim(),
    accessKeyId: env.S3_ACCESS_KEY.trim(),
    secretAccessKey: env.S3_SECRET_KEY.trim(),
    prefix,
  };
}

function createS3Client(config) {
  const { S3Client } = require('@aws-sdk/client-s3');
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // ⭐ №458: не добавляем aws-chunked/CRC-заголовки к потоковой загрузке —
    // совместимость с S3-провайдерами (Timeweb) и точный Content-Length.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  });
}

/** Какие папки запусков удалить: новые keep остаются, остальные — в remove. */
function pickRunsToDelete(runPrefixes, keep) {
  const n = Number(keep);
  const keepN = Number.isFinite(n) && n >= 1 ? Math.trunc(n) : 14;
  const sorted = [...new Set(runPrefixes)].sort().reverse();
  return { kept: sorted.slice(0, keepN), remove: sorted.slice(keepN) };
}

function contentType(name) {
  if (name.endsWith('.json')) return 'application/json';
  if (name.endsWith('.sha256')) return 'text/plain; charset=utf-8';
  if (name.endsWith('.tar.gz')) return 'application/gzip';
  return 'application/octet-stream';
}

const sha256OfFile = (filePath) =>
  crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

/**
 * Загружает набор файлов одного запуска в S3 и чистит старые запуски.
 * files: [{ localPath, name, sha256? }] — name это имя объекта в папке запуска.
 */
async function uploadBackupSet({ config, stamp, files, manifest, keep, client, log = () => {} }) {
  const {
    DeleteObjectsCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
  } = require('@aws-sdk/client-s3');
  const s3 = client || createS3Client(config);
  const runPrefix = `${config.prefix}${stamp}/`;
  const uploaded = [];

  for (const file of files) {
    const size = fs.statSync(file.localPath).size;
    const sha256 = file.sha256 || sha256OfFile(file.localPath);
    const key = `${runPrefix}${file.name}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: fs.createReadStream(file.localPath),
        ContentLength: size,
        ContentType: contentType(file.name),
        Metadata: { sha256 },
      }),
    );
    const head = await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    if (Number(head.ContentLength) !== size) {
      throw new Error(`размер ${key} после загрузки ${head.ContentLength}, локально ${size}`);
    }
    uploaded.push({ key, name: file.name, size, sha256 });
    log(`S3: загружен ${key} (${size} Б)`);
  }

  const manifestBody = JSON.stringify(
    {
      ...manifest,
      stamp,
      bucket: config.bucket,
      prefix: runPrefix,
      files: uploaded.map(({ name, size, sha256 }) => ({ name, size, sha256 })),
    },
    null,
    2,
  );
  const manifestKey = `${runPrefix}manifest.json`;
  const manifestSize = Buffer.byteLength(manifestBody);
  await s3.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: manifestKey,
      Body: manifestBody,
      ContentLength: manifestSize,
      ContentType: 'application/json',
    }),
  );
  const manifestHead = await s3.send(
    new HeadObjectCommand({ Bucket: config.bucket, Key: manifestKey }),
  );
  if (Number(manifestHead.ContentLength) !== manifestSize) {
    throw new Error(`размер ${manifestKey} после загрузки не совпал`);
  }
  uploaded.push({ key: manifestKey, name: 'manifest.json', size: manifestSize });

  // Ротация старых запусков в S3 (папки backups/<stamp>/).
  const runs = [];
  let token;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: config.bucket,
        Prefix: config.prefix,
        Delimiter: '/',
        ContinuationToken: token,
      }),
    );
    for (const cp of page.CommonPrefixes || []) if (cp.Prefix) runs.push(cp.Prefix);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  const { kept, remove } = pickRunsToDelete(runs, keep);
  let deletedObjects = 0;
  for (const oldPrefix of remove) {
    const keys = [];
    let t;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({ Bucket: config.bucket, Prefix: oldPrefix, ContinuationToken: t }),
      );
      for (const o of page.Contents || []) if (o.Key) keys.push(o.Key);
      t = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (t);
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: config.bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      deletedObjects += batch.length;
    }
    log(`S3-ротация: удалён старый запуск ${oldPrefix} (${keys.length} объектов)`);
  }

  return {
    bucket: config.bucket,
    runPrefix,
    manifestKey,
    files: uploaded,
    keptRuns: kept.length,
    deletedRuns: remove.length,
    deletedObjects,
  };
}

module.exports = {
  loadEnvFile,
  resolveRemoteConfig,
  createS3Client,
  pickRunsToDelete,
  uploadBackupSet,
};

