# FRAME backup-cron (Amvera Cron Jobs, №458)
# Ежедневный дамп managed PostgreSQL + выгрузка фото из S3 + внесерверная копия в S3.
# В образе — клиент PostgreSQL 17 (pg_dump) и tar/gzip для архива фото.
FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl gnupg tar gzip \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
         -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
         > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-17 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY scripts ./scripts

ENV BACKUP_DIR=/tmp/frame-backup
CMD ["node", "scripts/db-backup.js", "--s3", "--upload", "--out", "/tmp/frame-backup"]
