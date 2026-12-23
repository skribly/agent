/*
 * This test file verifies SEO findings for headings, metadata, links, and missing page resources.
 * It protects the SEO audit analysis used by project scans.
 */

import { describe, expect, it } from 'vitest'
import {
  robotsDisallowsAll,
  robotsSitemap,
  seoFindings,
  sitemapUrlCount,
  type SeoData
} from '../src/main/services/audits/seo'

const good: SeoData = {
  url: 'https://skribly.example/',
  https: true,
  title: 'Skribly — centrum pracy z agentami AI',
  description:
    'Claude Code, Codex, Cursor i Gemini w jednym oknie: zadania z trackerów, skille, audyty i podgląd przeglądarki.',
  canonical: 'https://skribly.example/',
  lang: 'pl',
  viewport: true,
  robotsMeta: 'index, follow',
  h1: ['Skribly'],
  headings: [
    { level: 1, text: 'Skribly' },
    { level: 2, text: 'Funkcje' },
    { level: 3, text: 'Terminale' },
    { level: 2, text: 'Cennik' }
  ],
  images: 3,
  imagesNoAlt: [],
  links: 12,
  linksNoText: 0,
  og: {
    'og:title': 'Skribly',
    'og:description': 'Agenci AI w jednym oknie',
    'og:image': 'https://skribly.example/og.png'
  },
  twitterCard: true,
  jsonLd: 1,
  hreflang: 0,
  charset: true,
  favicon: true,
  domNodes: 800,
  transferKb: 900,
  loadMs: 1200,
  robotsTxt: { status: 200, disallowAll: false, sitemap: 'https://skribly.example/sitemap.xml' },
  sitemap: { status: 200, urls: 12 },
  brokenLinks: []
}

const check = (patch: Partial<SeoData>) => seoFindings({ ...good, ...patch })
const ruleIds = (patch: Partial<SeoData>) => check(patch).map((f) => f.rule)

describe('seoFindings', () => {
  it('poprawna strona nie ma uwag', () => {
    expect(seoFindings(good)).toEqual([])
  })

  it.each<[string, Partial<SeoData>, string, string]>([
    ['title', { title: '' }, 'title', 'high'],
    ['krótki tytuł', { title: 'Home' }, 'title-length', 'low'],
    ['długi tytuł', { title: 'x'.repeat(70) }, 'title-length', 'low'],
    ['opis', { description: '' }, 'description', 'medium'],
    ['krótki opis', { description: 'Za krótko.' }, 'description-length', 'low'],
    ['brak H1', { h1: [], headings: [{ level: 2, text: 'a' }] }, 'h1', 'medium'],
    ['kilka H1', { h1: ['A', 'B', 'C', 'D'] }, 'h1-many', 'low'],
    ['canonical', { canonical: '' }, 'canonical', 'low'],
    ['lang', { lang: '' }, 'lang', 'medium'],
    ['viewport', { viewport: false }, 'viewport', 'high'],
    ['noindex', { robotsMeta: 'NOINDEX, nofollow' }, 'noindex', 'high'],
    ['https', { https: false, url: 'http://skribly.example/' }, 'https', 'high'],
    ['alt', { imagesNoAlt: ['a.png', 'b.png'] }, 'img-alt', 'medium'],
    ['tekst linków', { linksNoText: 2 }, 'link-text', 'low'],
    ['open graph', { og: { 'og:title': 'x' } }, 'og', 'low'],
    ['json-ld', { jsonLd: 0 }, 'structured-data', 'info'],
    ['favicon', { favicon: false }, 'favicon', 'low'],
    ['dom', { domNodes: 2000 }, 'dom-size', 'low'],
    ['waga', { transferKb: 5000 }, 'page-weight', 'medium'],
    ['ładowanie', { loadMs: 6500 }, 'load-time', 'medium'],
    ['robots.txt', { robotsTxt: { status: 404, disallowAll: false } }, 'robots', 'low'],
    ['robots blokuje', { robotsTxt: { status: 200, disallowAll: true } }, 'robots-block', 'high'],
    ['sitemap', { sitemap: { status: 404, urls: 0 } }, 'sitemap', 'low']
  ])('%s', (_name, patch, rule, severity) => {
    const findings = check(patch)
    expect(findings.map((f) => f.rule)).toEqual([rule])
    expect(findings[0]).toMatchObject({ id: `seo:${rule}`, kind: 'seo', severity, target: patch.url ?? good.url })
    expect(findings[0].fix).toBeTruthy()
  })

  it('szczegóły opisują problem', () => {
    expect(check({ title: 'Home' })[0].detail).toBe('4 znaków: „Home”')
    expect(check({ h1: ['A', 'B', 'C', 'D'] })[0]).toMatchObject({
      title: 'Kilka nagłówków H1 (4)',
      detail: 'A · B · C'
    })
    expect(check({ imagesNoAlt: ['a.png', 'b.png'] })[0].title).toBe('Obrazy bez alt (2 z 3)')
    expect(check({ og: { 'og:title': 'x' } })[0].detail).toBe('Brakuje: og:description, og:image')
    expect(check({ loadMs: 6500 })[0].title).toBe('Długie ładowanie (6.5 s)')
  })

  it('przeskok nagłówków zgłaszany raz, przy pierwszym miejscu', () => {
    const findings = check({
      headings: [
        { level: 1, text: 'A' },
        { level: 3, text: 'B' },
        { level: 2, text: 'C' },
        { level: 5, text: 'D' }
      ]
    })
    expect(findings.map((f) => f.rule)).toEqual(['heading-order'])
    expect(findings[0].detail).toBe('H1 → H3: „B”')
  })

  it('schodzenie poziomów nagłówków jest w porządku', () => {
    expect(
      ruleIds({
        headings: [
          { level: 1, text: 'a' },
          { level: 2, text: 'b' },
          { level: 3, text: 'c' },
          { level: 1, text: 'd' }
        ]
      })
    ).toEqual([])
  })

  it('brak danych o robots.txt i mapie strony to nie błąd', () => {
    expect(ruleIds({ robotsTxt: undefined, sitemap: undefined })).toEqual([])
  })

  it('niedziałające linki: najwyżej 10, każdy z własnym id', () => {
    const brokenLinks = Array.from({ length: 12 }, (_, i) => ({ url: `https://skribly.example/p${i}`, status: 404 }))
    const findings = check({ brokenLinks })
    expect(findings).toHaveLength(10)
    expect(findings[0]).toMatchObject({
      id: 'seo:broken:https://skribly.example/p0',
      severity: 'medium',
      detail: 'https://skribly.example/p0 → HTTP 404'
    })
    expect(new Set(findings.map((f) => f.id)).size).toBe(10)
  })

  it('pusta strona zbiera wszystkie podstawowe uwagi z unikalnymi id', () => {
    const findings = seoFindings({
      ...good,
      https: false,
      title: '',
      description: '',
      canonical: '',
      lang: '',
      viewport: false,
      h1: [],
      headings: [],
      og: {},
      jsonLd: 0,
      favicon: false
    })
    expect(findings.map((f) => f.rule)).toEqual([
      'title',
      'description',
      'h1',
      'canonical',
      'lang',
      'viewport',
      'https',
      'og',
      'structured-data',
      'favicon'
    ])
    expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length)
  })
})

