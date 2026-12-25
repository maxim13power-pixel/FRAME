import type { NextFunction, Request, Response } from 'express';

/**
 * №472 (SEO): API живёт на отдельном поддомене и не должен попадать в индекс.
 * При этом /robots.txt для роботов отдаём обычным текстом, без Nest-роутинга.
 */
export function apiSeoMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    req.path === '/robots.txt'
  ) {
    res.status(200).type('text/plain').send('User-agent: *\nDisallow: /\n');
    return;
  }

  next();
}
