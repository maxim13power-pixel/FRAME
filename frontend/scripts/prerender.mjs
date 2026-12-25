// frontend/scripts/prerender.mjs
// №472 (SEO): build-time prerender публичных страниц без браузера и MUI-рендера.
// После `vite build` читает те же данные, что и React-страницы, и пишет:
//   dist/index.html, dist/terms/index.html, dist/privacy/index.html — для роботов;
//   dist/app.html — noindex-оболочка для SPA-fallback.
import { createServer } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(FRONTEND, 'dist');
const ORIGIN = 'https://frame-app.ru';
const ROOT_MARKER = '<div id="root"></div>';

const vite = await createServer({
  root: FRONTEND,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  mode: 'production',
});

let content;
let terms;
let privacy;
try {
  content = await vite.ssrLoadModule('/src/landing/content.ts');
  terms = await vite.ssrLoadModule('/src/pages/Terms.tsx');
  privacy = await vite.ssrLoadModule('/src/pages/Privacy.tsx');
} finally {
  await vite.close();
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });

const h = (value) => escapeHtml(value);

function replaceTitle(html, title) {
  return html.replace(/<title>[^<]*<\/title>/i, `<title>${h(title)}</title>`);
}

function replaceMeta(html, attr, name, value) {
  const pattern = new RegExp(
    `<meta\\b[^>]*\\b${attr}="${name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}"[^>]*>`,
    'i',
  );
  return html.replace(pattern, (tag) => {
    const contentPattern = /\bcontent="[^"]*"/i;
    return contentPattern.test(tag)
      ? tag.replace(contentPattern, `content="${escapeHtml(value)}"`)
      : tag;
  });
}

function withSeo(html, { title, description, canonical, jsonLd = null }) {
  let out = replaceTitle(html, title);
  out = replaceMeta(out, 'name', 'description', description);
  out = replaceMeta(out, 'property', 'og:title', title);
  out = replaceMeta(out, 'property', 'og:description', description);
  out = replaceMeta(out, 'property', 'og:url', canonical);
  out = replaceMeta(out, 'name', 'twitter:title', title);
  out = replaceMeta(out, 'name', 'twitter:description', description);

  out = out.replace(
    '</head>',
    `    <link rel="canonical" href="${escapeHtml(canonical)}" />\n  </head>`,
  );

  if (jsonLd) {
    out = out.replace(
      '</head>',
      `    <script type="application/ld+json" data-frame-jsonld="landing">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n  </head>`,
    );
  }
  return out;
}

function withRoot(html, markup) {
  if (!html.includes(ROOT_MARKER)) {
    throw new Error('prerender: не найден <div id="root"></div> в dist/index.html');
  }
  return html.replace(ROOT_MARKER, `<div id="root">${markup}</div>`);
}

const nbsp = '\u00A0';

function planPrice(plan) {
  return plan.priceMonthly === 0 ? 'Бесплатно' : `${content.formatMoney(plan.priceMonthly)} / мес`;
}

