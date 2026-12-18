// backend/scripts/db-backup.js
// ⭐ №395: резервная копия данных FRAME — база (pg_dump -Fc) + фотофиксации (tar.gz).
//
// Запуск:  npm --prefix backend run db:backup
//          node scripts/db-backup.js --out D:\backups --keep 14 [--no-files] [--s3] [--upload]
//          node scripts/db-backup.js --s3 --upload --keep-remote 14   # + внесерверная копия в S3 (№458)
//
// Фото: по умолчанию с диска (PHOTO_STORAGE_DIR); с --s3 (или при STORAGE_BACKEND=s3)
// выгружаются объекты бакета accounts/* + manifest.json (⭐ №416).
//
// Что делает:
//   1) pg_dump -Fc (сжатый, восстанавливается pg_restore, можно выборочно);
//   2) проверяет формат (магия PGDMP), читаемость архива (pg_restore -l) и считает sha256;
//   3) фото: фотофиксации лежат НЕ в базе, а на диске (PHOTO_STORAGE_DIR или
//      backend/uploads/photos) — пакует их в tar.gz и тоже считает sha256;
//   4) пишет строки в backups/backup.log;
//   5) ротация: оставляет N последних копий (--keep, по умолчанию 14).
//
// Куда класть копии: по умолчанию <repo>/backups (в git не попадает). Для прода путь задаётся
// через --out или BACKUP_DIR; offsite-копия (объектное хранилище) — отдельный шаг, см.
// docs/BACKUP.md. ВАЖНО: на сервере PHOTO_STORAGE_DIR должен смотреть в постоянный том,
// иначе фото исчезнут при передеплое (в бэкап попадут только те, что есть сейчас).


const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const {
  readDatabaseUrl,
  parseDatabaseUrl,
  dockerContainerName,
  runToolToFile,
  runToolFromFile,
  sha256,
  looksLikeDump,
  humanSize,
  log,
  fail,
} = require('./db-cli');
const { resolveRemoteConfig, uploadBackupSet } = require('./backup-remote'); // ⭐ №458

const repoRoot = path.join(__dirname, '..', '..');

const argValue = (name, fallback) => {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return fallback;
  const value = process.argv[idx + 1];
  if (!value || value.startsWith('--')) fail(`после ${name} нужно значение`);
  return value;
};

const outDir = path.resolve(argValue('--out', process.env.BACKUP_DIR || path.join(repoRoot, 'backups')));
const keep = Number(argValue('--keep', process.env.BACKUP_KEEP || '14'));
const withFiles = !process.argv.includes('--no-files');

// ⭐ №416: фото могут жить в S3 (STORAGE_BACKEND=s3) — тогда диск пуст и старый архив
// бесполезен. Режим: явный --s3 или автоопределение по STORAGE_BACKEND.
const loadS3Env = () => {
  if (process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY) return;
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(
      /^\s*(S3_[A-Z0-9_]+|BACKUP_[A-Z0-9_]+|STORAGE_BACKEND)\s*=\s*"?([^"\r\n]*)"?\s*$/,
    );
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
};
loadS3Env();
const useS3 =
  process.argv.includes('--s3') ||
  (process.env.STORAGE_BACKEND || '').trim().toLowerCase() === 's3';

// ⭐ №458: внесерверная копия (offsite) в S3 — флаг --upload или BACKUP_UPLOAD=1.
const upload =
  process.argv.includes('--upload') ||
  /^(1|true|yes|s3|on)$/i.test((process.env.BACKUP_UPLOAD || '').trim());
const keepRemote = Number(
  argValue('--keep-remote', process.env.BACKUP_KEEP_REMOTE || String(keep || 14)),
);

// ⭐ №395: фотофиксации лежат на диске, а не в базе — их тоже надо сохранять.
const backendDir = path.join(__dirname, '..');
const photosDir = path.resolve(
  process.env.PHOTO_STORAGE_DIR || path.join(backendDir, 'uploads', 'photos'),
);

/** Проверка архива фото: `tar -tzf` читает оглавление (битый архив сразу видно). */
const verifyPhotosArchive = (file) =>
  new Promise((resolve, reject) => {
    const child = spawn('tar', ['-tzf', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`проверка архива фото: ${stderr.slice(0, 500)}`));
      else resolve(stdout.split(/\r?\n/).filter(Boolean).length);
    });
  });
const archivePhotos = (targetFile) =>
  new Promise((resolve, reject) => {
    const child = spawn('tar', ['-czf', targetFile, '-C', backendDir, 'uploads'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => reject(new Error(`tar не запустился: ${error.message}`)));
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`tar завершился с кодом ${code}: ${stderr.slice(0, 500)}`));
      else resolve();
    });
  });

/** tar из произвольного каталога (для выгрузки бакета). */
const archiveDir = (dir, targetFile) =>
  new Promise((resolve, reject) => {
    const child = spawn('tar', ['-czf', targetFile, '-C', dir, '.'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => reject(new Error(`tar не запустился: ${error.message}`)));
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`tar завершился с кодом ${code}: ${stderr.slice(0, 500)}`));
      else resolve();
    });
  });

