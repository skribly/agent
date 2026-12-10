/*
 * Tests the AGENTS.md copy in TASK.md: an agent that reads AGENTS.md itself gets none, Claude Code gets one unless
 * CLAUDE.md imports AGENTS.md, a long file is cut with a note, a missing file or a link gives nothing, taskMarkdown
 * places the copy before the extension rules, and the tracker rewrite keeps both sections from the first heading.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Task } from '../src/shared/types'
import {
  AGENTS_MD_MAX,
  keptTail,
  PROJECT_RULES_HEADING,
  projectRulesMarkdown,
  readsAgentsMd
} from '../src/main/services/project-rules'
import { taskMarkdown } from '../src/main/services/tasks'

let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-rules-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const task: Task = {
  key: 'ABC-1',
  trackerId: 'jira-1',
  trackerKind: 'jira',
  title: 'Logowanie',
  status: 'To Do',
  url: 'https://jira.example/browse/ABC-1',
  updated: '2026-10-01T10:00:00Z',
  labels: []
}

describe('readsAgentsMd', () => {
  it('knows the agents that read AGENTS.md and Claude Code with the import line', () => {
    expect(readsAgentsMd('codex', dir)).toBe(true)
    expect(readsAgentsMd('gemini', dir)).toBe(false)
    expect(readsAgentsMd('claude', dir)).toBe(false)
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Claude\n\n@AGENTS.md\n')
    expect(readsAgentsMd('claude', dir)).toBe(true)
  })
})

describe('projectRulesMarkdown', () => {
  it('copies AGENTS.md for an agent that does not read it and nothing for one that does', () => {
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Rules\n\n- npm test before a commit\n')
    const md = projectRulesMarkdown(dir, 'claude')
    expect(md.startsWith(PROJECT_RULES_HEADING)).toBe(true)
    expect(md).toContain('- npm test before a commit')
    expect(projectRulesMarkdown(dir, 'codex')).toBe('')
  })

  it('cuts a long file with a note', () => {
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'x'.repeat(AGENTS_MD_MAX + 50))
    const md = projectRulesMarkdown(dir, 'gemini')
    expect(md).toContain(`przycięte do ${AGENTS_MD_MAX} znaków`)
    expect(md).not.toContain('x'.repeat(AGENTS_MD_MAX + 1))
  })

  it('gives nothing without AGENTS.md or when it is a link', () => {
    expect(projectRulesMarkdown(dir, 'claude')).toBe('')
    const outside = path.join(dir, 'outside.md')
    const project = path.join(dir, 'project')
    fs.mkdirSync(project)
    fs.writeFileSync(outside, 'secret notes')
    fs.symlinkSync(outside, path.join(project, 'AGENTS.md'))
    expect(projectRulesMarkdown(project, 'claude')).toBe('')
  })
})

describe('TASK.md with the AGENTS.md copy', () => {
  it('puts the copy before the extension rules and keeps both on a rewrite', () => {
    const copy = `${PROJECT_RULES_HEADING}\n\nRules`
    const md = taskMarkdown(task, [{ name: 'Ext', text: 'Do X' }], '', copy)
    const at = md.indexOf(PROJECT_RULES_HEADING)
    expect(at).toBeGreaterThan(md.indexOf('## Opis'))
    expect(at).toBeLessThan(md.indexOf('## Dodatkowe zasady (rozszerzenia Skribly)'))
    const tail = keptTail(md, [PROJECT_RULES_HEADING, '## Dodatkowe zasady (rozszerzenia Skribly)'])
    expect(tail.startsWith(PROJECT_RULES_HEADING)).toBe(true)
    expect(tail).toContain('Do X')
    expect(keptTail('# only the task', [PROJECT_RULES_HEADING])).toBe('')
  })
})
