import { useEffect } from 'react';
import { META } from './content';

// №472 (SEO): канонический хост — apex. www отдаёт 301 на apex.
const SITE_ORIGIN = 'https://frame-app.ru';

// Landing — ленивый публичный маршрут, а index.html общий для всего SPA.
// Поэтому title/description/lang ставим только на время показа лендинга
// и возвращаем прежние значения при уходе на /login, /register и в приложение.
export function useLandingMeta(): void {
  useEffect(() => {
    const previousTitle = document.title;
    const previousLang = document.documentElement.lang;
    // app.html (SPA-fallback) помечен noindex; публичная страница снимает этот маркер.
    document.querySelector('meta[data-frame-app-shell="true"]')?.remove();
    const landingJsonLd = document.querySelector('script[data-frame-jsonld="landing"]');
    const existing = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const hadDescription = existing !== null;
    const previousDescription = existing?.getAttribute('content') ?? null;
    // canonical ставим только на время лендинга: index.html общий для SPA, а /terms,
    // /privacy и приложение не должны объявлять себя главной страницей.
    const existingCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');

    const description = existing ?? document.createElement('meta');
    if (!existing) {
      description.setAttribute('name', 'description');
      document.head.appendChild(description);
    }
    description.setAttribute('content', META.description);

    const canonical = existingCanonical ?? document.createElement('link');
    if (!existingCanonical) {
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', `${SITE_ORIGIN}/`);

    document.title = META.title;
    document.documentElement.lang = 'ru';

    return () => {
      document.title = previousTitle;
      document.documentElement.lang = previousLang;
      if (!hadDescription) {
        description.remove();
      } else if (previousDescription !== null) {
        description.setAttribute('content', previousDescription);
      }
      // canonical принадлежит уходящей странице; следующая страница (если публичная)
      // поставит свой canonical через useDocumentMeta/useLandingMeta.
      canonical.remove();
      landingJsonLd?.remove();
    };
  }, []);
}