/**
 * ⭐ №416: выгрузка фото из S3 в tar.gz. Для каждого объекта проверяем, что скачанный
 * размер совпадает с размером в листинге, и пишем manifest.json (key → size/etag),
 * чтобы бэкап был самодостаточным и проверяемым.
 */
const archiveS3Photos = async (targetFile) => {
  const required = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'];
  const missing = required.filter((name) => !(process.env[name] || '').trim());
  if (missing.length > 0) fail(`S3-бэкап: не заданы переменные ${missing.join(', ')}`);

  const {
    GetObjectCommand,
    ListObjectsV2Command,
    S3Client,
  } = require('@aws-sdk/client-s3');
  const bucket = process.env.S3_BUCKET.trim();
  const client = new S3Client({
    endpoint: process.env.S3_ENDPOINT.trim(),
    region: (process.env.S3_REGION || '').trim() || 'ru-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY.trim(),
      secretAccessKey: process.env.S3_SECRET_KEY.trim(),
    },
    maxAttempts: 3,
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-s3-backup-'));
  const objects = [];
  let bytes = 0;
  try {
    let token;
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: 'accounts/',
          ContinuationToken: token,
        }),
      );
      for (const item of page.Contents || []) {
        if (!item.Key) continue;
        const res = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: item.Key }),
        );
        const body = res.Body;
        if (!body || typeof body.transformToByteArray !== 'function') {
          fail(`S3: пустой ответ при чтении ${item.Key}`);
        }
        const buf = Buffer.from(await body.transformToByteArray());
        if (typeof item.Size === 'number' && item.Size !== buf.length) {
          fail(`S3: размер ${item.Key} в листинге ${item.Size}, скачано ${buf.length}`);
        }
        const dest = path.join(tmpDir, item.Key);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        objects.push({ key: item.Key, size: buf.length, etag: item.ETag || null });
        bytes += buf.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);

    if (objects.length === 0) {
      fail('S3-бэкап: в бакете нет объектов по префиксу accounts/ — проверьте S3_BUCKET');
    }

    fs.writeFileSync(
      path.join(tmpDir, 'manifest.json'),
      JSON.stringify(
        { createdAt: new Date().toISOString(), bucket, objects },
        null,
        2,
      ),
      'utf8',
    );
    await archiveDir(tmpDir, targetFile);
    return { objects: objects.length, bytes, bucket };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
};


const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
};

