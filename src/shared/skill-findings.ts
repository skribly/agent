/*
 * The findings file of an agent-skills skill run, read as data: `.skribly/findings/<skill>.json`, version 1, the shape
 * of agent-skills `schema/findings.schema.json` (written by the review and security-audit skills). `sanitizeFindings`
 * keeps a file only when it has that shape and drops a finding with an absolute path or `..`, an unknown severity or
 * text over the limits, so the review view never shows a path outside the project. `findingsForFile` lists the findings
 * of one diff file, worst first, with the skill that reported each.
 */
export const FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number]

export interface SkillFinding {
  severity: FindingSeverity
  file: string
  line: number | null
  message: string
  fix: string | null
}

export interface SkillFindings {
  skill: string
  createdAt: string
  base: string | null
  verdict: string | null
  findings: SkillFinding[]
}

export interface FindingsRead {
  reports: SkillFindings[]
  skipped: { file: string; reason: 'too-big' | 'not-json' | 'wrong-shape' | 'name-mismatch' }[]
}

export const FINDINGS_LIMITS = { findings: 500, text: 500 }
const SKILL = /^[a-z0-9][a-z0-9-]{0,63}$/

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const optionalText = (v: unknown, max = FINDINGS_LIMITS.text): string | null | undefined =>
  v === null ? null : typeof v === 'string' && v.length <= max ? v : undefined

export function safeProjectPath(file: unknown): file is string {
  if (typeof file !== 'string' || !file || file.length > 400) return false
  if (file.startsWith('/') || file.startsWith('\\') || /^[a-zA-Z]:/.test(file)) return false
  return !file.split(/[\\/]/).includes('..')
}

function sanitizeFinding(raw: unknown): SkillFinding | null {
  if (!isObject(raw)) return null
  const severity = FINDING_SEVERITIES.find((s) => s === raw.severity)
  const line =
    raw.line === null
      ? null
      : Number.isInteger(raw.line) && (raw.line as number) >= 1
        ? (raw.line as number)
        : undefined
  const fix = optionalText(raw.fix)
  const message = typeof raw.message === 'string' ? raw.message.trim() : ''
  if (!severity || !safeProjectPath(raw.file) || line === undefined || fix === undefined) return null
  if (!message || message.length > FINDINGS_LIMITS.text) return null
  return { severity, file: raw.file.replace(/\\/g, '/'), line, message, fix }
}

export function sanitizeFindings(raw: unknown): SkillFindings | null {
  if (!isObject(raw) || raw.version !== 1) return null
  if (typeof raw.skill !== 'string' || !SKILL.test(raw.skill)) return null
  if (typeof raw.createdAt !== 'string' || Number.isNaN(Date.parse(raw.createdAt))) return null
  const base = optionalText(raw.base, 200)
  const verdict = optionalText(raw.verdict)
  if (base === undefined || verdict === undefined || !Array.isArray(raw.findings)) return null
  const findings = raw.findings
    .slice(0, FINDINGS_LIMITS.findings)
    .map(sanitizeFinding)
    .filter((f): f is SkillFinding => f !== null)
  return { skill: raw.skill, createdAt: raw.createdAt, base, verdict, findings }
}

export interface FileFinding extends SkillFinding {
  skill: string
}

const rank = (s: FindingSeverity) => FINDING_SEVERITIES.indexOf(s)

export function findingsForFile(reports: SkillFindings[], file: string): FileFinding[] {
  const out: FileFinding[] = []
  for (const r of reports)
    for (const f of r.findings) if (f.file === file) out.push(Object.assign({ skill: r.skill }, f))
  return out.toSorted((a, b) => rank(a.severity) - rank(b.severity) || (a.line ?? 0) - (b.line ?? 0))
}