async function fetchPlans() {
  try {
    const response = await fetch(`${ORIGIN.replace('frame-app.ru', 'api.frame-app.ru')}/billing/plans`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function landingMarkup(plans) {
  const { HERO, PAIN, HOW, SCREENS, FACTS, AUDIENCE, PRICING, FAQ, FINAL_CTA, NAV_LINKS } = content;
  const list = (items) => items.map((item) => `<li>${h(item)}</li>`).join('');

  const plansMarkup = plans.length
    ? `<div class="fl-plans">${plans
        .map(
          (plan) => `<article class="fl-plan">
            <h3>${h(plan.name)}</h3>
            <p>${h(planPrice(plan))}</p>
            <p>${h(PRICING.descriptions[plan.code] ?? '')}</p>
            <ul>${list(content.formatPlanLimits(plan))}</ul>
          </article>`,
        )
        .join('')}</div>`
    : '';

  return `<div class="fl-landing"><header class="fl-header"><a href="/">FRAME</a><nav aria-label="Основная навигация">${NAV_LINKS.map(
    (link) => `<a href="${h(link.href)}">${h(link.label)}</a>`,
  ).join('')}</nav></header><main id="main">
    <section class="fl-hero" aria-labelledby="fl-hero-title">
      <p class="fl-eyebrow">${h(HERO.eyebrow)}</p>
      <h1 id="fl-hero-title">${h(HERO.title.start)} <span>${h(HERO.title.accent)}</span> ${h(HERO.title.end)}</h1>
      <p class="fl-lead">${h(HERO.lead)}</p>
      <ul class="fl-checks">${list(HERO.bullets)}</ul>
      <p><strong>${h(HERO.hintStrong)}</strong> ${h(HERO.hint)}</p>
      <p><a href="/register">${h(content.CTA_LABEL)}</a> · <a href="#how">${h(HERO.secondaryCta)}</a></p>
    </section>

    <section id="pain"><p>${h(PAIN.eyebrow)}</p><h2>${h(PAIN.title)}</h2><p>${h(PAIN.text)}</p>
      ${PAIN.items.map((item) => `<h3>${h(item.title)}</h3><p>${h(item.text)}</p>`).join('')}
    </section>

    <section id="how"><p>${h(HOW.eyebrow)}</p><h2>${h(HOW.title)}</h2><p>${h(HOW.text)}</p>
      ${HOW.steps.map((step) => `<h3>${h(step.title)}</h3><p>${h(step.text)}</p>`).join('')}
    </section>

    <section id="screens"><p>${h(SCREENS.eyebrow)}</p><h2>${h(SCREENS.title)}</h2><p>${h(SCREENS.text)}</p>
      ${SCREENS.shots.map((shot) => `<h3>${h(shot.title)}</h3><p>${h(shot.text)}</p>`).join('')}
      <ul>${FACTS.map((fact) => `<li><strong>${h(fact.label)}:</strong> ${h(fact.text)}</li>`).join('')}</ul>
    </section>

    <section id="audience"><p>${h(AUDIENCE.eyebrow)}</p><h2>${h(AUDIENCE.title)}</h2><p>${h(AUDIENCE.text)}</p>
      ${AUDIENCE.items.map((item) => `<h3>${h(item.title)}</h3><p>${h(item.text)}</p>`).join('')}
    </section>

    <section id="pricing"><p>${h(PRICING.eyebrow)}</p><h2>${h(PRICING.title)}</h2><p>${h(PRICING.text)}</p>
      ${plansMarkup}<p>${h(PRICING.included)}</p><p><a href="/register">${h(content.CTA_LABEL)}</a></p>
    </section>

    <section id="faq"><p>${h(FAQ.eyebrow)}</p><h2>${h(FAQ.title)}</h2>
      ${FAQ.items.map((item) => `<h3>${h(item.question)}</h3><p>${h(item.answer)}</p>`).join('')}
    </section>

    <section id="final"><p>${h(FINAL_CTA.eyebrow)}</p><h2>${h(FINAL_CTA.title)}</h2><p>${h(FINAL_CTA.text)}</p><p><a href="${h(content.REGISTER_URL)}">${h(content.CTA_LABEL)}</a></p></section>
  </main><footer class="fl-footer"><a href="/">FRAME${nbsp}© 2026</a> · <a href="/terms">Условия</a> · <a href="/privacy">Конфиденциальность</a></footer></div>`;
}

function landingJsonLd() {
  const { FAQ, META } = content;
  const organizationId = `${ORIGIN}/#organization`;
  const softwareId = `${ORIGIN}/#software`;
  const faqItems = FAQ.items;
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizationId,
        name: 'FRAME',
        url: `${ORIGIN}/`,
        logo: `${ORIGIN}/icon-512.png`,
      },
      {
        '@type': 'SoftwareApplication',
        '@id': softwareId,
        name: META.title,
        description: META.description,
        url: `${ORIGIN}/`,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        publisher: { '@id': organizationId },
      },
      {
        '@type': 'FAQPage',
        '@id': `${ORIGIN}/#faq`,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      },
    ],
  };
  return graph;
}

