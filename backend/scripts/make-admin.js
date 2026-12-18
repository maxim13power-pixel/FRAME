// backend/scripts/make-admin.js
// ⭐ №457: назначить глобального администратора FRAME по email.
//   node scripts/make-admin.js user@example.com
//   npm run admin:grant -- user@example.com
// Роль ADMIN открывает /admin (сводка, пользователи, ручная выдача тарифа).
// Скрипт идемпотентен: повторный запуск для того же email — без ошибок.
const fs = require('fs');
const path = require('path');

const BACKEND = path.resolve(__dirname, '..');
// На стенде/в контейнере backend/.env нет — DATABASE_URL приходит из окружения.
if (!process.env.DATABASE_URL) {
  const envPath = path.join(BACKEND, '.env');
  if (fs.existsSync(envPath)) {
    const env = fs.readFileSync(envPath, 'utf8');
    const match = env.match(/DATABASE_URL\s*=\s*"?([^"\r\n]+)/);
    if (match) process.env.DATABASE_URL = match[1].trim();
  }
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL не задан (ни в окружении, ни в backend/.env)');
  process.exit(2);
}

const emailArg = (process.argv[2] || '').trim();
if (!emailArg || !emailArg.includes('@')) {
  console.error('Укажите email: node scripts/make-admin.js user@example.com');
  process.exit(2);
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

(async () => {
  const user = await prisma.user.findFirst({
    where: { email: { equals: emailArg, mode: 'insensitive' } },
    select: { id: true, email: true, fullName: true, role: true },
  });
  if (!user) {
    console.error('❌ пользователь с email %s не найден', emailArg);
    process.exit(1);
  }
  if (user.role === 'ADMIN') {
    console.log('✓ %s (id %d) уже администратор', user.email, user.id);
    return;
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { role: 'ADMIN' },
    select: { id: true, email: true, fullName: true, role: true },
  });
  console.log(
    '✓ назначен администратор: %s (id %d, %s) — роль %s → %s',
    updated.email,
    updated.id,
    updated.fullName,
    user.role,
    updated.role,
  );
  console.log('  Войти в приложение заново не обязательно: администратор проверяется по БД.');
})().catch(async (e) => {
  console.error('❌ не удалось назначить администратора:', e.message);
  await prisma.$disconnect();
  process.exit(1);
}).finally(async () => {
  await prisma.$disconnect().catch(() => undefined);
});
