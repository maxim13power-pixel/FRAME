# FRAME на Amvera — ранбук переезда (№209, вариант B)

Дата: 29.10.2026. Заменяет Railway (`railway.json` оставлен как исторический артефакт).

## Архитектура

```
                 ┌── frame-app.ru        (проект Amvera «frontend», node/npm, server.mjs: dist + 301 www→apex)
Пользователь ────┤
                 └── api.frame-app.ru    (проект Amvera «backend»,  окружение node/npm, NestJS :3000)
                                                │  внутренняя сеть Amvera (run-<be>, без шифрования)
                                                ▼
                                         PostgreSQL (managed, cnpg-<pg>-rw)
```

Amvera ищет `amvera.yaml` только в **корне** репозитория, поэтому монорепозиторий уезжает
двумя независимыми репозиториями через `git subtree`:

```powershell
git remote add amvera-be https://git.amvera.ru/<login>/<be-slug>
git remote add amvera-fe https://git.amvera.ru/<login>/<fe-slug>
.\scripts\deploy-amvera.ps1        # или -App be / -App fe
```

Конфиги: `backend/amvera.yaml` (node/npm: `prisma generate && npm run build`, запуск
`prisma migrate deploy && node dist/main`, `containerPort: 3000`), `frontend/amvera.yaml`
(node/npm: `npm run build`, запуск `node server.mjs`, `containerPort: 3000` / `servicePort: 80`).
С 25.12.2026 фронт — Node-приложение: `frontend/server.mjs` раздаёт `dist/` и делает 301
`www.frame-app.ru → https://frame-app.ru`; откат — вернуть статическую конфигурацию (коммит `a5fbe2b`).
Поддомены `api`/`www` используют CNAME Amvera нового поколения `edge.msk1.amvera.io` (Москва-1)
и TXT `_amvera.api`/`_amvera.www`; старый `edge.msk1.amvera.tech` заблокирован reg.ru.

> **Runbook по prerender (`frontend/scripts/prerender.mjs`):** статические `dist/index.html`,
> `dist/terms/index.html`, `dist/privacy/index.html` фиксируют тексты, H1, meta и JSON-LD **на момент
> сборки**. Меняем `content.ts`, `Terms.tsx`, `Privacy.tsx` или цены в `/billing/plans` → пересобираем и
> деплоим fe, иначе поисковики увидят старую версию. Тарифы на сборке берутся из публичного
> `https://api.frame-app.ru/billing/plans` с таймаутом 4 с; при недоступности API статические карточки
> тарифов не попадут (остальные тексты/мета/JSON-LD останутся), ошибка сборку не остановит. `app.html`
> с noindex — только fallback прочих GET-маршрутов; root/terms/privacy его не получают.

> ⚠️ Amvera: «На этапе сборки переменные окружения не доступны». Поэтому все `VITE_*`
> живут в `frontend/.env.production` (закоммичен), а не в панели. Секретов там нет —
> site key капчи публичен.

## Переменные окружения бэкенда (панель Amvera → «Переменные»)

| Переменная | Значение |
|---|---|
| `DATABASE_URL` | `postgresql://frame_user:PASS@<внутренний домен PG>:5432/frame_db?schema=public&sslmode=prefer` (домен — вкладка «Домены» СУБД / «Инфо») |
| `JWT_SECRET` | 64+ случайных символов (новый — все токены Railway станут невалидны) |
| `NODE_ENV` | **`production`** (иначе капча пропускается и может вернуться `devCode`) |
| `PORT` | **`3000`** (должен совпадать с `run.containerPort`) |
| `CORS_ORIGINS` | `https://frame-app.ru,https://www.frame-app.ru,https://<fe>.amvera.io` |
| `FRONTEND_URL` | `https://frame-app.ru` (ссылки сброса пароля) |
| `STORAGE_BACKEND` | `disk` на первом деплое (фото на диске теряются при пересборке — это и доказываем); `s3` — после переноса фото (№410) |
| `S3_ENDPOINT` | `https://s3.twcstorage.ru` (Timeweb; ключи — только в панели, не в git) |
| `S3_BUCKET` | имя приватного бакета |
| `S3_REGION` | `ru-1` (значение по умолчанию) |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | ключи бакета; без них `STORAGE_BACKEND=s3` падает на старте с понятным текстом |
| `SMARTCAPTCHA_SERVER_KEY` | серверный ключ Яндекс SmartCaptcha (без него prod-регистрация = 400) |
| `SMTP_HOST` | `smtp.yandex.ru` |
| `SMTP_PORT` | `465` (SSL) или `587` (STARTTLS) |
| `SMTP_USER` | полный ящик Яндекс 360, напр. `robot@frame-app.ru` |
| `SMTP_PASS` | «пароль приложения» из Яндекс ID (обычный пароль не подойдёт) |
| `SMTP_FROM` | тот же адрес, что `SMTP_USER` (иначе Яндекс отклонит письмо) |

