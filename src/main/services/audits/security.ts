/*
 * Runs security audits against a project and its Git metadata.
 * It inspects repository files and dependency information and returns structured audit findings.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { AuditFinding, AuditReport } from '@shared/types'
import { git, isRepo } from '../git'
import { netFetch } from '../network'
import { getProject } from '../projects'
import { parseLockfile, scanText, scoreFrom, severityFromCvss, type Dependency } from './rules'
import { eachSequential } from '../../sequential'

const TEXT_EXT =
  /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte|py|php|rb|go|java|kt|cs|rs|json|ya?ml|env|ini|toml|xml|html|sh|bash|zsh|properties|conf|cfg|tf|sql)$|(^|\/)(\.env(\..*)?|Dockerfile|docker-compose.*)$/i
const LOCKFILES = /(^|\/)(package-lock\.json|composer\.lock|requirements[^/]*\.txt|poetry\.lock)$/
const MAX_FILE = 1024 * 1024

async function trackedFiles(root: string): Promise<string[]> {
  if (await isRepo(root)) return (await git(root, ['ls-files', '-z'])).split('\0').filter(Boolean)
  return []
}

interface OsvVuln {
  summary?: string
  aliases?: string[]
  database_specific?: { severity?: string }
  affected?: Array<{ ranges?: Array<{ events?: Array<{ fixed?: string }> }> }>
}

async function osv(deps: Dependency[]): Promise<AuditFinding[]> {
  const findings: AuditFinding[] = []
  const starts = Array.from({ length: Math.ceil(deps.length / 500) }, (_, n) => n * 500)
  await eachSequential(starts, async (i) => {
    const chunk = deps.slice(i, i + 500)
    const response = await netFetch('osv-audit', 'https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        queries: chunk.map((d) => ({ package: { ecosystem: d.ecosystem, name: d.name }, version: d.version }))
      }),
      signal: AbortSignal.timeout(30_000)
    })
    if (!response.ok) throw new Error(`OSV: HTTP ${response.status}`)
    const data = (await response.json()) as { results: Array<{ vulns?: Array<{ id: string }> }> }
    const ids = new Map<string, Dependency[]>()
    data.results.forEach((r, j) => r.vulns?.forEach((v) => ids.set(v.id, [...(ids.get(v.id) || []), chunk[j]])))
    const details: Array<OsvVuln | null> = await Promise.all(
      [...ids.keys()].slice(0, 60).map((id) =>
        netFetch('osv-audit', `https://api.osv.dev/v1/vulns/${id}`, { signal: AbortSignal.timeout(15_000) })
          .then((r) => (r.ok ? (r.json() as Promise<OsvVuln>) : null))
          .catch(() => null)
      )
    )
    for (const [index, id] of [...ids.keys()].entries()) {
      const info = details[index]
      for (const dep of ids.get(id) || []) {
        const fixed = info?.affected
          ?.flatMap((a) => a.ranges || [])
          .flatMap((r) => r.events || [])
          .find((e) => e.fixed)?.fixed
        const label = info?.database_specific?.severity
        findings.push({
          id: `osv:${id}:${dep.name}`,
          kind: 'security',
          rule: 'dependency',
          severity: severityFromCvss(undefined, label),
          title: `${dep.name}@${dep.version}: ${info?.summary || id}`,
          detail: `${id}${info?.aliases?.length ? ` (${info.aliases.slice(0, 2).join(', ')})` : ''} — ${dep.ecosystem}, ${dep.source}`,
          file: dep.source,
          help: `https://osv.dev/vulnerability/${id}`,
          fix: fixed
            ? `Zaktualizuj ${dep.name} do ${fixed} lub nowszej.`
            : 'Sprawdź, czy jest wersja z poprawką albo obejście w opisie podatności.'
        })
      }
    }
  })
  return findings
}

export async function auditSecurity(projectId: string): Promise<AuditReport> {
  const project = getProject(projectId)
  const started = Date.now()
  const files = await trackedFiles(project.path)
  const findings: AuditFinding[] = []
  const deps: Dependency[] = []
  let scanned = 0
  for (const file of files) {
    const full = path.join(project.path, file)
    let size = 0
    try {
      size = fs.statSync(full).size
    } catch {
      continue
    }
    if (size > MAX_FILE) continue
    if (LOCKFILES.test(file)) {
      deps.push(...parseLockfile(file, fs.readFileSync(full, 'utf8')))
      continue
    }
    if (!TEXT_EXT.test(file)) continue
    const text = fs.readFileSync(full, 'utf8')
    scanned++
    findings.push(...scanText(file, text, 'secrets'))
    if (!/(^|\/)(test|tests|__tests__|spec|fixtures?)\//.test(file)) findings.push(...scanText(file, text, 'code'))
  }
  if (files.some((f) => /(^|\/)\.env$/.test(f))) {
    findings.push({
      id: 'env-tracked',
      kind: 'security',
      rule: 'env-tracked',
      severity: 'high',
      title: 'Plik .env jest w repozytorium',
      detail: 'Plik z sekretami środowiska jest śledzony przez git.',
      file: '.env',
      fix: 'git rm --cached .env, dodaj .env do .gitignore, a do repo dodaj .env.example bez wartości.'
    })
  }
  let osvError = ''
  if (deps.length) {
    try {
      findings.push(...(await osv(deps)))
    } catch (error) {
      osvError = (error as Error).message
    }
  }
  const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
  findings.sort((a, b) => order[a.severity] - order[b.severity])
  return {
    kind: 'security',
    target: project.name,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    score: scoreFrom(findings),
    findings,
    stats: { pliki: scanned, zależności: deps.length, ...(osvError ? { osv: `niedostępne (${osvError})` } : {}) }
  }
}
