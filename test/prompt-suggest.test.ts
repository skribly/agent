/*
 * The ranking of the prompt suggestions and the saved prompt library of shared/prompt-suggest.ts, plus the context
 * starters of the renderer.
 *
 * Ranking: an empty input lists the starters and the newest saved prompts with nothing marked; a slash lists skills
 * and agent commands with the first marked, prefix matches before segment and substring matches, a skill replacing a
 * command of the same name; free text matches saved prompts word by word, the project's own first, and a text of
 * several lines gets no list. Library: normalizing a broken or oversized settings value, saving, editing in place,
 * deleting, the project scope and the parsing of the agent-skills CLI JSON.
 */
import { describe, expect, it } from 'vitest'
import {
  LIBRARY_LIMIT,
  TITLE_LIMIT,
  normalizePrompts,
  projectSkillsFrom,
  promptTitle,
  promptsFor,
  removePrompt,
  suggestPrompts,
  upsertPrompt,
  type SavedPrompt,
  type SuggestInput
} from '../src/shared/prompt-suggest'
import { contextStarters } from '../src/renderer/src/lib/prompt-starters'
import type { AgentCommand } from '../src/shared/types'

const saved = (id: string, title: string, text: string, updatedAt: string, projectId?: string): SavedPrompt => ({
  id,
  title,
  text,
  updatedAt,
  ...(projectId ? { projectId } : {})
})

const commands: AgentCommand[] = [
  { name: 'clear', description: 'Start a new conversation', source: 'builtin' },
  { name: 'review', description: 'Builtin review', source: 'builtin' },
  { name: 'plugin:release', description: 'Ship it', source: 'plugin' }
]

const skills = [
  { name: 'commit', title: 'Commit', description: 'Commit message in the project style' },
  { name: 'review', title: 'Review', description: 'Review the diff' },
  { name: 'test-loop', title: 'Test loop', description: 'Run tests until green' }
]

const library = [
  saved('a', 'Fix flaky test', 'Find why the test is flaky and fix it', '2026-11-10T10:00:00Z'),
  saved('b', 'Write release notes', 'Write the release notes from the changelog', '2026-11-12T10:00:00Z'),
  saved('c', 'Demo timetable review', 'Review the timetable flow of the demo', '2026-11-01T10:00:00Z', 'p1'),
  saved('d', 'Other project prompt', 'Fix something elsewhere', '2026-11-15T10:00:00Z', 'p2')
]

const input = (text: string, extra: Partial<SuggestInput> = {}): SuggestInput => ({
  text,
  skills,
  commands,
  saved: library,
  starters: [],
  projectId: 'p1',
  ...extra
})

