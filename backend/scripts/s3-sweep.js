// backend/scripts/s3-sweep.js
// ⭐ №410: сверка бакета с БД.
//  • объект в S3 без строки в БД (старше N часов) → сирота; удаляется только с --prune;
//  • storageKey/thumbKey в БД, которого нет в бакете → потеря файла (exit 1 всегда).
// Сироты появляются при cascade-удалении материала/проекта/объекта (файлы в S3
// остаются) и при сбое удаления — поэтому sweep нужен регулярно.
//
//   node scripts/s3-sweep.js [--older-than-hours 24] [--prune]
const fs = require('fs');
const path = require('path');
const {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} = require('@aws-sdk/client-s3');

const BACKEND = path.resolve(__dirname, '..');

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
const argValue = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const PRUNE = argv.includes('--prune');
// ⭐ №410: `--older-than-hours 0` должен означать «без порога», а `0 || 24` давал 24.
const hoursRaw = argValue('--older-than-hours', '24');
const hoursParsed = Number(hoursRaw);
const HOURS =
  Number.isFinite(hoursParsed) && hoursParsed >= 0 ? hoursParsed : 24;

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

  const photos = await prisma.materialPhoto.findMany({
    where: { OR: [{ storageKey: { not: null } }, { thumbKey: { not: null } }] },
    select: { id: true, storageKey: true, thumbKey: true },
  });
  const known = new Set();
  for (const p of photos) {
    if (p.storageKey) known.add(p.storageKey);
    if (p.thumbKey) known.add(p.thumbKey);
  }

  const objects = [];
  let token;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: cfg.bucket,
        Prefix: 'accounts/',
        ContinuationToken: token,
      }),
    );
    for (const o of page.Contents || []) {
      if (o.Key) objects.push({ key: o.Key, size: o.Size || 0, lastModified: o.LastModified });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  const cutoff = Date.now() - HOURS * 60 * 60 * 1000;
  const inBucket = new Set(objects.map((o) => o.key));
  const orphans = objects.filter(
    (o) => !known.has(o.key) && o.lastModified && o.lastModified.getTime() < cutoff,
  );
  const missing = [...known].filter((key) => !inBucket.has(key));

  const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2);
  console.log(
    `бакет=${cfg.bucket}: объектов ${objects.length}, в БД ключей ${known.size}, ` +
      `порог сироты ${HOURS} ч`,
  );
  console.log(
    `сирот: ${orphans.length} (${mb(orphans.reduce((s, o) => s + o.size, 0))} МБ); ` +
      `потерянных файлов (есть в БД, нет в бакете): ${missing.length}`,
  );
  for (const o of orphans.slice(0, 50)) console.log(`  сирота: ${o.key}`);
  for (const key of missing.slice(0, 50)) console.log(`  НЕТ В БАКЕТЕ: ${key}`);

  if (PRUNE && orphans.length) {
    for (let i = 0; i < orphans.length; i += 1000) {
      const batch = orphans.slice(i, i + 1000);
      await client.send(
        new DeleteObjectsCommand({
          Bucket: cfg.bucket,
          Delete: { Objects: batch.map((o) => ({ Key: o.key })), Quiet: true },
        }),
      );
    }
    console.log(`удалено сирот: ${orphans.length}`);
  } else if (orphans.length) {
    console.log('ничего не удалено (для удаления запустите с --prune)');
  }

  await prisma.$disconnect();

  if (missing.length) {
    console.error(
      `ВНИМАНИЕ: ${missing.length} файлов есть в БД, но отсутствуют в бакете — это потеря данных`,
    );
    process.exitCode = 1;
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