Старые имена `BREVO_SMTP_*` / `BREVO_FROM_EMAIL` поддерживаются как алиас
(`src/auth/email.service.ts`), но на новых стендах используем `SMTP_*`.

### Почта: проверка доставки и DNS

1. **SMTP-пароль.** Если `npm --prefix backend run mail:check` отвечает
   `535 ... Invalid user or password`, пароль приложения Яндекса недействителен.
   Перевыпустить его в Яндекс ID → «Безопасность» → «Пароли приложений», затем обновить
   `SMTP_PASS` в локальном `backend/.env` **и** в панели Amvera (backend), перезапустить
   приложение. Обычный пароль аккаунта не подходит.
2. **DNS домена `frame-app.ru`** (панель reg.ru / Per.py):
   - MX: `mx.yandex.net` (Яндекс 360);
   - SPF: TXT `v=spf1 redirect=_spf.yandex.net`;
   - DKIM: TXT `mail._domainkey` — ключ, выданный Яндексом (сейчас 1024-битный);
   - **DMARC:** TXT `_dmarc` = `v=DMARC1; p=none; rua=mailto:support@frame-app.ru`.
     Владелец добавил запись 22.12.2026. После сбора отчётов можно усилить до `p=quarantine`.
3. **После правок** письмо проверяется реальной регистрацией на `https://frame-app.ru`
   (не `*@local.test`) и просмотром заголовков: должны быть `spf=pass`, `dkim=pass`,
   `dmarc=pass`. В логах backend неудачная отправка теперь даёт 503 пользователю и
   запись `❌ Ошибка отправки кода`; в production письмо без успешной отправки не
   считается отправленным.
4. **Проверка 22.12.2026:** после замены SMTP-пароля письма доходили, но попадали в спам.
   До правок mail-tester: **9.7/10**, SpamAssassin **0.3/5**, `SPF pass`, `DKIM pass`
   (1024-bit), **`dmarc=none`**; тема давала +0.5 `SUBJ_ALL_CAPS`. В №471 тема переведена
   в обычный регистр, добавлены `Auto-Submitted` / `X-Auto-Response-Suppress` и футер.
   После добавления владельцем TXT `_dmarc` (`p=none`) и деплоя: **10/10**, SpamAssassin
   **-0.2/5**, `dmarc=pass`; в raw-заголовках есть новые заголовки и футер. Если локальный
   `Resolve-DnsName` показывает NXDOMAIN при уже добавленной записи — это негативный кэш:
   `Clear-DnsClientCache` либо проверка через `-Server 1.1.1.1` / `ns1.reg.ru`.

## Порядок переезда

1. **PostgreSQL**: «Создать БД» → тариф не ниже «Начальный Плюс» → БД `frame_db`,
   пользователь `frame_user` (`postgres` зарезервирован) → включить ежедневные бэкапы.
   Для работы с локали включить домен типа **POSTGRES** (`<pg>-<user>.db-msk0.amvera.tech`, SSL prefer).
