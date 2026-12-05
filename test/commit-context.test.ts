/*
 * Tests for the commit message suggestion context: the rules reader on fixture repositories, the diff summary
 * (budget, every file name kept, priority of the hunks), the context read through the same handlers as the MCP tools
 * (byte for byte equal to the two tool outputs) and the cleaning of the suggestion (no trailers, no sign-off the
 * person did not write).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { cleanSuggestion, collectCommitContext, commitPrompt, promptContext } from '../src/main/services/commit-context'
import {
  clampBudget,
  commitRulesView,
  renderRules,
  stagedDiffView,
  stagedSummary
} from '../src/main/services/project-read'
import { commitSections, readCommitRules, readInside } from '../src/main/services/commit-rules'
import { filePriority, parseDiff, summarizeDiff, summarizeNames } from '../src/main/services/diff-summary'

const roots: string[] = []
const fixture = (files: Record<string, string> = {}): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-commit-ctx-'))
  roots.push(dir)
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' }
  )
const repo = (files: Record<string, string> = {}): string => {
  const dir = fixture(files)
  git(dir, 'init', '-q', '-b', 'main')
  return dir
}

const ref = (dir: string) => ({ name: 'Fixture', path: dir })
const asTool = (result: unknown) => JSON.stringify(result, null, 2)

afterAll(() => roots.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })))

const AGENTS = `# Project

Intro that is not about git.

## Setup

Run npm install.

## Commit messages

Use Conventional Commits.
Subjects in English, imperative mood.

### Trailers

Never add a Co-Authored-By line.

## Testing

Run npm test.
`

describe('readCommitRules', () => {
  it('keeps only the commit sections of AGENTS.md, with their sub sections', () => {
    const dir = fixture({ 'AGENTS.md': AGENTS })
    const rules = readCommitRules(dir)
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatchObject({ file: 'AGENTS.md', kind: 'instructions' })
    expect(rules[0].text).toContain('Use Conventional Commits.')
    expect(rules[0].text).toContain('Never add a Co-Authored-By line.')
    expect(rules[0].text).not.toContain('npm install')
    expect(rules[0].text).not.toContain('npm test')
  })

  it('reads CLAUDE.md, CONTRIBUTING.md, commitlint and .gitmessage together', () => {
    const dir = fixture({
      'CLAUDE.md': '# Rules\n\n## Git\n\nOne commit per task.\n',
      'CONTRIBUTING.md': '# Contributing\n\nPlease keep each commit small and focused.\nBe kind.\n',
      'commitlint.config.js': "module.exports = { extends: ['@commitlint/config-conventional'] }\n",
      '.gitmessage': 'type(scope): subject\n\nbody\n'
    })
    const rules = readCommitRules(dir)
    expect(rules.map((r) => [r.file, r.kind])).toEqual([
      ['CLAUDE.md', 'instructions'],
      ['CONTRIBUTING.md', 'contributing'],
      ['commitlint.config.js', 'commitlint'],
      ['.gitmessage', 'template']
    ])
    expect(rules[1].text).toBe('Please keep each commit small and focused.')
    expect(rules[2].text).toContain('config-conventional')
    expect(rules[3].text).toContain('type(scope): subject')
  })

  it('falls back to the commitlint key of package.json and to .github/CONTRIBUTING.md', () => {
    const dir = fixture({
      'package.json': JSON.stringify({
        name: 'x',
        commitlint: { rules: { 'type-enum': [2, 'always', ['feat', 'fix']] } }
      }),
      '.github/CONTRIBUTING.md': '## How to commit\n\nSign nothing.\n'
    })
    const rules = readCommitRules(dir)
    expect(rules.map((r) => r.file)).toEqual(['.github/CONTRIBUTING.md', 'package.json (commitlint)'])
    expect(rules[1].text).toContain('type-enum')
  })

  it('returns nothing for a repository without rules and ignores a broken package.json', () => {
    expect(readCommitRules(fixture())).toEqual([])
    expect(readCommitRules(fixture({ 'package.json': '{ not json' }))).toEqual([])
  })

  it('ignores headings inside code fences', () => {
    const text = commitSections('# Doc\n\n```md\n## Commit rules\nfake\n```\n\nNothing else.\n')
    expect(text).toBe('')
  })

  it('caps the text of each source and the total', () => {
    const big = `## Commit rules\n\n${'Keep it short. '.repeat(500)}\n`
    const dir = fixture({
      'AGENTS.md': big,
      'CLAUDE.md': big,
      'CONTRIBUTING.md': big,
      'commitlint.config.js': 'x'.repeat(5000),
      '.gitmessage': 'y'.repeat(3000)
    })
    const rules = readCommitRules(dir)
    for (const rule of rules) expect(rule.text.length).toBeLessThanOrEqual(1800)
    expect(rules.reduce((n, r) => n + r.text.length, 0)).toBeLessThanOrEqual(6000)
  })

  it('skips a file that is a link leaving the repository', () => {
    const outside = fixture({ 'secret.md': '## Commit\n\nTOP SECRET\n' })
    const dir = fixture()
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(dir, 'AGENTS.md'))
    expect(readInside(dir, 'AGENTS.md')).toBeUndefined()
    expect(readCommitRules(dir)).toEqual([])
  })

  it('skips a file above the size limit', () => {
    const dir = fixture({ 'AGENTS.md': `## Commit\n${'x'.repeat(300 * 1024)}` })
    expect(readCommitRules(dir)).toEqual([])
  })
})

describe('collectCommitContext', () => {
  it('collects the rules, the last twenty subjects and the staged summary', async () => {
    const dir = repo({ 'AGENTS.md': AGENTS })
    for (let i = 1; i <= 25; i++) {
      fs.writeFileSync(path.join(dir, 'n.txt'), String(i))
      git(dir, 'add', 'n.txt')
      git(dir, 'commit', '-q', '-m', `feat: change ${i}`)
    }
    git(dir, 'checkout', '-q', '-b', 'side')
    fs.writeFileSync(path.join(dir, 'side.txt'), 'x')
    git(dir, 'add', 'side.txt')
    git(dir, 'commit', '-q', '-m', 'fix: on side')
    git(dir, 'checkout', '-q', 'main')
    git(dir, 'merge', '-q', '--no-ff', 'side', '-m', 'merge: side into main')
    fs.mkdirSync(path.join(dir, 'src'))
    fs.writeFileSync(path.join(dir, 'src', 'app.ts'), 'export const a = 1\n')
    git(dir, 'add', 'src/app.ts')
    const context = await collectCommitContext(ref(dir))
    expect(context.diff.branch).toBe('main')
    expect(context.rules.subjects).toHaveLength(20)
    expect(context.rules.subjects.slice(0, 2).toSorted()).toEqual(['feat: change 25', 'fix: on side'])
    expect(context.rules.subjects).toContain('feat: change 7')
    expect(context.rules.subjects).not.toContain('feat: change 6')
    expect(context.rules.subjects).not.toContain('merge: side into main')
    expect(context.rules.rules.map((r) => r.file)).toEqual(['AGENTS.md'])
    expect(context.diff.files).toEqual(['src/app.ts'])
    expect(context.diff.summary).toContain('A src/app.ts  +1 -0')
    expect(context.diff.summary).toContain('+export const a = 1')
  })

  it('equals the outputs of the two MCP tool handlers byte for byte', async () => {
    const dir = repo({ 'AGENTS.md': AGENTS, 'commitlint.config.js': "module.exports = { extends: ['x'] }\n" })
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'chore: start')
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n')
    fs.mkdirSync(path.join(dir, 'src'))
    fs.writeFileSync(path.join(dir, 'src', 'z.ts'), 'export const z = "ż"\n')
    git(dir, 'add', 'a.txt', 'src/z.ts')
    const [toolDiff, toolRules] = await Promise.all([stagedDiffView(ref(dir)), commitRulesView(ref(dir))])
    const context = await collectCommitContext(ref(dir))
    expect(asTool(context.diff)).toBe(asTool(toolDiff))
    expect(asTool(context.rules)).toBe(asTool(toolRules))
    const served = { diff: JSON.parse(asTool(toolDiff)), rules: JSON.parse(asTool(toolRules)) }
    expect(promptContext(context)).toBe(`${served.rules.text}\n\n${served.diff.summary}`)
    const prompt = commitPrompt(context, '')
    expect(prompt.endsWith(promptContext(context))).toBe(true)
    expect(prompt).toContain(served.rules.text)
    expect(prompt).toContain(served.diff.summary)
  })

  it('works in a repository without commits', async () => {
    const dir = repo()
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
    git(dir, 'add', 'a.txt')
    const context = await collectCommitContext(ref(dir))
    expect(context.rules.subjects).toEqual([])
    expect(context.diff.files).toEqual(['a.txt'])
    expect(context.rules.text).toContain('(no commits yet)')
    expect(renderRules(context.rules)).toContain('states no commit rules')
  })

  it('limits the staged summary to one file', async () => {
    const dir = repo()
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n')
    git(dir, 'add', 'a.txt', 'b.txt')
    expect((await stagedSummary(dir, 5000, 'b.txt')).files).toEqual(['b.txt'])
  })

  it('reports no staged changes', async () => {
    const dir = repo()
    expect((await stagedSummary(dir)).text).toBe('No staged changes.')
  })
})

describe('commitPrompt', () => {
  it('asks for an English Conventional Commit without trailers and passes the rules and examples on', async () => {
    const dir = repo({ 'AGENTS.md': AGENTS })
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
    git(dir, 'add', 'a.txt')
    git(dir, 'commit', '-q', '-m', 'chore: first')
    fs.writeFileSync(path.join(dir, 'a.txt'), 'b\n')
    git(dir, 'add', 'a.txt')
    const prompt = commitPrompt(await collectCommitContext(ref(dir)), 'fix: draft')
    expect(prompt).toMatch(/Conventional Commit in English/)
    expect(prompt).toMatch(/never Co-Authored-By, never Signed-off-by, never "Generated with"/)
    expect(prompt).toContain('Branch: main')
    expect(prompt).toContain('Subjects in English, imperative mood.')
    expect(prompt).toContain('- chore: first')
    expect(prompt).toContain('Draft to improve:\nfix: draft')
    expect(prompt).toContain('M a.txt  +1 -1')
  })
})

describe('cleanSuggestion', () => {
  it('removes every Co-Authored-By and Generated with line, also of a person', () => {
    const raw =
      'feat(ui): add panel\n\nExplain why.\n\nCo-Authored-By: Jane Doe <jane@example.com>\nco-authored-by: Claude <noreply@anthropic.com>\nGenerated with Claude Code\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n'
    expect(cleanSuggestion(raw)).toBe('feat(ui): add panel\n\nExplain why.')
  })

  it('removes a code fence and quotes around the whole message', () => {
    expect(cleanSuggestion('```text\nfix: handle null\n```')).toBe('fix: handle null')
    expect(cleanSuggestion('"fix: handle null"')).toBe('fix: handle null')
    expect(cleanSuggestion('  fix: say "hi" to the user  ')).toBe('fix: say "hi" to the user')
  })

  it('keeps a sentence that only mentions the words', () => {
    expect(cleanSuggestion('docs: explain how generated with tools output works')).toBe(
      'docs: explain how generated with tools output works'
    )
  })

  it('clamps the budget', () => {
    expect(clampBudget(undefined)).toBe(12000)
    expect(clampBudget('50')).toBe(1000)
    expect(clampBudget(10_000_000)).toBe(40000)
    expect(clampBudget(5000)).toBe(5000)
  })

  it.each([
    'Assisted-by: Claude <noreply@anthropic.com>',
    'Generated-by: Claude Code',
    'Co-developed-by: Claude Sonnet <noreply@anthropic.com>',
    'Signed-off-by: Claude <noreply@anthropic.com>',
    'Made-with: Cursor'
  ])('removes the trailer %s', (trailer) => {
    expect(cleanSuggestion(`fix(api): handle empty body\n\nExplain why.\n\n${trailer}`)).toBe(
      'fix(api): handle empty body\n\nExplain why.'
    )
  })

  it('removes a Signed-off-by line the model added, also with a person name', () => {
    expect(cleanSuggestion('fix: a\n\nExplain why.\n\nSigned-off-by: Dawid Olko <dawid@example.com>')).toBe(
      'fix: a\n\nExplain why.'
    )
    expect(
      cleanSuggestion('fix: a\n\nSigned-off-by: Jane <jane@example.com>', 'fix: a\n\nSigned-off-by: Dawid <d@x.pl>')
    ).toBe('fix: a')
  })

  it('keeps a Signed-off-by line the person wrote in the draft', () => {
    const draft = 'fix: draft\n\nSigned-off-by: Dawid Olko <dawid@example.com>'
    expect(cleanSuggestion('fix(api): a\n\nSigned-off-by: Dawid Olko <dawid@example.com>', draft)).toBe(
      'fix(api): a\n\nSigned-off-by: Dawid Olko <dawid@example.com>'
    )
  })

  it('returns a model answer with every kind of agent line as the bare Conventional Commit', () => {
    const raw = [
      'feat(commit): read the context through the MCP tools',
      '',
      'One code path for the box and the tools.',
      '',
      'Signed-off-by: Some Model <model@example.com>',
      'Co-Authored-By: Claude Opus <noreply@anthropic.com>',
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      'Generated with Codex'
    ].join('\n')
    const clean = cleanSuggestion(raw, 'feat: draft')
    expect(clean).toBe(
      'feat(commit): read the context through the MCP tools\n\nOne code path for the box and the tools.'
    )
    expect(clean).toMatch(/^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: \S/)
  })

  it('drops a model preamble line', () => {
    expect(cleanSuggestion('Here is the message:\n\nfeat(ui): add panel')).toBe('feat(ui): add panel')
  })
})

const section = (
  file: string,
  lines: string[],
  head = `diff --git a/${file} b/${file}\nindex 111..222 100644\n--- a/${file}\n+++ b/${file}`
) => `${head}\n${lines.join('\n')}\n`
const hunk = (n: number, body: string) => `@@ -${n},1 +${n},1 @@\n-old ${n}\n+${body}`

const big = (n: string) => hunk(1, `${n}-${'x'.repeat(900)}`)

describe('summarizeDiff', () => {
  it('parses added, deleted, renamed, binary and quoted files', () => {
    const diff = [
      section('src/a.ts', [hunk(1, 'one'), hunk(20, 'two')]),
      'diff --git a/gone.txt b/gone.txt\ndeleted file mode 100644\nindex 111..000\n--- a/gone.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\n',
      'diff --git a/new.txt b/new.txt\nnew file mode 100644\nindex 000..222\n--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+hi\n',
      'diff --git a/old.ts b/moved.ts\nsimilarity index 90%\nrename from old.ts\nrename to moved.ts\n',
      'diff --git a/logo.png b/logo.png\nnew file mode 100644\nindex 000..222\nBinary files /dev/null and b/logo.png differ\n',
      'diff --git "a/sp ace.txt" "b/sp ace.txt"\nindex 1..2 100644\n--- "a/sp ace.txt"\t\n+++ "b/sp ace.txt"\t\n@@ -1 +1 @@\n-x\n+y\n'
    ].join('')
    const files = parseDiff(diff)
    expect(files.map((f) => [f.path, f.status, f.added, f.removed, f.hunks.length])).toEqual([
      ['src/a.ts', 'modified', 2, 2, 2],
      ['gone.txt', 'deleted', 0, 1, 1],
      ['new.txt', 'added', 1, 0, 1],
      ['moved.ts', 'renamed', 0, 0, 0],
      ['logo.png', 'binary', 0, 0, 0],
      ['sp ace.txt', 'modified', 1, 1, 1]
    ])
    expect(files[3].oldPath).toBe('old.ts')
    const summary = summarizeDiff(diff, 5000)
    expect(summary.text).toContain('R old.ts -> moved.ts')
    expect(summary.text).toContain('B logo.png (binary)')
    expect(summary.text).toContain('D gone.txt  +0 -1')
  })

  it('stays inside the budget and names every file of a large change', () => {
    const parts: string[] = []
    const names: string[] = []
    for (let i = 0; i < 150; i++) {
      const name = `src/module${i}/file${i}.ts`
      names.push(name)
      parts.push(section(name, [hunk(1, 'a'.repeat(400)), hunk(50, 'b'.repeat(400)), hunk(90, 'c'.repeat(400))]))
    }
    for (const budget of [6000, 12_000, 40_000]) {
      const summary = summarizeDiff(parts.join(''), budget)
      expect(summary.text.length).toBeLessThanOrEqual(budget)
      for (const name of names) expect(summary.text).toContain(name)
      expect(summary.files).toEqual(names)
    }
    const summary = summarizeDiff(parts.join(''), 12_000)
    expect(summary.truncated).toBe(true)
    expect(summary.shownHunks).toBeGreaterThan(0)
    expect(summary.shownHunks).toBeLessThan(summary.totalHunks)
    expect(summary.text).toMatch(/\[\d+ more hunks not shown/)
  })

  it('shows one hunk of many files before a second hunk of the first file', () => {
    const parts = ['a', 'b', 'c', 'd'].map((n) =>
      section(`src/${n}.ts`, [hunk(1, `first-${n}`), hunk(40, `second-${n}`)])
    )
    const summary = summarizeDiff(parts.join(''), 1000)
    expect(summary.text.length).toBeLessThanOrEqual(1000)
    for (const n of ['a', 'b', 'c', 'd']) expect(summary.text).toContain(`first-${n}`)
  })

  it('reads source before tests, documentation and lock files when the budget is tight', () => {
    expect(filePriority('src/a.ts')).toBeLessThan(filePriority('package.json'))
    expect(filePriority('package.json')).toBeLessThan(filePriority('test/a.test.ts'))
    expect(filePriority('test/a.test.ts')).toBeLessThan(filePriority('README.md'))
    expect(filePriority('README.md')).toBeLessThan(filePriority('package-lock.json'))
    const diff = [
      section('package-lock.json', [big('lock')]),
      section('README.md', [big('readme')]),
      section('test/a.test.ts', [big('spec')]),
      section('src/core.ts', [big('core')])
    ].join('')
    const summary = summarizeDiff(diff, 1800)
    expect(summary.text.length).toBeLessThanOrEqual(1800)
    expect(summary.text).toContain('core-')
    expect(summary.text).not.toContain('lock-')
    for (const name of ['package-lock.json', 'README.md', 'test/a.test.ts', 'src/core.ts'])
      expect(summary.text).toContain(name)
  })

  it('keeps the names when they alone are larger than the budget', () => {
    const paths = Array.from({ length: 400 }, (_, i) => `packages/some-long-package-name/src/components/Widget${i}.tsx`)
    const summary = summarizeNames(paths, 1000)
    for (const p of paths) expect(summary.text).toContain(p)
    expect(summary.text).not.toContain('+0 -0')
    expect(summary.totalHunks).toBe(0)
  })

  it('drops the counts before dropping a name when the list is long', () => {
    const diff = Array.from({ length: 60 }, (_, i) =>
      section(`dir/file-with-a-long-name-${i}.ts`, [hunk(1, 'x')])
    ).join('')
    const summary = summarizeDiff(diff, 2500)
    expect(summary.text.length).toBeLessThanOrEqual(2500)
    for (let i = 0; i < 60; i++) expect(summary.text).toContain(`dir/file-with-a-long-name-${i}.ts`)
  })

  it('handles an empty diff', () => {
    expect(summarizeDiff('', 1000)).toMatchObject({ text: 'No staged changes.', files: [], truncated: false })
  })
})
