// backend/scripts/s3-versioning.js
// ⭐ №458: версионирование бакета Timeweb S3 (панель иногда не отдаёт статус —
// управляем напрямую через S3 API).
//
//   node scripts/s3-versioning.js status   # текущий статус (GetBucketVersioning)
//   node scripts/s3-versioning.js enable   # включить (PutBucketVersioning Status=Enabled)
//   node scripts/s3-versioning.js test     # загрузка → перезапись → удаление → восстановление v1
//   node scripts/s3-versioning.js cleanup [prefix]  # удалить все версии под префиксом (по умолчанию _selftest/)
//   node scripts/s3-versioning.js lifecycle [status]        # правила жизненного цикла (старые версии)
//   node scripts/s3-versioning.js lifecycle set [days]      # удалять нетекущие версии старше N дней (30)
//   node scripts/s3-versioning.js lifecycle clear           # убрать правило lifecycle
//
// Включённое версионирование в Timeweb отключить нельзя (можно только приостановить).
const { resolveRemoteConfig, createS3Client, loadEnvFile } = require('./backup-remote');
loadEnvFile();

const argv = process.argv.slice(2);
const command = (argv[0] || 'status').toLowerCase();
const {
  CopyObjectCommand,
  DeleteBucketLifecycleCommand,
  DeleteObjectsCommand,
  DeleteObjectCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');

const config = resolveRemoteConfig();
const bucket = config.bucket;
const client = createS3Client(config);

const getVersioning = async () => {
  const res = await client.send(new GetBucketVersioningCommand({ Bucket: bucket }));
  return res.Status || 'Disabled';
};

async function bodyToString(body) {
  if (!body) return '';
  if (typeof body.transformToString === 'function') return body.transformToString();
  return Buffer.from(await body.transformToByteArray()).toString('utf8');
}

async function listVersions(prefix) {
  const versions = [];
  const markers = [];
  let keyMarker;
  let versionIdMarker;
  do {
    const page = await client.send(
      new ListObjectVersionsCommand({
        Bucket: bucket,
        Prefix: prefix,
        KeyMarker: keyMarker,
        VersionIdMarker: versionIdMarker,
      }),
    );
    for (const v of page.Versions || []) versions.push(v);
    for (const m of page.DeleteMarkers || []) markers.push(m);
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionIdMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker || versionIdMarker);
  return { versions, markers };
}

async function deleteAllVersions(prefix) {
  const { versions, markers } = await listVersions(prefix);
  const objects = [
    ...versions.map((v) => ({ Key: v.Key, VersionId: v.VersionId })),
    ...markers.map((m) => ({ Key: m.Key, VersionId: m.VersionId })),
  ];
  for (let i = 0; i < objects.length; i += 1000) {
    const batch = objects.slice(i, i + 1000);
    await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: batch, Quiet: true },
      }),
    );
  }
  return { deleted: objects.length, versions: versions.length, markers: markers.length };
}

async function status() {
  const value = await getVersioning();
  console.log(`бакет ${bucket}: версионирование ${value === 'Enabled' ? 'включено' : value}`);
  return value;
}

async function enable() {
  const before = await getVersioning();
  if (before === 'Enabled') {
    console.log(`бакет ${bucket}: версионирование уже включено`);
    return;
  }
  console.log(`бакет ${bucket}: было ${before}, включаем…`);
  await client.send(
    new PutBucketVersioningCommand({
      Bucket: bucket,
      VersioningConfiguration: { Status: 'Enabled' },
    }),
  );
  const after = await status();
  if (after !== 'Enabled') throw new Error(`после включения статус ${after}`);
}

