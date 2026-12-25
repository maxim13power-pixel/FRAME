// Тексты и данные лендинга. Тарифы (цены, лимиты) приходят из API приложения
// (GET /billing/plans), чтобы не держать третью копию docs/PRICING.md и БД.

export const CTA_LABEL = 'Попробовать бесплатно';
export const LOGIN_LABEL = 'Войти';
export const REGISTER_URL = '/register';
export const LOGIN_URL = '/login';

export interface NavLink {
  label: string;
  href: string;
}

export const NAV_LINKS: NavLink[] = [
  { label: 'Как работает', href: '#how' },
  { label: 'Экраны', href: '#screens' },
  { label: 'Тарифы', href: '#pricing' },
  { label: 'Вопросы', href: '#faq' },
];

export const HERO = {
  eyebrow: 'Для прорабов и небольших подрядчиков',
  title: {
    start: 'План и факт —',
    accent: 'по одной смете,',
    end: 'а не по чатам.',
  },
  lead: 'Фиксируйте объёмы с телефона, прикладывайте фото и видьте, где смета разошлась с объектом. План и факт по деньгам и объёмам — без сводных таблиц.',
  secondaryCta: 'Посмотреть, как работает',
  bullets: [
    'План и факт по объёмам и деньгам',
    'Фиксации с датой, автором и фото',
    'Импорт смет из Excel и шаблоны',
  ],
  hintStrong: 'Старт бесплатно:',
  hint: '2 объекта, 150 строк сметы, 5 фото. Без установки — вход по паролю или через Яндекс ID.',
  visual: {
    kicker: 'Смета · пример данных',
    title: 'Квартира-образец, 68 м²',
    tag: '3 проекта',
    footnoteRight: 'План и факт по объёмам',
  },
};

export interface HeroRow {
  name: string;
  plan: number;
  fact: number;
  unit: string;
}

export const HERO_ROWS: HeroRow[] = [
  { name: 'Стяжка пола', plan: 68, fact: 68, unit: 'м²' },
  { name: 'Шпаклёвка стен', plan: 120, fact: 84, unit: 'м²' },
  { name: 'Кабель в штробе', plan: 120, fact: 60, unit: 'м' },
  { name: 'Разводка труб', plan: 30, fact: 12, unit: 'м' },
];

// Суммы по всем 11 позициям демо-сметы (backend/src/auth/demo-object-template.ts).
// «Объём работ» 53% — значение из приложения, подтверждено скриншотом владельца.
export const HERO_SUMMARY = {
  plan: 405_732,
  fact: 209_236,
  volumePercent: 53,
  positions: 11,
  shownRows: 4,
};

const moneyFormatter = new Intl.NumberFormat('ru-RU');

export const formatMoney = (value: number): string => `${moneyFormatter.format(value)} ₽`;

export const formatQuantity = (row: HeroRow): string => `${row.plan} / ${row.fact} ${row.unit}`;
export const formatPlan = (row: HeroRow): string => `${row.plan} ${row.unit}`;
export const formatFact = (row: HeroRow): string => `${row.fact} ${row.unit}`;
export const rowPercent = (row: HeroRow): number =>
  row.plan > 0 ? Math.round((row.fact / row.plan) * 100) : 0;

export interface PainItem {
  number: string;
  title: string;
  text: string;
}

export const PAIN = {
  eyebrow: 'Знакомо?',
  title: 'Смета живёт в Excel, факт\u00A0— в блокноте и чатах.',
  text: 'Пока объект идёт, объёмы меняются, фото теряются в галерее, а заказчику нужен понятный ответ: что сделано и сколько это стоит.',
  items: [
    {
      number: '01',
      title: 'Факт не сходится с планом',
      text: 'Строки правятся вручную, а сколько уже выполнено — приходится собирать по записям и памяти.',
    },
    {
      number: '02',
      title: 'Фото есть, доказательств нет',
      text: 'Снимок лежит в галерее без привязки к работе, объёму, дате и автору.',
    },
    {
      number: '03',
      title: 'Отчёт собирается вручную',
      text: 'Чтобы показать заказчику прогресс, приходится сводить цифры и объяснять, откуда они взялись.',
    },
  ] satisfies PainItem[],
} as const;

export interface Step {
  number: string;
  title: string;
  text: string;
}

