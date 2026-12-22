// backend/src/common/technical-limits.ts
// ⭐ №470: технические потолки от мусора, НЕ тарифные лимиты.
// В прайс/лендинг не выносятся: это защита БД и интерфейса, а не продажа пакетов.
export const MAX_PROJECTS_PER_OBJECT = 200;
export const MAX_BRIGADES_PER_ACCOUNT = 100;
