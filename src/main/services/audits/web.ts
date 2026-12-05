/*
 * Runs browser based web audits for a project and collects page accessibility and SEO data.
 * It manages an Electron BrowserWindow and combines browser results with shared audit findings. withPage, the hidden
 * offscreen window behind the `web-audit` network gate, is shared with the visual regression check (visual.ts).
 */
import { BrowserWindow, session } from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import type { AuditFinding, AuditReport, Severity } from '@shared/types'
import { guard, isLoopback, isNetworkOff, isNetworkSwitchOn, netFetch } from '../network'
import { scoreFrom } from './rules'
import { COLLECT_SEO, seoFindings, type SeoData } from './seo'

const requireCjs = createRequire(import.meta.url)
let axeSource: string | undefined
const axe = () => (axeSource ??= fs.readFileSync(requireCjs.resolve('axe-core/axe.min.js'), 'utf8'))

export async function withPage<T>(
  url: string,
  fn: (win: BrowserWindow) => Promise<T>,
  size: { width: number; height: number } = { width: 1366, height: 900 }
): Promise<T> {
  guard('web-audit', url)
  const auditSession = session.fromPartition('audit')
  if (isNetworkSwitchOn())
    auditSession.webRequest.onBeforeRequest((details, callback) =>
      callback({ cancel: !isLoopback(details.url) && !/^(?:data|blob|about|devtools):/.test(details.url) })
    )
  else auditSession.webRequest.onBeforeRequest(null)
  const win = new BrowserWindow({
    show: false,
    width: size.width,
    height: size.height,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, session: auditSession }
  })
  try {
    await Promise.race([
      win.loadURL(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Strona nie załadowała się w 30 s.')), 30_000))
    ])
    await new Promise((r) => setTimeout(r, 1500))
    return await fn(win)
  } finally {
    win.destroy()
  }
}

interface AxeSummary {
  violations: Array<{
    id: string
    impact: string
    help: string
    helpUrl: string
    description: string
    nodes: Array<{ failureSummary?: string; target?: string[] }>
  }>
  incomplete: number
  passes: number
}

const IMPACT: Record<string, Severity> = { critical: 'critical', serious: 'high', moderate: 'medium', minor: 'low' }

const WCAG_FIX: Record<string, string> = {
  'color-contrast': 'Zwiększ kontrast tekstu do co najmniej 4.5:1 (3:1 dla dużego tekstu).',
  'image-alt': 'Dodaj atrybut alt opisujący obraz albo alt="" dla dekoracji.',
  label: 'Powiąż pole z etykietą <label for> albo dodaj aria-label.',
  'button-name': 'Dodaj tekst przycisku albo aria-label.',
  'link-name': 'Dodaj tekst linku albo aria-label.',
  'html-has-lang': 'Dodaj atrybut lang do <html>.',
  'heading-order': 'Nie pomijaj poziomów nagłówków.',
  'target-size': 'Powiększ cel dotyku do co najmniej 24×24 px (WCAG 2.2, 2.5.8).',
  region: 'Umieść treść w punktach orientacyjnych (header, nav, main, footer).',
  'aria-allowed-attr': 'Usuń atrybuty ARIA niedozwolone dla tej roli.'
}

const fetchStatus = async (u: string): Promise<{ status: number; text: string }> => {
  try {
    const r = await netFetch('web-audit', u, { redirect: 'follow', signal: AbortSignal.timeout(8000) })
    return {
      status: r.status,
      text:
        r.headers.get('content-type')?.includes('text') || u.endsWith('.xml') || u.endsWith('.txt')
          ? await r.text()
          : ''
    }
  } catch (error) {
    if (isNetworkOff(error)) throw error
    return { status: 599, text: '' }
  }
}

export async function auditWeb(url: string, kind: 'wcag' | 'seo'): Promise<AuditReport> {
  const started = Date.now()
  if (!/^https?:\/\//.test(url)) url = `http://${url}`
  if (kind === 'wcag') {
    const result: AxeSummary = await withPage(url, async (win) => {
      await win.webContents.executeJavaScript(axe())
      return win.webContents.executeJavaScript(
        `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] }, resultTypes: ['violations','incomplete'] })
          .then(r => ({ violations: r.violations, incomplete: r.incomplete.length, passes: r.passes.length }))`
      )
    })
    const findings: AuditFinding[] = result.violations.flatMap((v) =>
      v.nodes.slice(0, 8).map((node, i) => ({
        id: `wcag:${v.id}:${i}`,
        kind: 'wcag',
        rule: v.id,
        severity: IMPACT[v.impact] || 'medium',
        title: v.help,
        detail: (node.failureSummary || '').replace(/\n\s*/g, ' · ').slice(0, 300),
        target: (node.target || []).join(' '),
        help: v.helpUrl,
        fix: WCAG_FIX[v.id] || v.description
      }))
    )
    return {
      kind,
      target: url,
      startedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started,
      score: scoreFrom(findings),
      findings,
      stats: {
        reguły_naruszone: result.violations.length,
        elementy: findings.length,
        do_sprawdzenia: result.incomplete,
        zaliczone: result.passes
      }
    }
  }
  const data: SeoData & { internalLinks: string[] } = await withPage(url, (win) =>
    win.webContents.executeJavaScript(COLLECT_SEO)
  )
  const origin = new URL(data.url).origin
  const robots = await fetchStatus(`${origin}/robots.txt`)
  data.robotsTxt = {
    status: robots.status,
    disallowAll: /^user-agent:\s*\*\s*\n(?:.*\n)*?disallow:\s*\/\s*$/im.test(robots.text),
    sitemap: /^sitemap:\s*(\S+)/im.exec(robots.text)?.[1]
  }
  const sitemap = await fetchStatus(data.robotsTxt.sitemap || `${origin}/sitemap.xml`)
  data.sitemap = { status: sitemap.status, urls: (sitemap.text.match(/<loc>/g) || []).length }
  const checks = await Promise.all(
    data.internalLinks.map(async (u) => ({ url: u, status: (await fetchStatus(u)).status }))
  )
  data.brokenLinks = checks.filter((c) => c.status >= 400)
  const findings = seoFindings(data)
  return {
    kind,
    target: data.url,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    score: scoreFrom(findings),
    findings,
    stats: {
      tytuł: data.title.length,
      opis: data.description.length,
      nagłówki: data.headings.length,
      obrazy: data.images,
      linki: data.links,
      'waga [KB]': data.transferKb,
      'ładowanie [ms]': data.loadMs,
      'mapa strony': data.sitemap.urls
    }
  }
}

export function auditToPrompt(report: AuditReport, ids: string[]): string {
  const chosen = report.findings.filter((f) => !ids.length || ids.includes(f.id))
  const label = { security: 'bezpieczeństwa', wcag: 'dostępności (WCAG 2.2 AA)', seo: 'SEO' }[report.kind]
  const lines = chosen.slice(0, 40).map((f, i) => {
    const where = f.file ? ` [${f.file}${f.line ? `:${f.line}` : ''}]` : f.target ? ` [${f.target}]` : ''
    return `${i + 1}. (${f.severity}) ${f.title}${where} — ${f.detail.split('\n')[0]}${f.fix ? ` Propozycja: ${f.fix}` : ''}`
  })
  return [
    `Audyt ${label} dla ${report.target} znalazł ${chosen.length} problemów. Popraw je w kodzie, zaczynając od najpoważniejszych:`,
    ...lines,
    'Przy każdej poprawce sprawdź, czy nie psujesz zachowania. Na końcu wypisz, co poprawiłeś, a czego nie (i dlaczego). Bez commita.'
  ].join('\n')
}