export const HOW = {
  eyebrow: 'Как это работает',
  title: 'От сметы до факта\u00A0— четыре шага',
  text: 'Начать можно с одного объекта, а на бесплатном «Старте» — 2 объекта, 150 строк и 5 фото.',
  steps: [
    {
      number: '01',
      title: 'Заведите объект',
      text: 'Создайте объект и разбейте работу на проекты. Смета хранится внутри проекта.',
    },
    {
      number: '02',
      title: 'Перенесите смету',
      text: 'Импортируйте XLSX, возьмите шаблон или скопируйте смету. Строки можно править после импорта.',
    },
    {
      number: '03',
      title: 'Фиксируйте объёмы',
      text: 'Отмечайте выполненное с телефона: объём, дата, автор, фото и комментарий. История сохраняется — объём можно откатить.',
    },
    {
      number: '04',
      title: 'Смотрите план и факт',
      text: 'Проверяйте расхождения по объёмам и деньгам, выгружайте отчёт в PDF или XLSX.',
    },
  ] satisfies Step[],
} as const;

export interface ScreenShot {
  id: string;
  index: string;
  title: string;
  text: string;
  src: string;
  alt: string;
  fallback: string;
  meta: string;
  variant: 'wide' | 'phone';
  width: number;
  height: number;
}

export const SCREENS = {
  eyebrow: 'Экраны',
  title: 'Как это выглядит в работе',
  text: 'Смета в браузере и главная на телефоне: план, факт, объёмы и фото с объектов.',
  shots: [
    {
      id: 'estimate',
      index: '01',
      title: 'Смета в браузере',
      text: 'Объёмы, процент выполнения и стоимость по строкам. Видно, сколько уже сделано и сколько это стоит.',
      src: '/images/app-estimate.png',
      alt: 'Скриншот сметы FRAME в браузере: таблица работ с планом, фактом, процентом выполнения и стоимостью',
      fallback: 'Скриншот сметы пока не добавлен',
      meta: 'Компьютер',
      variant: 'wide',
      width: 1914,
      height: 765,
    },
    {
      id: 'mobile',
      index: '02',
      title: 'Главная на телефоне',
      text: 'Сводка по всем объектам, факт и фото с объектов — на телефоне.',
      src: '/images/app-mobile.jpg',
      alt: 'Скриншот главной FRAME на телефоне: смета 405 732 ₽, факт 209 236 ₽, объём работ 53 % и фото с объектов',
      fallback: 'Скриншот главной на телефоне пока не добавлен',
      meta: 'Телефон',
      variant: 'phone',
      width: 878,
      height: 1920,
    },
  ] satisfies ScreenShot[],
} as const;

export interface ProofFact {
  label: string;
  text: string;
}

export const FACTS: ProofFact[] = [
  { label: 'Импорт', text: 'Смета из Excel (XLSX), шаблоны и копирование.' },
  { label: 'Доступ', text: 'Владелец объекта, прораб, наблюдатель. Цены можно скрыть.' },
  { label: 'Учёт', text: 'Склад, аренда оборудования, бригады и смены.' },
  { label: 'Отчёты', text: 'PDF и XLSX, аналитика по объектам.' },
];

export interface Audience {
  title: string;
  text: string;
}

export const AUDIENCE = {
  eyebrow: 'Кому подходит',
  title: 'Одна команда\u00A0— одна картина объекта',
  text: 'Доступ выдаётся на объект. Приглашение приходит по ссылке; чтобы открыть объект, нужно войти в FRAME.',
  items: [
    {
      title: 'Прораб, мастер, бригадир',
      text: 'С доступом на запись ведут смету, фиксируют объёмы и фото, видят план и факт.',
    },
    {
      title: 'Небольшой подрядчик',
      text: 'Владелец объекта видит деньги и объёмы, приглашает команду и управляет доступом.',
    },
    {
      title: 'Заказчик объекта',
      text: 'Получает роль наблюдателя: смотрит прогресс и фото, данные не меняет. Цены можно скрыть.',
    },
  ] satisfies Audience[],
} as const;

/** Публичный тариф из GET /billing/plans. */
export interface LandingPlan {
  code: string;
  name: string;
  priceMonthly: number;
  maxObjects: number;
  maxRows: number;
  maxPhotos: number | null;
  maxStorageMb: number | null;
  maxPdfPerMonth: number;
  maxExportRows: number;
  maxWriters: number;
  maxViewers: number;
  historyMonths: number;
}

