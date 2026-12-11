/*
 * Unit tests for W3-A-T20 project profile reading, TASK.md context generation with AGENTS.md,
 * workflow precedence (.skribly/workflow.md before .tasks/workflow.md), and the profile prompt
 * that replaces rewriting installed skill files.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildProjectProfilePrompt,
  buildTaskContextMarkdown,
  readProjectProfile
} from '../src/main/services/task-files'

const tmpDirs: string[] = []

function makeProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-t20-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('W3-A-T20 task-files profile and AGENTS.md context', () => {
  it('reads AGENTS.md, .skribly/project.json, and prefers .skribly/workflow.md over .tasks/workflow.md', () => {
    const root = makeProject()
    fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Repo rules\nRun npm test before commit.\n')
    fs.mkdirSync(path.join(root, '.skribly'), { recursive: true })
    fs.mkdirSync(path.join(root, '.tasks'), { recursive: true })
    fs.writeFileSync(
      path.join(root, '.skribly', 'project.json'),
      JSON.stringify({ name: 'demo', baseBranch: 'develop' })
    )
    fs.writeFileSync(path.join(root, '.skribly', 'workflow.md'), 'Use .skribly workflow.')
    fs.writeFileSync(path.join(root, '.tasks', 'workflow.md'), 'Legacy .tasks workflow.')

    const ctx = readProjectProfile(root)
    expect(ctx.agentsMd).toContain('Run npm test before commit.')
    expect(ctx.profile).toEqual({ name: 'demo', baseBranch: 'develop' })
    expect(ctx.workflowSource).toBe('.skribly/workflow.md')
    expect(ctx.workflow).toBe('Use .skribly workflow.')

    const md = buildTaskContextMarkdown(root)
    expect(md).toContain('## Zasady projektu (AGENTS.md)')
    expect(md).toContain('Run npm test before commit.')
    expect(md).toContain('## Profil projektu (.skribly/project.json)')
    expect(md).toContain('"baseBranch": "develop"')
    expect(md).toContain('## Workflow projektu (.skribly/workflow.md)')
  })

  it('falls back to reading .tasks/workflow.md when .skribly/workflow.md is absent', () => {
    const root = makeProject()
    fs.mkdirSync(path.join(root, '.tasks'), { recursive: true })
    fs.writeFileSync(path.join(root, '.tasks', 'workflow.md'), 'Legacy workflow instructions.')

    const ctx = readProjectProfile(root)
    expect(ctx.workflowSource).toBe('.tasks/workflow.md')
    expect(ctx.workflow).toBe('Legacy workflow instructions.')
  })

  it('builds a profile prompt with AGENTS.md that never rewrites installed skills or writes under .tasks/', () => {
    const root = makeProject()
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'Always keep develop as the base branch.')
    const skillDir = path.join(root, '.claude', 'skills', 'commit')
    fs.mkdirSync(skillDir, { recursive: true })
    const skillFile = path.join(skillDir, 'SKILL.md')
    fs.writeFileSync(skillFile, '# Original skill content\n')

    const prompt = buildProjectProfilePrompt(root, ['commit', 'review'])
    expect(prompt).toContain('Always keep develop as the base branch.')
    expect(prompt).toContain('.skribly/project.json')
    expect(prompt).toContain('.skribly/workflow.md')
    expect(prompt).toContain('Nie przepisuj ani nie modyfikuj zainstalowanych plików skilli')
    expect(prompt).toContain('Nie twórz ani nie zapisuj żadnych nowych plików w katalogu .tasks/')
    expect(fs.readFileSync(skillFile, 'utf8')).toBe('# Original skill content\n')
    expect(fs.existsSync(path.join(root, '.tasks'))).toBe(false)
  })

  it('ignores symlinks for AGENTS.md and .skribly/project.json', () => {
    const root = makeProject()
    const outside = makeProject()
    const secret = path.join(outside, 'secret.txt')
    fs.writeFileSync(secret, 'top-secret')
    fs.symlinkSync(secret, path.join(root, 'AGENTS.md'))
    fs.mkdirSync(path.join(root, '.skribly'), { recursive: true })
    fs.symlinkSync(secret, path.join(root, '.skribly', 'project.json'))

    const ctx = readProjectProfile(root)
    expect(ctx.agentsMd).toBeUndefined()
    expect(ctx.profile).toBeUndefined()
  })
})
