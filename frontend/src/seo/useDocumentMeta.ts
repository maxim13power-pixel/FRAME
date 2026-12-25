import { useEffect } from 'react';

export interface DocumentMeta {
  title: string;
  description: string;
  path: string;
}

const SITE_ORIGIN = 'https://frame-app.ru';

/** Мета для клиентских переходов на Terms/Privacy (первичный HTML уже отдаёт prerender). */
export function useDocumentMeta(meta: DocumentMeta): void {
  useEffect(() => {
    // app.html (SPA-fallback) помечен noindex; публичная страница снимает этот маркер.
    document.querySelector('meta[data-frame-app-shell="true"]')?.remove();
    const previousTitle = document.title;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDescription = description?.getAttribute('content') ?? null;
    const existingCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonical = existingCanonical ?? document.createElement('link');

    if (!existingCanonical) {
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', `${SITE_ORIGIN}${meta.path}`);
    document.title = meta.title;
    description?.setAttribute('content', meta.description);

    return () => {
      document.title = previousTitle;
      if (description && previousDescription !== null) {
        description.setAttribute('content', previousDescription);
      }
      // canonical принадлежит уходящей странице; следующая страница поставит свой.
      canonical.remove();
    };
  }, [meta.title, meta.description, meta.path]);
}
