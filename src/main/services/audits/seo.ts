/*
 * Defines SEO audit rules for evaluating data collected from a project web page.
 * The browser audit service uses these pure checks to produce testable SEO findings.
 * The page data collected in the browser (collectSeo) and its evaluation (seoFindings) are separate, so the rules can be
 * tested without a browser.
 */
import type { AuditFinding, Severity } from '@shared/types'

export interface SeoData {
  url: string
  https: boolean
  title: string
  description: string
  canonical: string
  lang: string
  viewport: boolean
  robotsMeta: string
  h1: string[]
  headings: Array<{ level: number; text: string }>
  images: number
  imagesNoAlt: string[]
  links: number
  linksNoText: number
  og: Record<string, string>
  twitterCard: boolean
  jsonLd: number
  hreflang: number
  charset: boolean
  favicon: boolean
  domNodes: number
  transferKb: number
  loadMs: number
  robotsTxt?: { status: number; disallowAll: boolean; sitemap?: string }
  sitemap?: { status: number; urls: number }
  brokenLinks: Array<{ url: string; status: number }>
}

export function robotsDisallowsAll(text: string): boolean {
  let inStar = false
  let afterRule = false
  for (const raw of text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const field = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (field === 'user-agent') {
      if (afterRule) inStar = false
      afterRule = false
      if (value === '*') inStar = true
    } else {
      afterRule = true
      if (inStar && field === 'disallow' && value === '/') return true
    }
  }
  return false
}

export function robotsSitemap(text: string, origin: string): string | undefined {
  for (const raw of text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0 || line.slice(0, colon).trim().toLowerCase() !== 'sitemap') continue
    try {
      const url = new URL(line.slice(colon + 1).trim(), origin)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    } catch {
      continue
    }
  }
  return undefined
}

function withoutSpans(text: string, open: string, close: string): string {
  let out = ''
  let from = 0
  for (;;) {
    const start = text.indexOf(open, from)
    if (start < 0) return out + text.slice(from)
    const end = text.indexOf(close, start + open.length)
    out += text.slice(from, start)
    if (end < 0) return out
    from = end + close.length
  }
}

export function sitemapUrlCount(xml: string): number {
  const text = withoutSpans(withoutSpans(xml, '<!--', '-->'), '<![CDATA[', ']]>')
  return (text.match(/<loc[\s>]/g) || []).length
}

export const COLLECT_SEO = `(() => {
  const q = (s) => document.querySelector(s);
  const meta = (n) => (q('meta[name="' + n + '"]') || q('meta[property="' + n + '"]'))?.getAttribute('content') || '';
  const og = {};
  document.querySelectorAll('meta[property^="og:"]').forEach((m) => (og[m.getAttribute('property')] = m.getAttribute('content') || ''));
  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent || '').trim().slice(0, 120) }));
  const imgs = [...document.images];
  const links = [...document.querySelectorAll('a[href]')];
  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource');
  const transfer = resources.reduce((s, r) => s + (r.transferSize || 0), nav?.transferSize || 0);
  return {
    url: location.href,
    https: location.protocol === 'https:',
    title: document.title || '',
    description: meta('description'),
    canonical: q('link[rel="canonical"]')?.href || '',
    lang: document.documentElement.lang || '',
    viewport: Boolean(q('meta[name="viewport"]')),
    robotsMeta: meta('robots'),
    h1: [...document.querySelectorAll('h1')].map((h) => (h.textContent || '').trim()),
    headings,
    images: imgs.length,
    imagesNoAlt: imgs.filter((i) => !i.hasAttribute('alt')).slice(0, 20).map((i) => i.currentSrc || i.src),
    links: links.length,
    linksNoText: links.filter((a) => !(a.textContent || '').trim() && !a.getAttribute('aria-label') && !a.querySelector('img[alt]')).length,
    og,
    twitterCard: Boolean(meta('twitter:card')),
    jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length,
    hreflang: document.querySelectorAll('link[rel="alternate"][hreflang]').length,
    charset: Boolean(q('meta[charset]') || q('meta[http-equiv="Content-Type"]')),
    favicon: Boolean(q('link[rel~="icon"]')),
    domNodes: document.getElementsByTagName('*').length,
    transferKb: Math.round(transfer / 1024),
    loadMs: Math.round(nav ? nav.loadEventEnd || nav.domContentLoadedEventEnd : 0),
    internalLinks: [...new Set(links.map((a) => a.href).filter((h) => h.startsWith(location.origin)))].slice(0, 25)
  };
})()`

