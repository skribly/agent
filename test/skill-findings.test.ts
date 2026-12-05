/*
 * Tests for the findings files of agent-skills runs: the shape check (version, skill name, dates, severities, paths
 * outside the project, text limits), the findings of one diff file worst first, and the reader of
 * .skribly/findings/ on a temporary folder (a good file, a broken one, one too big, one under another skill's name,
 * a findings folder that is a link out of the project).
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findingsForFile, safeProjectPath, sanitizeFindings } from '../src/shared/skill-findings'
import { FINDINGS_FILE_LIMITS, readSkillFindings } from '../src/main/services/skill-findings'

const report = (over: Record<string, unknown> = {}) => ({
  version: 1,
  skill: 'review',
  createdAt: '2026-11-20T18:00:00.000Z',
  base: 'develop',
  verdict: 'changes requested',
  findings: [
    { severity: 'low', file: 'src/a.ts', line: 9, message: 'unused import', fix: 'remove it' },
    { severity: 'high', file: 'src/a.ts', line: 3, message: 'SQL built from input', fix: 'use a parameter' },
    { severity: 'medium', file: 'src/b.ts', line: null, message: 'no test', fix: null }
  ],
  ...over
})

describe('sanitizeFindings', () => {
  it('keeps a file of the version 1 shape', () => {
    const r = sanitizeFindings(report())
    expect(r?.skill).toBe('review')
    expect(r?.findings).toHaveLength(3)
  })

  it('refuses another version, a bad skill name or a bad date', () => {
    expect(sanitizeFindings(report({ version: 2 }))).toBeNull()
    expect(sanitizeFindings(report({ skill: '../x' }))).toBeNull()
    expect(sanitizeFindings(report({ createdAt: 'yesterday' }))).toBeNull()
    expect(sanitizeFindings(report({ findings: 'none' }))).toBeNull()
    expect(sanitizeFindings([])).toBeNull()
  })

  it('drops findings outside the project or of an unknown shape', () => {
    const bad = [
      { severity: 'high', file: '/etc/passwd', line: 1, message: 'x', fix: null },
      { severity: 'high', file: '../up.ts', line: 1, message: 'x', fix: null },
      { severity: 'high', file: 'C:\\win.ts', line: 1, message: 'x', fix: null },
      { severity: 'urgent', file: 'a.ts', line: 1, message: 'x', fix: null },
      { severity: 'low', file: 'a.ts', line: 0, message: 'x', fix: null },
      { severity: 'low', file: 'a.ts', line: 1, message: ' ', fix: null },
      { severity: 'low', file: 'a.ts', line: 1, message: 'x'.repeat(501), fix: null }
    ]
    const ok = { severity: 'info', file: 'docs\\a.md', line: 2, message: 'typo', fix: 'fix it' }
    expect(sanitizeFindings(report({ findings: [...bad, ok] }))?.findings).toEqual([{ ...ok, file: 'docs/a.md' }])
    expect(safeProjectPath('src/ok.ts')).toBe(true)
  })
})

describe('findingsForFile', () => {
  it('lists the findings of one file worst first with their skill', () => {
    const reports = [report(), report({ skill: 'security-audit' })].map(sanitizeFindings).filter((r) => r !== null)
    const list = findingsForFile(reports, 'src/a.ts')
    expect(list.map((f) => `${f.severity}:${f.line}:${f.skill}`)).toEqual([
      'high:3:review',
      'high:3:security-audit',
      'low:9:review',
      'low:9:security-audit'
    ])
    expect(findingsForFile(reports, 'src/none.ts')).toEqual([])
  })
})

describe('readSkillFindings', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('reads the good files and names why the others are skipped', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-findings-'))
    const at = path.join(dir, '.skribly', 'findings')
    mkdirSync(at, { recursive: true })
    writeFileSync(path.join(at, 'review.json'), JSON.stringify(report()))
    writeFileSync(path.join(at, 'broken.json'), '{')
    writeFileSync(path.join(at, 'other.json'), JSON.stringify(report({ version: 3 })))
    writeFileSync(path.join(at, 'renamed.json'), JSON.stringify(report()))
    writeFileSync(path.join(at, 'big.json'), 'x'.repeat(FINDINGS_FILE_LIMITS.bytes + 1))
    writeFileSync(path.join(at, 'notes.txt'), 'ignored')
    const r = await readSkillFindings(dir)
    expect(r.reports.map((x) => x.skill)).toEqual(['review'])
    expect(r.skipped).toEqual([
      { file: 'big.json', reason: 'too-big' },
      { file: 'broken.json', reason: 'not-json' },
      { file: 'other.json', reason: 'wrong-shape' },
      { file: 'renamed.json', reason: 'name-mismatch' }
    ])
  })

  it('does not read a findings folder that is a link out of the project', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-findings-'))
    const outside = mkdtempSync(path.join(tmpdir(), 'agent-findings-out-'))
    try {
      writeFileSync(path.join(outside, 'review.json'), JSON.stringify(report()))
      mkdirSync(path.join(dir, '.skribly'))
      symlinkSync(outside, path.join(dir, '.skribly', 'findings'), 'junction')
      expect(await readSkillFindings(dir)).toEqual({ reports: [], skipped: [] })
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('returns nothing for a project without findings', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-findings-'))
    expect(await readSkillFindings(dir)).toEqual({ reports: [], skipped: [] })
  })
})