2. **Дамп Railway** (Railway → Postgres → Variables → `DATABASE_PUBLIC_URL`):
   ```powershell
   & 'C:\Program Files\PostgreSQL\18\bin\pg_dump.exe' "postgresql://...railway..." `
     --no-owner --no-privileges -Fc -f "$env:TEMP\frame_railway.dump"
   ```
3. **Restore в Amvera** (внешний домен PG):
   ```powershell
   & 'C:\Program Files\PostgreSQL\18\bin\pg_restore.exe' --no-owner --no-privileges `
     -d "postgresql://frame_user:PASS@<pg>-<user>.db-msk0.amvera.tech:5432/frame_db?sslmode=prefer" `
     "$env:TEMP\frame_railway.dump"
   ```
   Сверить `_prisma_migrations` (должно быть 17) и счётчики `User/Object/Project/EstimateItem/PriceItem`.
4. **Миграции** (те же 4, что не доехали на Railway: `access_snapshots`, `import_batches`,
   `owner_general_entities`, `can_create_projects`):
   ```powershell
   cd backend
   $env:DATABASE_URL = 'postgresql://...@<pg>-<user>.db-msk0.amvera.tech:5432/frame_db?sslmode=prefer'
   npx prisma migrate status   # 17 применённых + 4 ожидающих
   npx prisma migrate deploy   # → 21, "Database schema is up to date!"
   ```
5. **Backend**: создать проект (node/npm, 490 ₽), задать env, `.\scripts\deploy-amvera.ps1 -App be`,
   дождаться «Приложение запущено», проверить `https://<be>.amvera.io/health`.
6. **DNS (reg.ru)**: в Amvera «Настройки → Домены → Добавить доменное имя», тип HTTPS,
   тип домена «Свой»: `api.frame-app.ru` (проект backend) и `frame-app.ru` (проект frontend).
   Панель выдаст **TXT** (подтверждение владения) и **A** (IP Amvera) — внести их в зоне
   reg.ru (`ns1.reg.ru`/`ns2.reg.ru`), нажать «Применить». Сертификат Let's Encrypt выпускается сам.
   **TTL для `frame-app.ru A`, `api` и `www` CNAME — `3600` (1h)** — в панели Per.py это минимум
   (по умолчанию 86400; 300 недоступно). Проверено 19.12.2026: после смены авторитетные серверы
   отдают 3600.
7. **Frontend**: создать проект (node/browser, 290 ₽), `.\scripts\deploy-amvera.ps1 -App fe`.
   `VITE_API_BASE_URL=https://api.frame-app.ru` уже в `frontend/.env.production`.
8. **Smoke**: регистрация (капча + письмо Яндекса), вход, объект → проект, приглашение прораба,
   403 на список участников у прораба, preview/commit импорта xlsx (файл до 2 МБ),
   удаление участника со снимком, экспорт Excel/PDF, `/health`.
9. Через 3–7 дней — погасить Railway, обновить `PROJECT_STATUS.md`.

## Cron Job бэкапов (№458)

Регулярный внесерверный бэкап БД и фото — проект Amvera **Cron Jobs** `frame-backup-cron`
(`ops/backup-cron/` → Docker-образ с `postgresql-client-17`; скрипты берутся из
`backend/scripts/` при деплое). Команда:

```powershell
git remote add amvera-backup https://git.msk1.amvera.ru/maxim13/frame-backup-cron
powershell -ExecutionPolicy Bypass -File scripts\deploy-amvera.ps1 -App backup -Fast
```

Расписание и переменные — в `docs/BACKUP.md` («Прод на Amvera: включить регулярный бэкап»).
Коротко: cron `0 3 * * *` (03:00 UTC / 06:00 МСК), политика `FORBID`, env `DATABASE_URL` + `S3_*`.
Кнопки ручного запуска нет — для проверки временно `* * * * *`, потом вернуть `0 3 * * *`.
`-App all` Cron Job не трогает — только `be` и `fe`.

## Подводные камни


- `db:seed` в старт-команду **не ставим**: он пересоздаёт `[DEMO]`-справочник расценок
  и может порвать `priceItemId` в сметах. Справочник уже есть в дампе.
- `npm run db:seed:plans` — **обязательный одноразовый шаг** после restore или первого деплоя:
  без него таблица `plans` пуста и `GET /billing/me` отвечает **500** (проверено на стенде
  05.12.2026, `docs/S3-MIGRATION.md` §1.1). Сид идемпотентный, grandfather выдаёт только
  аккаунтам, созданным до cutoff `2026-11-26T07:28:43Z`.
- Восстановление кластера PG на Amvera создаёт **новый** сервис → `DATABASE_URL` придётся править.
- Входящий трафик на Amvera с 26.09.2026 тарифицируется по порогам (размер/таймаут/RPM) —
  проверить загрузку Excel (лимит 2 МБ) и выгрузку PDF.
- Серверы Amvera в UTC (как и Railway) — на форматирование дат не влияет.
- После паузы >30 дней проект замораживается (артефакты удаляются, код и data остаются).