export function seoFindings(d: SeoData): AuditFinding[] {
  const out: AuditFinding[] = []
  const add = (rule: string, severity: Severity, title: string, detail: string, fix: string) =>
    out.push({ id: `seo:${rule}`, kind: 'seo', rule, severity, title, detail, fix, target: d.url })
  if (!d.title)
    add(
      'title',
      'high',
      'Brak tytułu strony',
      'Element <title> jest pusty albo go nie ma.',
      'Dodaj unikalny <title> (30–60 znaków) z główną frazą.'
    )
  else if (d.title.length < 15 || d.title.length > 65)
    add(
      'title-length',
      'low',
      'Tytuł o nietypowej długości',
      `${d.title.length} znaków: „${d.title}”`,
      'Celuj w 30–60 znaków, żeby wyszukiwarka nie ucinała tytułu.'
    )
  if (!d.description)
    add(
      'description',
      'medium',
      'Brak meta description',
      'Wyszukiwarka sama wybierze fragment strony do wyniku.',
      'Dodaj <meta name="description"> (70–160 znaków).'
    )
  else if (d.description.length < 50 || d.description.length > 170)
    add(
      'description-length',
      'low',
      'Opis o nietypowej długości',
      `${d.description.length} znaków`,
      'Celuj w 70–160 znaków.'
    )
  if (d.h1.length === 0)
    add(
      'h1',
      'medium',
      'Brak nagłówka H1',
      'Strona nie ma głównego nagłówka.',
      'Dodaj jeden <h1> opisujący treść strony.'
    )
  if (d.h1.length > 1)
    add(
      'h1-many',
      'low',
      `Kilka nagłówków H1 (${d.h1.length})`,
      d.h1.slice(0, 3).join(' · '),
      'Zostaw jeden H1, pozostałe zamień na H2.'
    )
  for (let i = 1; i < d.headings.length; i++) {
    if (d.headings[i].level > d.headings[i - 1].level + 1) {
      add(
        'heading-order',
        'low',
        'Przeskok w poziomach nagłówków',
        `H${d.headings[i - 1].level} → H${d.headings[i].level}: „${d.headings[i].text}”`,
        'Nie pomijaj poziomów nagłówków (H2 → H3).'
      )
      break
    }
  }
  if (!d.canonical)
    add(
      'canonical',
      'low',
      'Brak adresu kanonicznego',
      'Brak <link rel="canonical">.',
      'Dodaj adres kanoniczny, żeby uniknąć duplikatów (parametry, wersje z / i bez).'
    )
  if (!d.lang)
    add(
      'lang',
      'medium',
      'Brak atrybutu lang',
      '<html> nie określa języka.',
      'Dodaj <html lang="pl"> (albo właściwy język).'
    )
  if (!d.viewport)
    add(
      'viewport',
      'high',
      'Brak meta viewport',
      'Strona nie jest przygotowana na telefony.',
      'Dodaj <meta name="viewport" content="width=device-width, initial-scale=1">.'
    )
  if (/noindex/i.test(d.robotsMeta))
    add(
      'noindex',
      'high',
      'Strona wyłączona z indeksu',
      `meta robots: ${d.robotsMeta}`,
      'Usuń noindex na stronach, które mają być w wyszukiwarce.'
    )
  if (!d.https) add('https', 'high', 'Strona bez HTTPS', d.url, 'Włącz HTTPS i przekierowanie z HTTP.')
  if (d.imagesNoAlt.length)
    add(
      'img-alt',
      'medium',
      `Obrazy bez alt (${d.imagesNoAlt.length} z ${d.images})`,
      d.imagesNoAlt.slice(0, 3).join('\n'),
      'Dodaj alt opisujący obraz albo alt="" dla dekoracji.'
    )
  if (d.linksNoText)
    add(
      'link-text',
      'low',
      `Linki bez tekstu (${d.linksNoText})`,
      'Linki bez treści i bez aria-label.',
      'Dodaj tekst linku albo aria-label.'
    )
  if (!d.og['og:title'] || !d.og['og:image'])
    add(
      'og',
      'low',
      'Niepełne Open Graph',
      `Brakuje: ${['og:title', 'og:description', 'og:image'].filter((k) => !d.og[k]).join(', ')}`,
      'Uzupełnij og:title, og:description i og:image dla podglądów w mediach społecznościowych.'
    )
  if (!d.jsonLd)
    add(
      'structured-data',
      'info',
      'Brak danych strukturalnych',
      'Brak JSON-LD (schema.org).',
      'Dodaj JSON-LD odpowiedni dla treści (Organization, Product, Article, BreadcrumbList).'
    )
  if (!d.favicon) add('favicon', 'low', 'Brak favicony', '', 'Dodaj <link rel="icon">.')
  if (d.domNodes > 1500)
    add(
      'dom-size',
      'low',
      `Duże drzewo DOM (${d.domNodes} elementów)`,
      '',
      'Ogranicz liczbę elementów (wirtualizacja list, mniej zagnieżdżeń).'
    )
  if (d.transferKb > 3000)
    add(
      'page-weight',
      'medium',
      `Ciężka strona (${d.transferKb} KB)`,
      '',
      'Kompresuj obrazy (WebP/AVIF), dziel JS, włącz cache.'
    )
  if (d.loadMs > 4000)
    add(
      'load-time',
      'medium',
      `Długie ładowanie (${(d.loadMs / 1000).toFixed(1)} s)`,
      'Zdarzenie load w badanej przeglądarce.',
      'Sprawdź blokujące skrypty, rozmiar obrazów i czas odpowiedzi serwera.'
    )
  if (d.robotsTxt && d.robotsTxt.status >= 400)
    add(
      'robots',
      'low',
      'Brak robots.txt',
      `HTTP ${d.robotsTxt.status}`,
      'Dodaj /robots.txt ze wskazaniem mapy strony.'
    )
  if (d.robotsTxt?.disallowAll)
    add('robots-block', 'high', 'robots.txt blokuje całą witrynę', 'Disallow: /', 'Usuń „Disallow: /” na produkcji.')
  if (d.sitemap && d.sitemap.status >= 400)
    add(
      'sitemap',
      'low',
      'Brak mapy strony',
      `HTTP ${d.sitemap.status}`,
      'Wygeneruj /sitemap.xml i wskaż ją w robots.txt.'
    )
  for (const link of d.brokenLinks.slice(0, 10))
    add(
      `broken:${link.url}`,
      'medium',
      'Niedziałający link wewnętrzny',
      `${link.url} → HTTP ${link.status}`,
      'Popraw adres albo dodaj przekierowanie.'
    )
  return out
}
