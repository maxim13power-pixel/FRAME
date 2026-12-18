import { useEffect } from 'react';
import { META } from './content';

// Landing — ленивый публичный маршрут, а index.html общий для всего SPA.
// Поэтому title/description/lang ставим только на время показа лендинга
// и возвращаем прежние значения при уходе на /login, /register и в приложение.
export function useLandingMeta(): void {
  useEffect(() => {
    const previousTitle = document.title;
    const previousLang = document.documentElement.lang;
    const existing = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const hadDescription = existing !== null;
    const previousDescription = existing?.getAttribute('content') ?? null;

    const description = existing ?? document.createElement('meta');
    if (!existing) {
      description.setAttribute('name', 'description');
      document.head.appendChild(description);
    }
    description.setAttribute('content', META.description);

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
    };
  }, []);
}
