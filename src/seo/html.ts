import {
  HOME_FAQS,
  OG_IMAGE_URL,
  PLATFORM_LANDING_CONTENT,
  SEO_PAGES,
  SITE_NAME,
  buildPageJsonLd,
  isInfoRoutePath,
  type SeoPageConfig,
} from './pages.ts';
import { INFO_PAGE_CONTENT } from './infoPages.ts';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceOrInsertHeadTag(
  html: string,
  pattern: RegExp,
  replacement: string
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function upsertMeta(
  html: string,
  attrName: 'name' | 'property',
  attrValue: string,
  content: string
): string {
  const escapedAttr = escapeRegExp(attrValue);
  const tag = `<meta ${attrName}="${attrValue}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(
    `<meta\\b[^>]*\\b${attrName}=["']${escapedAttr}["'][^>]*>`,
    'i'
  );
  return replaceOrInsertHeadTag(html, pattern, tag);
}

function upsertCanonical(html: string, canonicalUrl: string): string {
  const tag = `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`;
  const pattern = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i;
  return replaceOrInsertHeadTag(html, pattern, tag);
}

function upsertJsonLd(
  html: string,
  page: SeoPageConfig,
  contactEmail?: string
): string {
  const json = JSON.stringify(buildPageJsonLd(page, contactEmail)).replace(/<\//g, '<\\/');
  const tag = `<script id="daxora-jsonld" type="application/ld+json">${json}</script>`;
  const pattern =
    /<script\b[^>]*\bid=["']daxora-jsonld["'][^>]*>[\s\S]*?<\/script>/i;
  return replaceOrInsertHeadTag(html, pattern, tag);
}

function buildNoscriptFallback(page: SeoPageConfig): string {
  const navLinks = SEO_PAGES.map(
    (entry) =>
      `<li><a href="${escapeHtml(entry.path)}">${escapeHtml(entry.breadcrumbLabel)}</a></li>`
  ).join('');

  if (isInfoRoutePath(page.path)) {
    const info = INFO_PAGE_CONTENT[page.path].en;
    const sectionsHtml = info.sections
      .map((sec) => {
        const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
        const bullets = sec.bullets
          ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
          : '';
        return `<h2>${escapeHtml(sec.heading)}</h2>${paras}${bullets}`;
      })
      .join('');

    return `<noscript id="daxora-seo-fallback"><main style="max-width:860px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;line-height:1.6"><h1>${escapeHtml(info.h1)}</h1><p>${escapeHtml(info.lead)}</p>${sectionsHtml}<nav aria-label="Daxora site links"><ul>${navLinks}</ul></nav></main></noscript>`;
  }

  if (!page.platform) {
    const homeFaqsHtml = HOME_FAQS.en.map(
      (faq) =>
        `<dt><strong>${escapeHtml(faq.question)}</strong></dt><dd>${escapeHtml(faq.answer)}</dd>`
    ).join('');

    return `<noscript id="daxora-seo-fallback"><main style="max-width:860px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;line-height:1.6"><h1>${escapeHtml(page.h1)}</h1><p>${escapeHtml(page.description)}</p><h2>Supported Platforms &amp; Site Pages</h2><nav aria-label="Daxora site pages"><ul>${navLinks}</ul></nav><h2>Frequently Asked Questions</h2><dl>${homeFaqsHtml}</dl></main></noscript>`;
  }

  const content = PLATFORM_LANDING_CONTENT[page.platform].en;
  const overviewHtml = content.overviewParagraphs
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('');
  const formatGuideHtml = content.formatGuideItems
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.detail)}</li>`
    )
    .join('');
  const stepsHtml = content.steps
    .map(
      (step) =>
        `<li><strong>${escapeHtml(step.title)}:</strong> ${escapeHtml(step.description)}</li>`
    )
    .join('');
  const faqsHtml = content.faqs
    .map(
      (faq) =>
        `<dt><strong>${escapeHtml(faq.question)}</strong></dt><dd>${escapeHtml(faq.answer)}</dd>`
    )
    .join('');

  return `<noscript id="daxora-seo-fallback"><main style="max-width:860px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;line-height:1.6"><h1>${escapeHtml(content.h1)}</h1><p>${escapeHtml(content.subtitle)}</p><h2>${escapeHtml(content.overviewHeading)}</h2>${overviewHtml}<h2>${escapeHtml(content.formatGuideHeading)}</h2><ul>${formatGuideHtml}</ul><h2>${escapeHtml(content.stepsHeading)}</h2><ol>${stepsHtml}</ol><h2>${escapeHtml(content.faqHeading)}</h2><dl>${faqsHtml}</dl><nav aria-label="Related Daxora pages"><ul>${navLinks}</ul></nav></main></noscript>`;
}

export function applySeoToHtml(
  rawHtml: string,
  page: SeoPageConfig,
  contactEmail?: string
): string {
  let html = rawHtml;

  html = replaceOrInsertHeadTag(
    html,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(page.title)}</title>`
  );

  html = upsertMeta(html, 'name', 'description', page.description);
  html = upsertMeta(html, 'name', 'robots', 'index, follow');
  html = upsertMeta(html, 'property', 'og:site_name', SITE_NAME);
  html = upsertMeta(html, 'property', 'og:locale', 'en_US');
  html = upsertMeta(html, 'property', 'og:title', page.title);
  html = upsertMeta(html, 'property', 'og:description', page.description);
  html = upsertMeta(html, 'property', 'og:type', 'website');
  html = upsertMeta(html, 'property', 'og:url', page.canonicalUrl);
  html = upsertMeta(html, 'property', 'og:image', OG_IMAGE_URL);
  html = upsertMeta(html, 'property', 'og:image:type', 'image/jpeg');
  html = upsertMeta(html, 'property', 'og:image:alt', page.ogImageAlt);
  html = upsertMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = upsertMeta(html, 'name', 'twitter:title', page.title);
  html = upsertMeta(html, 'name', 'twitter:description', page.description);
  html = upsertMeta(html, 'name', 'twitter:image', OG_IMAGE_URL);
  html = upsertMeta(html, 'name', 'twitter:image:alt', page.ogImageAlt);
  html = upsertCanonical(html, page.canonicalUrl);
  html = upsertJsonLd(html, page, contactEmail);

  const noscriptBlock = buildNoscriptFallback(page);
  const existingNoscript =
    /<noscript\b[^>]*\bid=["']daxora-seo-fallback["'][^>]*>[\s\S]*?<\/noscript>/i;

  if (existingNoscript.test(html)) {
    html = html.replace(existingNoscript, noscriptBlock);
  } else {
    html = html.replace(
      /(<div\b[^>]*\bid=["']root["'][^>]*><\/div>)/i,
      `$1\n    ${noscriptBlock}`
    );
  }

  return html;
}