function legalMarkup({ title, sections, operatorDetails, operatorHeading, updatedAt, suffix, backHref, backLabel }) {
  const beforeLast = sections.slice(0, -1);
  const last = sections.slice(-1);
  return `<div class="fl-landing"><main><article><h1>${h(title)}</h1><p>${h(updatedAt)}${suffix ? ` • ${h(suffix)}` : ''}</p>
    ${beforeLast.map((section) => `<section><h2>${h(section.title)}</h2><p>${h(section.text)}</p></section>`).join('')}
    <section><h2>${h(operatorHeading)}</h2><p style="white-space: pre-line">${h(operatorDetails)}</p></section>
    ${last.map((section) => `<section><h2>${h(section.title)}</h2><p>${h(section.text)}</p></section>`).join('')}
    <p><a href="${h(backHref)}">${h(backLabel)}</a></p>
  </article></main></div>`;
}

const template = await readFile(join(DIST, 'index.html'), 'utf8');
if (!template.includes(ROOT_MARKER)) {
  throw new Error('prerender: dist/index.html не содержит root-marker');
}

const appHtml = template
  .replace(
    '</head>',
    '    <meta name="robots" content="noindex, nofollow" data-frame-app-shell="true" />\n  </head>',
  )
  .replace(ROOT_MARKER, '<div id="root"></div>');

const plans = await fetchPlans();

const rootHtml = withSeo(withRoot(template, landingMarkup(plans)), {
  title: content.META.title,
  description: content.META.description,
  canonical: `${ORIGIN}/`,
  jsonLd: landingJsonLd(),
});

const termsHtml = withSeo(
  withRoot(
    template,
    legalMarkup({
      title: 'Условия обслуживания',
      sections: terms.TERMS_SECTIONS,
      operatorDetails: terms.OPERATOR_DETAILS,
      operatorHeading: 'Оператор персональных данных',
      updatedAt: 'Последнее обновление: 19.09.2026',
      suffix: '',
      backHref: '/',
      backLabel: 'На главную',
    }),
  ),
  {
    title: terms.TERMS_META.title,
    description: terms.TERMS_META.description,
    canonical: `${ORIGIN}${terms.TERMS_META.path}`,
  },
);

const privacyHtml = withSeo(
  withRoot(
    template,
    legalMarkup({
      title: 'Политика конфиденциальности',
      sections: privacy.PRIVACY_SECTIONS,
      operatorDetails: privacy.OPERATOR_DETAILS,
      operatorHeading: 'Оператор персональных данных',
      updatedAt: 'Последнее обновление: 19.09.2026',
      suffix: 'Составлена в соответствии с ФЗ № 152-ФЗ',
      backHref: '/',
      backLabel: 'На главную',
    }),
  ),
  {
    title: privacy.PRIVACY_META.title,
    description: privacy.PRIVACY_META.description,
    canonical: `${ORIGIN}${privacy.PRIVACY_META.path}`,
  },
);

await mkdir(join(DIST, 'terms'), { recursive: true });
await mkdir(join(DIST, 'privacy'), { recursive: true });
await writeFile(join(DIST, 'app.html'), appHtml);
await writeFile(join(DIST, 'index.html'), rootHtml);
await writeFile(join(DIST, 'terms', 'index.html'), termsHtml);
await writeFile(join(DIST, 'privacy', 'index.html'), privacyHtml);

console.log(
  `prerender OK: / ${rootHtml.length}b, /terms ${termsHtml.length}b, /privacy ${privacyHtml.length}b; plans=${plans.length}`,
);