describe('suggestPrompts', () => {
  it('lists starters first and then the newest saved prompts of the project on an empty input, nothing marked', () => {
    const starters = contextStarters({ context: { changes: 2 }, skills: [], prefix: '/' })
    const r = suggestPrompts(input('', { starters }))
    expect(r.mode).toBe('empty')
    expect(r.autoActive).toBe(false)
    expect(r.items.map((s) => s.id)).toEqual(['starter:review', 'starter:commit', 'saved:c', 'saved:b', 'saved:a'])
    expect(r.items.some((s) => s.id === 'saved:d')).toBe(false)
  })

  it('shows nothing on an empty input without starters or saved prompts', () => {
    expect(suggestPrompts(input('   ', { saved: [] }))).toEqual({ mode: 'none', items: [], autoActive: false })
  })

  it('ranks skills and commands after a slash and marks the first', () => {
    const r = suggestPrompts(input('/re'))
    expect(r.mode).toBe('slash')
    expect(r.autoActive).toBe(true)
    expect(r.items.map((s) => s.id)).toEqual(['skill:review', 'command:plugin:release', 'skill:test-loop'])
    expect(r.items[0]).toMatchObject({ label: '/review', detail: 'Review the diff', insert: '/review ' })
  })

  it('lets a skill replace the agent command of the same name', () => {
    const r = suggestPrompts(input('/'))
    expect(r.items.filter((s) => s.label === '/review')).toHaveLength(1)
    expect(r.items.map((s) => s.id)).toEqual([
      'skill:commit',
      'skill:review',
      'skill:test-loop',
      'command:clear',
      'command:plugin:release'
    ])
  })

  it('matches the segment after a colon, a substring and the description in that order', () => {
    expect(suggestPrompts(input('/rel')).items.map((s) => s.id)).toEqual(['command:plugin:release'])
    expect(suggestPrompts(input('/ear')).items.map((s) => s.id)).toEqual(['command:clear'])
    const byDescription = suggestPrompts(input('/green'))
    expect(byDescription.items.map((s) => s.id)).toEqual(['skill:test-loop'])
  })

  it('uses the dollar prefix of Codex for skills but keeps the slash for agent commands', () => {
    const r = suggestPrompts(input('/c', { prefix: '$' }))
    expect(r.items.map((s) => s.insert)).toEqual(['$commit ', '/clear '])
  })

  it('returns an empty slash list when nothing matches', () => {
    expect(suggestPrompts(input('/zzz'))).toEqual({ mode: 'slash', items: [], autoActive: false })
  })

  it('matches saved prompts word by word on free text, nothing marked, the project first', () => {
    const r = suggestPrompts(input('fix'))
    expect(r.mode).toBe('text')
    expect(r.autoActive).toBe(false)
    expect(r.items.map((s) => s.id)).toEqual(['saved:a'])
    const review = suggestPrompts(input('review demo'))
    expect(review.items.map((s) => s.id)).toEqual(['saved:c'])
    expect(review.items[0].scope).toBe('project')
    const words = suggestPrompts(input('notes release'))
    expect(words.items.map((s) => s.id)).toEqual(['saved:b'])
  })

  it('prefers a title match over a match in the text only', () => {
    const r = suggestPrompts(
      input('the', { saved: [library[1], saved('e', 'The plan', 'Plan it', '2026-01-01T00:00:00Z')] })
    )
    expect(r.items.map((s) => s.id)).toEqual(['saved:e', 'saved:b'])
  })

  it('offers nothing for one character, several lines or the text already in the input', () => {
    expect(suggestPrompts(input('f')).mode).toBe('none')
    expect(suggestPrompts(input('fix\nflaky')).mode).toBe('none')
    expect(suggestPrompts(input('Find why the test is flaky and fix it')).mode).toBe('none')
  })

  it('cuts the list to the limit', () => {
    expect(suggestPrompts(input('/', { limit: 2 })).items).toHaveLength(2)
  })
})

describe('contextStarters', () => {
  it('builds the starters from the task, a failing check, the changes and the open file', () => {
    const s = contextStarters({
      context: {
        changes: 1,
        task: { key: 'DEMO-12', title: 'List', stage: 'implementacja', dir: '.skribly/tasks/DEMO-12' },
        failing: { title: 'npm test', kind: 'terminal' }
      },
      openFile: 'src/list.ts',
      skills: [],
      prefix: '/'
    })
    expect(s.map((x) => x.id)).toEqual([
      'starter:task',
      'starter:failing',
      'starter:review',
      'starter:commit',
      'starter:explain',
      'starter:tests'
    ])
    expect(s[0].insert).toContain('.skribly/tasks/DEMO-12/STATE.md')
    expect(s[1].insert).toContain('npm test')
    expect(s[4].insert).toContain('src/list.ts')
    expect(s[4].detail).toBe('list.ts')
  })

  it('uses the project skills with the agent prefix when they are installed', () => {
    const s = contextStarters({
      context: { changes: 3, task: { key: 'T-1', title: 'One', stage: 'analiza', dir: '.skribly/tasks/T-1' } },
      skills: ['task', 'review', 'commit'],
      prefix: '$'
    })
    expect(s.map((x) => x.insert)).toEqual(['$task T-1', '$review', '$commit'])
  })

  it('offers nothing without a context or an open file', () => {
    expect(contextStarters({ skills: [], prefix: '/' })).toEqual([])
    expect(contextStarters({ context: { changes: 0 }, skills: [], prefix: '/' })).toEqual([])
  })
})

