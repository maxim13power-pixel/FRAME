// frontend/server.mjs
// №472 (SEO): минимальный production-сервер фронтенда.
// Amvera отдаёт статику через edge; для 301 www → apex нужен app-level сервер.
// Он раздаёт готовый dist/ как SPA и перенаправляет только Host=www.frame-app.ru.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(fileURLToPath(new URL('./dist/', import.meta.url)));
const PORT = Number(process.env.PORT ?? 3000);
const WWW_HOST = 'www.frame-app.ru';
const APEX_ORIGIN = 'https://frame-app.ru';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function hostOf(req) {
  const raw = req.headers.host ?? req.headers['x-forwarded-host'] ?? '';
  return String(raw).split(',')[0].trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

function sendText(res, status, text) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end(body);
}

function sendHeadText(res, status, text) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end();
}

function cacheControlFor(pathname) {
  if (pathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (pathname.endsWith('.html')) return 'no-cache';
  return 'public, max-age=3600';
}

/**
 * Отдаёт файл только внутри DIST. Возвращает false, если файла нет / это не файл.
 * Бросает только при некорректном URL-кодировании (→ 400 в обработчике).
 */
async function serveStatic(pathname, req, res) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'bad request');
    return true;
  }
  if (decoded.includes('\0')) {
    sendText(res, 400, 'bad request');
    return true;
  }

  const relative = decoded.replace(/^\/+/, '');
  const file = resolve(DIST, relative);
  if (file !== DIST && !file.startsWith(`${DIST}${sep}`)) {
    return false;
  }

  let info;
  try {
    info = await stat(file);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;

  const contentType = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const etag = `W/"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': info.size,
    'Cache-Control': cacheControlFor(pathname),
    ETag: etag,
    'Last-Modified': info.mtime.toUTCString(),
  };

  const ifNoneMatch = req.headers['if-none-match'];
  if (
    typeof ifNoneMatch === 'string' &&
    ifNoneMatch.split(',').some((value) => value.trim() === etag)
  ) {
    const bodyless = { ...headers };
    delete bodyless['Content-Length'];
    res.writeHead(304, bodyless);
    res.end();
    return true;
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    res.end();
    return true;
  }

  let data;
  try {
    data = await readFile(file);
  } catch {
    return false;
  }
  res.writeHead(200, headers);
  res.end(data);
  return true;
}

async function handle(req, res) {
  const rawUrl = req.url ?? '/';
  let parsed;
  try {
    parsed = new URL(rawUrl, 'http://internal');
  } catch {
    sendText(res, 400, 'bad request');
    return;
  }

  const pathname = parsed.pathname;
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  // Единый формат публичных URL — без завершающего слэша (как в sitemap/canonical).
  const publicPathname =
    pathname === '/terms/' ? '/terms' : pathname === '/privacy/' ? '/privacy' : pathname;

  // ACME-путь не редиректим и не отдаём SPA-fallback.
  if (pathname.startsWith('/.well-known/acme-challenge/')) {
    if (isRead && (await serveStatic(pathname, req, res))) return;
    if (isRead) sendText(res, 404, 'not found');
    else sendHeadText(res, 405, 'method not allowed');
    return;
  }

  // Временный redirect только для публичного www; внутренние хосты не трогаем.
  if (hostOf(req) === WWW_HOST) {
    const location = `${APEX_ORIGIN}${publicPathname}${parsed.search}`;
    res.writeHead(301, {
      ...SECURITY_HEADERS,
      Location: location,
      'Cache-Control': 'public, max-age=86400',
    });
    res.end();
    return;
  }

  if (!isRead) {
    res.writeHead(405, {
      ...SECURITY_HEADERS,
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('method not allowed');
    return;
  }

  if (publicPathname !== pathname) {
    res.writeHead(301, {
      ...SECURITY_HEADERS,
      Location: `${APEX_ORIGIN}${publicPathname}${parsed.search}`,
      'Cache-Control': 'public, max-age=86400',
    });
    res.end();
    return;
  }

  if (await serveStatic(pathname, req, res)) return;

  // Prerender-файлы публичных страниц из scripts/prerender.mjs.
  const routeFile =
    pathname === '/'
      ? '/index.html'
      : pathname === '/terms'
        ? '/terms/index.html'
        : pathname === '/privacy'
          ? '/privacy/index.html'
          : null;
  if (routeFile && (await serveStatic(routeFile, req, res))) return;

  // Отсутствующий файл с расширением или /assets/* — это 404, а не SPA.
  const looksLikeAsset = pathname.startsWith('/assets/') || extname(pathname) !== '';
  if (looksLikeAsset) {
    sendText(res, 404, 'not found');
    return;
  }

  // Остальные маршруты — оболочка SPA с meta robots noindex (build-time app.html).
  if (await serveStatic('/app.html', req, res)) return;
  sendText(res, 500, 'app shell not found');
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('FRAME frontend request failed:', error);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendText(res, 500, 'internal server error');
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`FRAME frontend listening on 0.0.0.0:${PORT}`);
});
