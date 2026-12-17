// frontend/src/utils/contacts.ts
// ⭐ №423: единый источник контактов. До этого адреса жили в трёх местах и разъезжались:
// на лендинге MAX вёл на веб-клиент (`web.max.ru/-…` — открывается пустой клиент),
// в Помощи — на другой канал (`channel_frame_news`), а почта была `noreply@`
// (писать на неё бессмысленно — оттуда не читают).
export const SUPPORT_EMAIL = 'support@frame-app.ru';
export const TELEGRAM_URL = 'https://t.me/frame_inf';
export const MAX_URL = 'https://max.ru/channel_fram';

export interface ContactLink {
  label: string;
  href: string;
}

export const CONTACT_LINKS: ContactLink[] = [
  { label: 'MAX', href: MAX_URL },
  { label: 'Telegram', href: TELEGRAM_URL },
  { label: 'Почта', href: `mailto:${SUPPORT_EMAIL}` },
];