describe('prompt library', () => {
  it('normalizes a missing or broken value to suggestions on and an empty library', () => {
    expect(normalizePrompts(undefined)).toEqual({ suggestions: true, library: [] })
    expect(normalizePrompts('x')).toEqual({ suggestions: true, library: [] })
    expect(normalizePrompts({ suggestions: false, library: 'no' })).toEqual({ suggestions: false, library: [] })
  })

  it('drops malformed and duplicate entries, fills a title, cuts long values and sorts newest first', () => {
    const r = normalizePrompts({
      library: [
        { id: 'x', text: '  ' },
        { text: 'no id' },
        null,
        { id: 'a', title: '', text: 'First line\nsecond', updatedAt: '2026-01-01T00:00:00Z' },
        { id: 'a', title: 'dup', text: 'dup', updatedAt: '2026-02-01T00:00:00Z' },
        { id: 'b', title: 'T'.repeat(500), text: 'B', projectId: 'p1', updatedAt: '2026-03-01T00:00:00Z' }
      ]
    })
    expect(r.library.map((p) => p.id)).toEqual(['b', 'a'])
    expect(r.library[1].title).toBe('First line')
    expect(r.library[0].title).toHaveLength(TITLE_LIMIT)
    expect(r.library[0].projectId).toBe('p1')
  })

  it('keeps at most the library limit', () => {
    const many = Array.from({ length: LIBRARY_LIMIT + 5 }, (_, i) => ({
      id: `p${i}`,
      title: `P${i}`,
      text: 'x',
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()
    }))
    expect(normalizePrompts({ library: many }).library).toHaveLength(LIBRARY_LIMIT)
  })

  it('saves a new prompt first, edits one in place and deletes it', () => {
    let n = 0
    const id = () => `new-${++n}`
    const added = upsertPrompt(library, { title: '', text: 'Explain the module' }, '2026-11-19T10:00:00Z', id)
    expect(added[0]).toEqual({
      id: 'new-1',
      title: 'Explain the module',
      text: 'Explain the module',
      updatedAt: '2026-11-19T10:00:00Z'
    })
    expect(added).toHaveLength(library.length + 1)
    const edited = upsertPrompt(
      added,
      { id: 'a', title: 'Flaky', text: 'New text', projectId: 'p1' },
      '2026-11-19T11:00:00Z',
      id
    )
    expect(edited).toHaveLength(added.length)
    expect(edited[0]).toMatchObject({ id: 'a', title: 'Flaky', text: 'New text', projectId: 'p1' })
    expect(removePrompt(edited, 'a').some((p) => p.id === 'a')).toBe(false)
  })

  it('refuses an empty prompt', () => {
    expect(() => upsertPrompt([], { title: 'x', text: '   ' }, '2026-11-19T10:00:00Z', () => 'id')).toThrow(
      'Prompt nie może być pusty.'
    )
  })

  it('shows global prompts and the prompts of the project, the project first', () => {
    expect(promptsFor(library, 'p1').map((p) => p.id)).toEqual(['c', 'b', 'a'])
    expect(promptsFor(library).map((p) => p.id)).toEqual(['b', 'a'])
  })

  it('makes a short title from the first line', () => {
    expect(promptTitle('  Hello\nworld')).toBe('Hello')
    expect(promptTitle('x'.repeat(80))).toHaveLength(60)
  })
})

describe('projectSkillsFrom', () => {
  it('keeps installed skills that are not switched off, with the manifest description', () => {
    const manifest = {
      skills: [
        { name: 'commit', title: 'Commit', description: 'Commit in the project style' },
        { name: 'review', title: 'Review', description: 'Review the diff' },
        { name: 'seo-audit', title: 'SEO', description: 'Audit' }
      ]
    }
    const project = {
      rows: [
        { name: 'review', installed: true, state: 'fits' },
        { name: 'commit', installed: true, state: 'enabled' },
        { name: 'seo-audit', installed: true, state: 'disabled' },
        { name: 'docs-sync', installed: false, state: 'fits' },
        { name: 'local', installed: true, state: 'left out' }
      ]
    }
    expect(projectSkillsFrom(manifest, project)).toEqual([
      { name: 'commit', title: 'Commit', description: 'Commit in the project style' },
      { name: 'local', title: 'local', description: '' },
      { name: 'review', title: 'Review', description: 'Review the diff' }
    ])
  })

  it('returns nothing for output it does not understand', () => {
    expect(projectSkillsFrom(undefined, undefined)).toEqual([])
    expect(projectSkillsFrom({ skills: 'x' }, { rows: [] })).toEqual([])
    expect(projectSkillsFrom({ skills: [] }, { rows: [{ name: 1, installed: true }] })).toEqual([])
  })
})
