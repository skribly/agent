/*
 * Tests for the two small helpers of the Extensions tab: the rough token estimate shown next to rules, prompts and
 * skills (and summed for the additions that are switched on), and the read-only check action that repeats the save
 * checks, plus the skill and MCP specific ones, without changing the store, starting a server or running a command.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { additionTokens, checkReport, enabledTokens, estimateTokens } from '../src/shared/additions'
import { createAdditionsStore, type ProjectRef } from '../src/main/services/additions-store'

let tmp: string
let project: ProjectRef
let n = 0
const known = (id: string) => ['claude', 'codex'].includes(id)
const scope = { kind: 'agents' as const }
const make = () =>
  createAdditionsStore({
    userRoot: path.join(tmp, 'data'),
    knownAgent: known,
    now: () => new Date('2026-11-11T10:00:00Z'),
    newId: () => `id${++n}`
  })
const skillDir = (body: string, extra?: Record<string, string>) => {
  const dir = path.join(tmp, `skill${++n}`)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), body)
  for (const [f, c] of Object.entries(extra ?? {})) fs.writeFileSync(path.join(dir, f), c)
  return dir
}
const GOOD = '---\nname: review\ndescription: Reviews a diff\n---\nRead the diff.\n'

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-cost-'))
  project = { id: 'p1', path: path.join(tmp, 'repo') }
  fs.mkdirSync(project.path, { recursive: true })
  n = 0
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('token estimate', () => {
  it('divides characters by four and rounds up', () => {
    expect(estimateTokens(0)).toBe(0)
    expect(estimateTokens(1)).toBe(1)
    expect(estimateTokens(4)).toBe(1)
    expect(estimateTokens(5)).toBe(2)
    expect(estimateTokens(400)).toBe(100)
  })

  it('estimates rules and prompts from the text, skills from SKILL.md, and nothing for MCP and commands', () => {
    expect(additionTokens({ kind: 'rule', text: 'a'.repeat(40) })).toBe(10)
    expect(additionTokens({ kind: 'prompt', text: 'abcde' })).toBe(2)
    expect(additionTokens({ kind: 'skill' }, 81)).toBe(21)
    expect(additionTokens({ kind: 'skill' })).toBeUndefined()
    expect(additionTokens({ kind: 'mcp' })).toBeUndefined()
    expect(additionTokens({ kind: 'command', text: 'npm test' })).toBeUndefined()
  })

  it('sums only the additions that are switched on', () => {
    expect(
      enabledTokens([
        { enabled: true, tokens: 10 },
        { enabled: false, tokens: 100 },
        { enabled: true },
        { enabled: true, tokens: 5 }
      ])
    ).toBe(15)
  })

  it('leaves prompts out of the sum because they are sent on request, not added to every task', () => {
    expect(
      enabledTokens([
        { kind: 'prompt', enabled: true, tokens: 20 },
        { kind: 'rule', enabled: true, tokens: 19 },
        { kind: 'skill', enabled: true, tokens: 620 }
      ])
    ).toBe(639)
  })

  it('is attached to every listed item and follows the switches of a project', () => {
    const store = make()
    const rule = store.save({ kind: 'rule', scope, name: 'Short', text: 'x'.repeat(100) }, project)
    store.save({ kind: 'mcp', scope, name: 'srv', mcp: { transport: 'stdio', command: 'npx' } }, project)
    const skill = store.save({ kind: 'skill', scope, name: 'review', skillFolder: skillDir(GOOD) }, project)
    const before = store.list(project)
    expect(before.find((i) => i.id === rule.id)?.tokens).toBe(25)
    expect(before.find((i) => i.kind === 'mcp')?.tokens).toBeUndefined()
    expect(before.find((i) => i.id === skill.id)?.tokens).toBe(estimateTokens(GOOD.length))
    expect(enabledTokens(before)).toBe(0)
    store.setEnabled(rule.id, project.id, true, project)
    expect(enabledTokens(store.list(project))).toBe(25)
  })
})

describe('check report', () => {
  it('passes a valid rule and an MCP entry of each transport', () => {
    expect(checkReport({ kind: 'rule', scope, name: 'A', text: 'Be brief.' }, known)).toMatchObject({
      ok: true,
      problems: []
    })
    const stdio = checkReport(
      { kind: 'mcp', scope, name: 'srv', mcp: { transport: 'stdio', command: 'npx', args: ['-y', 'x'] } },
      known
    )
    expect(stdio.ok).toBe(true)
    expect(stdio.passed).toContain('Polecenie serwera MCP jest poprawnie zapisane.')
    const http = checkReport(
      { kind: 'mcp', scope, name: 'srv', mcp: { transport: 'http', url: 'https://example.com/mcp' } },
      known
    )
    expect(http.passed).toContain('Adres serwera MCP jest poprawnie zapisany.')
  })

  it('reports a malformed MCP command or address', () => {
    const noCommand = checkReport({ kind: 'mcp', scope, name: 'srv', mcp: { transport: 'stdio', command: ' ' } }, known)
    expect(noCommand).toEqual({ ok: false, passed: [], problems: ['Podaj polecenie serwera MCP.'] })
    const badUrl = checkReport({ kind: 'mcp', scope, name: 'srv', mcp: { transport: 'http', url: 'ftp://x' } }, known)
    expect(badUrl.problems).toEqual(['Podaj adres http(s) serwera MCP.'])
  })

  it('refuses a secret in a rule and in an MCP address', () => {
    const rule = checkReport(
      { kind: 'rule', scope, name: 'A', text: `key ${'sk-'}${'ant-'}abcdefghijklmnopqrstuvwxyz` },
      known
    )
    expect(rule.ok).toBe(false)
    expect(rule.problems[0]).toMatch(/^Odmowa/)
    const url = checkReport(
      {
        kind: 'mcp',
        scope,
        name: 'srv',
        mcp: { transport: 'http', url: `https://x.io/mcp?${'tok'}${'en'}=abcdefghijkl123` }
      },
      known
    )
    expect(url.problems[0]).toMatch(/^Odmowa/)
  })

  it('reports an unknown agent scope and an empty text', () => {
    expect(checkReport({ kind: 'rule', scope: { kind: 'agent', id: 'nope' }, name: 'A', text: 'x' }, known).ok).toBe(
      false
    )
    expect(checkReport({ kind: 'prompt', scope, name: 'A', text: '  ' }, known).problems).toEqual([
      'Podaj treść dodatku.'
    ])
  })
})

const snapshot = () =>
  JSON.stringify(
    [tmp].flatMap(function walk(d: string): string[] {
      return fs
        .readdirSync(d, { withFileTypes: true })
        .flatMap((e) =>
          e.isDirectory()
            ? walk(path.join(d, e.name))
            : [path.join(d, e.name), fs.readFileSync(path.join(d, e.name), 'utf8')]
        )
    })
  )

describe('check of a stored addition', () => {
  it('passes a good skill and names every step', () => {
    const store = make()
    const skill = store.save({ kind: 'skill', scope, name: 'review', skillFolder: skillDir(GOOD) }, project)
    const result = store.check(skill.id, project)
    expect(result.ok).toBe(true)
    expect(result.passed).toEqual(
      expect.arrayContaining(['Plik SKILL.md istnieje.', 'SKILL.md ma nazwę.', 'SKILL.md ma opis.'])
    )
  })

  it('reports a skill without a name and a description in SKILL.md', () => {
    const store = make()
    const skill = store.save({ kind: 'skill', scope, name: 'bare', skillFolder: skillDir('Just text.\n') }, project)
    const result = store.check(skill.id, project)
    expect(result.ok).toBe(false)
    expect(result.problems).toEqual([
      'W SKILL.md brakuje nazwy (pole name w nagłówku).',
      'W SKILL.md brakuje opisu (pole description w nagłówku).'
    ])
  })

  it('reports a skill whose SKILL.md went missing from the store', () => {
    const store = make()
    const skill = store.save(
      { kind: 'skill', scope, name: 'review', skillFolder: skillDir(GOOD, { 'a.md': 'x' }) },
      project
    )
    fs.rmSync(path.join(tmp, 'data', 'skills', skill.id, 'SKILL.md'))
    expect(store.check(skill.id, project).problems).toContain('W folderze skilla brakuje pliku SKILL.md.')
  })

  it('reports a stored skill file that grew past the limit or holds a secret', () => {
    const store = make()
    const skill = store.save({ kind: 'skill', scope, name: 'review', skillFolder: skillDir(GOOD) }, project)
    const file = path.join(tmp, 'data', 'skills', skill.id, 'leak.md')
    fs.writeFileSync(file, `token = ${'gh'}${'p_'}abcdefghijklmnopqrstuvwxyz0123456789`)
    expect(store.check(skill.id, project).problems[0]).toMatch(/^Odmowa/)
    fs.writeFileSync(file, 'x'.repeat(512 * 1024 + 1))
    expect(store.check(skill.id, project).problems).toEqual(['Folder skilla jest za duży.'])
  })

  it('checks a stored MCP entry and a rule, and rejects an unknown id', () => {
    const store = make()
    const mcp = store.save({ kind: 'mcp', scope, name: 'srv', mcp: { transport: 'sse', url: 'https://x.io/sse' } })
    expect(store.check(mcp.id).ok).toBe(true)
    const rule = store.save({ kind: 'rule', scope, name: 'A', text: 'Be brief.' })
    expect(store.check(rule.id).ok).toBe(true)
    expect(() => store.check('u-missing')).toThrow('Nie znaleziono dodatku do sprawdzenia.')
  })

  it('changes nothing in the store or in the project', () => {
    const store = make()
    const skill = store.save({ kind: 'skill', scope, name: 'review', skillFolder: skillDir(GOOD) }, project)
    store.save({ kind: 'mcp', scope, name: 'srv', mcp: { transport: 'stdio', command: 'npx' } }, project)
    const before = snapshot()
    const listed = JSON.stringify(store.list(project))
    for (const item of store.list(project)) store.check(item.id, project)
    expect(skill.id).toBeTruthy()
    expect(snapshot()).toBe(before)
    expect(JSON.stringify(store.list(project))).toBe(listed)
  })
})