const rotate = () => {
  const families = [
    (name) => name.endsWith('.dump'),
    (name) => /^photos-.*\.tar\.gz$/.test(name),
  ];
  let total = 0;
  let removed = 0;
  for (const isFamily of families) {
    const files = fs
      .readdirSync(outDir)
      .filter(isFamily)
      .map((name) => ({ name, time: fs.statSync(path.join(outDir, name)).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    total += files.length;
    for (const file of files.slice(keep)) {
      fs.unlinkSync(path.join(outDir, file.name));
      const sidecar = path.join(outDir, `${file.name}.sha256`);
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
      log('ротация: удалён старый файл', file.name);
      removed += 1;
    }
  }
  return { total, removed };
};

(async () => {
  const url = readDatabaseUrl();
  const conn = parseDatabaseUrl(url);
  const container = dockerContainerName();
  fs.mkdirSync(outDir, { recursive: true });

  const stampValue = stamp();
  const filePath = path.join(outDir, `${conn.database}-${stampValue}.dump`);
  log(`база: ${conn.database} (${container ? `docker: ${container}` : 'локальные утилиты pg'})`);
  log(`файл: ${filePath}`);

  const started = Date.now();
  await runToolToFile('pg_dump', ['-U', conn.user, '-d', conn.database, '-Fc'], filePath, conn, container);
  const dumpMs = Date.now() - started;

  if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1024) {
    fail('дамп не создан или подозрительно мал — проверьте доступ к базе');
  }
  if (!looksLikeDump(filePath)) fail('файл не похож на custom-дамп PostgreSQL (нет сигнатуры PGDMP)');

  // Полная проверка читаемости архива: pg_restore -l разбирает оглавление дампа.
  const listStarted = Date.now();
  const { stdout: toc } = await runToolFromFile('pg_restore', ['-l'], filePath, conn, container);
  const entries = toc.split(/\r?\n/).filter((line) => line && !line.startsWith(';')).length;
  const listMs = Date.now() - listStarted;
  if (entries < 10) fail(`в архиве всего ${entries} записей — дамп подозрительный`);

  const hash = sha256(filePath);
  fs.writeFileSync(`${filePath}.sha256`, `${hash}  ${path.basename(filePath)}\n`, 'utf8');
  const size = fs.statSync(filePath).size;

  // ⭐ №395: фотофиксации — отдельный архив (в базе только метаданные/ключи).
  let photosInfo = null;
  if (withFiles && useS3) {
    // ⭐ №416: фото в бакете — выгружаем объекты accounts/* и сверяем количество.
    const photosFile = path.join(outDir, `photos-${stampValue}.tar.gz`);
    const photosStarted = Date.now();
    const s3 = await archiveS3Photos(photosFile);
    const photosMs = Date.now() - photosStarted;
    const fileEntries = await verifyPhotosArchive(photosFile);
    if (fileEntries < s3.objects) {
      fail(
        `архив S3: записей ${fileEntries}, а объектов в бакете ${s3.objects} — архив неполный`,
      );
    }
    const photosHash = sha256(photosFile);
    fs.writeFileSync(`${photosFile}.sha256`, `${photosHash}  ${path.basename(photosFile)}\n`, 'utf8');
    const photosSize = fs.statSync(photosFile).size;
    photosInfo = {
      mode: 's3',
      bucket: s3.bucket,
      objects: s3.objects,
      bytes: s3.bytes,
      file: path.basename(photosFile),
      size: photosSize,
      ms: photosMs,
      sha256: photosHash,
      entries: fileEntries,
    };
    log(
      `фото (S3 ${s3.bucket}): ${humanSize(photosSize)} за ${photosMs} мс, объектов ${s3.objects} ` +
        `(${humanSize(s3.bytes)}), записей в архиве ${fileEntries}`,
    );
  } else if (withFiles) {
    if (!fs.existsSync(photosDir)) {
      log(`фото: каталог ${photosDir} не найден — пропускаем (--no-files отключает шаг)`);
    } else {
      const photosFile = path.join(outDir, `photos-${stampValue}.tar.gz`);
      const photosStarted = Date.now();
      await archivePhotos(photosFile);
      const photosMs = Date.now() - photosStarted;
      const fileEntries = await verifyPhotosArchive(photosFile);
      if (fileEntries === 0) fail('архив фото пустой — проверьте PHOTO_STORAGE_DIR');
      const photosHash = sha256(photosFile);
      fs.writeFileSync(`${photosFile}.sha256`, `${photosHash}  ${path.basename(photosFile)}\n`, 'utf8');
      const photosSize = fs.statSync(photosFile).size;
      photosInfo = {
        mode: 'disk',
        file: path.basename(photosFile),
        size: photosSize,
        ms: photosMs,
        sha256: photosHash,
        entries: fileEntries,
      };
      log(`фото: ${humanSize(photosSize)} за ${photosMs} мс, файлов в архиве ${fileEntries}`);
    }
  }

  const { total, removed } = rotate();

  // ⭐ №458: внесерверная копия (S3, префикс backups/): дамп + фото + sha256 + manifest.
  let remoteInfo = null;
  if (upload) {
    const config = resolveRemoteConfig();
    const remoteFiles = [
      { localPath: filePath, name: path.basename(filePath), sha256: hash },
      { localPath: `${filePath}.sha256`, name: `${path.basename(filePath)}.sha256` },
    ];
    if (photosInfo) {
      const photosPath = path.join(outDir, photosInfo.file);
      remoteFiles.push(
        { localPath: photosPath, name: photosInfo.file, sha256: photosInfo.sha256 },
        { localPath: `${photosPath}.sha256`, name: `${photosInfo.file}.sha256` },
      );
    }
    log(`внесерверная копия: S3 ${config.bucket}, ${config.prefix}${stampValue}/`);
    remoteInfo = await uploadBackupSet({
      config,
      stamp: stampValue,
      files: remoteFiles,
      manifest: {
        createdAt: new Date().toISOString(),
        database: conn.database,
        dump: { file: path.basename(filePath), size, entries, sha256: hash, dumpMs, listMs },
        photos: photosInfo,
      },
      keep: keepRemote,
      log,
    });
    log(
      `внесерверная копия: ${remoteInfo.runPrefix} — файлов ${remoteInfo.files.length}, ` +
        `старых запусков удалено ${remoteInfo.deletedRuns} (объектов ${remoteInfo.deletedObjects}), ` +
        `всего копий в S3: ${remoteInfo.keptRuns}`,
    );
  }

  const summary = {
    file: path.basename(filePath),
    size,
    entries,
    dumpMs,
    listMs,
    sha256: hash,
    photos: photosInfo,
    remote: remoteInfo,
    kept: total - removed,
    removed,
  };
  log(`готово: ${humanSize(size)}, записей в архиве ${entries}`);
  log(`время: дамп ${dumpMs} мс, проверка архива ${listMs} мс`);
  log(`sha256: ${hash}`);
  log(`копий в папке: ${summary.kept} (удалено старых: ${removed})`);

  fs.appendFileSync(
    path.join(outDir, 'backup.log'),
    `${new Date().toISOString()}\t${summary.file}\t${size}\t${entries}\t${dumpMs}ms\t${hash}` +
      `\t${photosInfo ? photosInfo.file : '-'}\t${photosInfo ? photosInfo.size : 0}` +
      `\t${photosInfo ? photosInfo.mode : '-'}` +
      `\t${photosInfo && photosInfo.objects ? photosInfo.objects : '-'}` +
      `\t${remoteInfo ? remoteInfo.runPrefix : '-'}` +
      `\t${remoteInfo ? remoteInfo.files.length : 0}\n`,
    'utf8',
  );
})().catch((error) => fail(error.message));