async function test() {
  const current = await getVersioning();
  if (current !== 'Enabled') {
    throw new Error(`версионирование выключено (${current}) — сначала выполните enable`);
  }
  const key = '_selftest/versioning-check.txt';
  console.log(`тест версионирования: s3://${bucket}/${key}`);
  try {
    const put1 = await client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: 'v1', ContentType: 'text/plain' }),
    );
    const put2 = await client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: 'v2', ContentType: 'text/plain' }),
    );
    const v1 = put1.VersionId;
    const v2 = put2.VersionId;
    if (!v1 || !v2) throw new Error('PutObject не вернул VersionId — версионирование не работает');
    if (v1 === v2) throw new Error('VersionId совпали у двух загрузок');
    const listed = await listVersions(key);
    const ids = listed.versions.map((v) => v.VersionId);
    if (!ids.includes(v1) || !ids.includes(v2)) {
      throw new Error(`в списке версий нет v1/v2: ${ids.join(', ')}`);
    }
    console.log(`  загрузка/перезапись: версий ${listed.versions.length} (v1=${v1}, v2=${v2})`);

    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    let afterDelete = null;
    try {
      const got = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      afterDelete = await bodyToString(got.Body);
    } catch (e) {
      if (!['NoSuchKey', '404', 'NotFound'].includes(e.name)) throw e;
    }
    if (afterDelete !== null) throw new Error(`после удаления объект ещё читается: ${afterDelete}`);
    console.log('  удаление: маркер удаления создан, текущей версии нет');

    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    await client.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: key,
        CopySource: `${bucket}/${encodedKey}?versionId=${encodeURIComponent(v1)}`,
      }),
    );
    const restored = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const restoredText = await bodyToString(restored.Body);
    if (restoredText !== 'v1') throw new Error(`восстановлена не v1, а «${restoredText}»`);
    console.log('  восстановление: версия v1 снова текущая ✓');
  } finally {
    const cleaned = await deleteAllVersions(key);
    console.log(`  очистка тестового ключа: удалено версий/маркеров ${cleaned.deleted}`);
  }
}

async function lifecycleStatus() {
  try {
    const res = await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
    const rules = res.Rules || [];
    if (rules.length === 0) {
      console.log(`бакет ${bucket}: lifecycle-правил нет`);
      return;
    }
    console.log(`бакет ${bucket}: lifecycle-правил ${rules.length}`);
    for (const rule of rules) {
      console.log(
        `  ${rule.ID || '-'}: ${rule.Status || '-'}, ` +
          `NoncurrentDays=${rule.NoncurrentVersionExpiration?.NoncurrentDays ?? '-'}, ` +
          `filter=${JSON.stringify(rule.Filter ?? rule.Prefix ?? {})}`,
      );
    }
  } catch (e) {
    if (e.name === 'NoSuchLifecycleConfiguration') {
      console.log(`бакет ${bucket}: lifecycle не настроен`);
      return;
    }
    throw e;
  }
}

async function lifecycleSet(daysRaw) {
  const days = Number(daysRaw || 30);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error('срок lifecycle: целое число дней 1…3650');
  }
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: 'frame-noncurrent-versions',
            Status: 'Enabled',
            Filter: {},
            NoncurrentVersionExpiration: { NoncurrentDays: days },
          },
        ],
      },
    }),
  );
  console.log(`бакет ${bucket}: lifecycle включён — нетекущие версии удаляются через ${days} дн.`);
  await lifecycleStatus();
}

async function lifecycleClear() {
  await client.send(new DeleteBucketLifecycleCommand({ Bucket: bucket }));
  console.log(`бакет ${bucket}: lifecycle-правила удалены`);
}

(async () => {
  if (command === 'status') await status();
  else if (command === 'enable') await enable();
  else if (command === 'test') await test();
  else if (command === 'cleanup') {
    const prefix = argv[1] || '_selftest/';
    const res = await deleteAllVersions(prefix);
    console.log(
      `очистка ${prefix}: удалено ${res.deleted} (версий ${res.versions}, маркеров ${res.markers})`,
    );
  } else if (command === 'lifecycle') {
    const sub = (argv[1] || 'status').toLowerCase();
    if (sub === 'status') await lifecycleStatus();
    else if (sub === 'set') await lifecycleSet(argv[2]);
    else if (sub === 'clear') await lifecycleClear();
    else throw new Error(`неизвестная команда lifecycle ${sub} (status|set|clear)`);
  } else {
    throw new Error(`неизвестная команда ${command} (status|enable|test|cleanup|lifecycle)`);
  }
})().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});

