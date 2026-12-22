-- ⭐ №470: лимиты объектов по решению владельца 22.12.2026.
-- Free — 2, Прораб — 10, Бригада — 20. Строки и остальные лимиты не меняются.
UPDATE "plans" SET "maxObjects" = 2 WHERE "code" = 'FREE';
UPDATE "plans" SET "maxObjects" = 10 WHERE "code" = 'FOREMAN';
UPDATE "plans" SET "maxObjects" = 20 WHERE "code" = 'TEAM';