export const PRICING = {
  eyebrow: 'Тарифы',
  title: 'Сколько стоит и что входит',
  text: 'Цены\u00A0— за месяц. Сейчас доступен бесплатный «Старт»: оплата платных тарифов ещё не подключена, оформить их нельзя.',
  included: 'XLSX, скрытие цен и справочники цен есть на всех тарифах.',
  period: '/ мес',
  loading: 'Загружаем тарифы…',
  error: 'Не удалось загрузить тарифы. Обновите страницу — цены и лимиты подтянутся из приложения.',
  descriptions: {
    FREE: 'Для первых двух объектов и знакомства с сервисом.',
    FOREMAN: 'Для регулярной работы на нескольких объектах.',
    TEAM: 'Для команды и большого объёма работ.',
  } as Record<string, string>,
} as const;

/** Русское склонение после числа. */
const plural = (value: number, forms: [string, string, string]): string => {
  const mod100 = Math.abs(value) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 19) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
};

const formatCount = (value: number): string => value.toLocaleString('ru-RU');

/**
 * Полный список условий тарифа для карточки. Цифры — только из API,
 * подписи и склонения — здесь.
 */
export const formatPlanLimits = (plan: LandingPlan): string[] => {
  const limits = [
    `${formatCount(plan.maxObjects)} ${plural(plan.maxObjects, ['объект', 'объекта', 'объектов'])}`,
    `${formatCount(plan.maxRows)} ${plural(plan.maxRows, ['строка', 'строки', 'строк'])} сметы`,
  ];

  if (plan.maxPhotos != null) {
    limits.push(
      `${formatCount(plan.maxPhotos)} ${plural(plan.maxPhotos, ['активное фото', 'активных фото', 'активных фото'])}`,
    );
  } else if (plan.maxStorageMb != null) {
    limits.push(`${formatCount(Math.round(plan.maxStorageMb / 1024))} ГБ фото`);
  }

  limits.push(
    `PDF: ${formatCount(plan.maxPdfPerMonth)}/мес, до ${formatCount(plan.maxExportRows)} строк`,
  );
  limits.push(
    plan.maxWriters === 0
      ? 'Писатели: только владелец'
      : `Писатели: владелец + ${formatCount(plan.maxWriters)}`,
  );
  limits.push(`Наблюдатели: до ${formatCount(plan.maxViewers)}`);
  limits.push(
    `История фиксаций: ${formatCount(plan.historyMonths)} ${plural(plan.historyMonths, ['месяц', 'месяца', 'месяцев'])}`,
  );

  return limits;
};

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ = {
  eyebrow: 'Вопросы и ответы',
  title: 'Перед началом работы',
  items: [
    {
      question: 'А если нет интернета?',
      answer:
        'Сейчас FRAME работает в браузере и требует подключения к интернету. Офлайн-фиксаций нет: без сети объём не записать.',
    },
    {
      question: 'А заказчик увидит цены?',
      answer:
        'Цены можно скрыть от выбранного участника. Доступ выдаётся на конкретный объект: приглашённый не попадёт в остальные.',
    },
    {
      question: 'Как перенести смету из Excel?',
      answer:
        'Загрузите XLSX в проект — строки появятся в смете, дальше их можно править. Для старта можно взять шаблон или скопировать существующую смету.',
    },
    {
      question: 'Нужно ли ставить приложение?',
      answer:
        'Нет. FRAME открывается в браузере на телефоне и компьютере. Для съёмки на телефоне браузер запросит доступ к камере.',
    },
    {
      question: 'Что будет, когда закончится лимит?',
      answer:
        'Уже введённые данные не удаляются. Новые объекты, строки и фото сверх лимита тарифа не добавляются. Оформление платных тарифов появится, когда подключим оплату.',
    },
  ] satisfies FaqItem[],
} as const;

export const FINAL_CTA = {
  eyebrow: 'Начните с одного объекта',
  title: 'Проверьте FRAME на своём объекте',
  text: 'Бесплатно\u00A0— 2 объекта, 150 строк сметы, 5 фото. Регистрация по паролю или через Яндекс ID.',
};

export const META = {
  title: 'FRAME — сметы и факт на объекте',
  description:
    'Смета, фиксации объёмов и фото на объекте. План и факт по деньгам и объёмам, импорт из Excel, доступ по ролям. Попробуйте бесплатно.',
};