describe('robotsDisallowsAll', () => {
  it('finds a disallow of the whole site after the rule for every robot', () => {
    expect(robotsDisallowsAll('User-agent: *\nDisallow: /\n')).toBe(true)
    expect(robotsDisallowsAll('user-agent:*\nAllow: /a\nDISALLOW:   /  \n')).toBe(true)
    expect(robotsDisallowsAll('User-agent: *\r\nCrawl-delay: 1\r\nDisallow: /\r\n')).toBe(true)
  })

  it('does not report a site that only blocks a folder or has no rule for every robot', () => {
    expect(robotsDisallowsAll('User-agent: *\nDisallow: /private\n')).toBe(false)
    expect(robotsDisallowsAll('User-agent: bot\nDisallow: /\n')).toBe(false)
    expect(robotsDisallowsAll('Disallow: /\n')).toBe(false)
    expect(robotsDisallowsAll('')).toBe(false)
  })

  it('reads a robots.txt of 400 KB in well under a second', () => {
    const started = Date.now()
    expect(robotsDisallowsAll('User-agent: *\n'.repeat(30000))).toBe(false)
    expect(robotsDisallowsAll('User-agent: *\n\n\n'.repeat(30000))).toBe(false)
    expect(Date.now() - started).toBeLessThan(500)
  })
})

describe('robotsSitemap', () => {
  it('finds the sitemap line behind a byte order mark and with line ends of any kind', () => {
    expect(robotsSitemap('\ufeffSitemap: https://a.test/s.xml\r\nUser-agent: *\r\n', 'https://a.test')).toBe(
      'https://a.test/s.xml'
    )
    expect(robotsSitemap('User-agent: *\rSITEMAP:https://a.test/m.xml\r', 'https://a.test')).toBe(
      'https://a.test/m.xml'
    )
  })

  it('resolves a relative address against the site and drops a trailing comment', () => {
    expect(robotsSitemap('Sitemap: /sitemap_index.xml # main\n', 'https://a.test')).toBe(
      'https://a.test/sitemap_index.xml'
    )
  })

  it('ignores a commented line and an address that is not http or https', () => {
    expect(
      robotsSitemap('# Sitemap: https://a.test/old.xml\nSitemap: ftp://a.test/x.xml\n', 'https://a.test')
    ).toBeUndefined()
    expect(robotsSitemap('', 'https://a.test')).toBeUndefined()
  })
})

describe('sitemapUrlCount', () => {
  it('counts the entries and leaves out image addresses, comments and CDATA', () => {
    const xml =
      '<urlset><url><loc>https://a.test/1</loc><image:image><image:loc>https://a.test/i.png</image:loc></image:image></url>' +
      '<url><loc >https://a.test/2</loc></url><!-- <url><loc>https://a.test/old</loc></url> --></urlset>'
    expect(sitemapUrlCount(xml)).toBe(2)
    expect(sitemapUrlCount('')).toBe(0)
  })

  it('reads 200 KB of unclosed comments and CDATA openers in well under a second', () => {
    const started = Date.now()
    expect(sitemapUrlCount('<loc>a</loc>' + '<!--'.repeat(50000))).toBe(1)
    expect(sitemapUrlCount('<![CDATA['.repeat(30000))).toBe(0)
    expect(Date.now() - started).toBeLessThan(500)
  })
})
