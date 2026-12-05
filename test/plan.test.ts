/*
 * Tests the plan parser and the Plan view's reader: checkbox items in nested, numbered and quoted lists, lines that
 * only look like items (code blocks, comments, front matter), headings with and without items, a large file, a file
 * that is not UTF-8, path patterns that try to leave the project folder, the stamp that tells the view to reload, and
 * the cleaning of item text before it is typed into an agent's terminal.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { buildPlanScan, decodeUtf8, DEFAULT_PLAN_PATTERNS, parsePlan, planPatternsOf, planPrompt } from '@shared/plan'
import { normalizePattern, patternBase, patternRegExp, splitPatterns } from '@shared/path-pattern'
import { cleanPromptText } from '@shared/prompt-text'
import { planStamp, scanPlan } from '../src/main/services/plan'
import { findFiles, readText, resolveInside } from '../src/main/services/project-reader'

const temp: string[] = []
const project = (files: Record<string, string | Buffer>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-plan-'))
  temp.push(root)
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  return root
}
afterAll(() => temp.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('parsePlan', () => {
  it('reads open and done items with their line, heading and depth', () => {
    const plan = parsePlan(
      ['# Plan', '', '- [ ] first', '- [x] second', '  - [ ] nested', '    - [X] deeper', '- [ ] third'].join('\n')
    )
    expect(plan.items.map((i) => [i.line, i.text, i.done, i.depth, i.heading])).toEqual([
      [3, 'first', false, 0, 'Plan'],
      [4, 'second', true, 0, 'Plan'],
      [5, 'nested', false, 1, 'Plan'],
      [6, 'deeper', true, 2, 'Plan'],
      [7, 'third', false, 0, 'Plan']
    ])
    expect([plan.done, plan.open]).toEqual([2, 3])
  })

  it('counts nested items under a plain bullet at the right depth', () => {
    const plan = parsePlan(['- Step one', '  - [ ] a', '  - [x] b', '- Step two', '\t- [ ] c'].join('\n'))
    expect(plan.items.map((i) => [i.text, i.depth])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 1]
    ])
  })

  it('accepts [X], other bullets, numbered lists and quotes', () => {
    const plan = parsePlan(
      ['* [X] star', '+ [ ] plus', '1. [ ] one', '2) [x] two', '10. [ ] ten', '> - [ ] quoted'].join('\n')
    )
    expect(plan.items.map((i) => [i.text, i.done])).toEqual([
      ['star', true],
      ['plus', false],
      ['one', false],
      ['two', true],
      ['ten', false],
      ['quoted', false]
    ])
  })

  it('ignores items in fenced and indented code blocks, comments and the front matter', () => {
    const text = [
      '---',
      'title: Plan',
      'items: "- [ ] not an item"',
      '---',
      '# Real',
      '```md',
      '- [ ] in a fence',
      '# not a heading',
      '```',
      '~~~~',
      '- [x] tilde fence',
      '~~~',
      '- [ ] still in the tilde fence',
      '~~~~',
      '<!--',
      '- [ ] commented out',
      '-->',
      '',
      '    - [ ] indented code',
      '    - [ ] more indented code',
      '',
      '- [ ] real one',
      '- [] no space',
      '- [ ]',
      '-[ ] no gap',
      'text - [ ] in a sentence'
    ].join('\n')
    const plan = parsePlan(text)
    expect(plan.items.map((i) => i.text)).toEqual(['real one'])
    expect(plan.sections.map((s) => s.title)).toEqual(['Real'])
  })

  it('gives counts per heading and leaves out a heading without items', () => {
    const plan = parsePlan(
      [
        '- [x] before any heading',
        '# Title',
        '## Empty heading',
        'Some text.',
        '## Step 1 ##',
        '- [x] a',
        '- [ ] b',
        '### Detail',
        '1. [ ] c',
        '## Also empty'
      ].join('\n')
    )
    expect(plan.sections.map((s) => [s.title, s.level, s.line, s.done, s.open])).toEqual([
      ['', 0, 0, 1, 0],
      ['Step 1', 2, 5, 1, 1],
      ['Detail', 3, 8, 0, 1]
    ])
  })

  it('keeps Windows and old Mac line endings apart', () => {
    expect(parsePlan('- [ ] a\r\n- [x] b\r- [ ] c').items.map((i) => i.line)).toEqual([1, 2, 3])
  })

  it('reads a 2 MB file quickly', () => {
    const line = '- [ ] task with some words to make the line longer than usual\n- [x] done task with words\n'
    const text = `# Big\n${line.repeat(Math.ceil((2 * 1024 * 1024) / line.length))}`
    expect(text.length).toBeGreaterThanOrEqual(2 * 1024 * 1024)
    const started = performance.now()
    const plan = parsePlan(text)
    expect(performance.now() - started).toBeLessThan(3000)
    expect(plan.open).toBe(plan.done)
    expect(plan.open).toBeGreaterThan(20_000)
  })
})

describe('decodeUtf8', () => {
  it('decodes UTF-8 and drops a byte order mark', () => {
    expect(decodeUtf8(Buffer.from('\uFEFF- [ ] zażółć', 'utf8'))).toBe('- [ ] zażółć')
  })
  it('refuses bytes that are not UTF-8', () => {
    expect(decodeUtf8(Buffer.from([0x2d, 0x20, 0x5b, 0x20, 0x5d, 0x20, 0xff, 0xfe, 0x61]))).toBeNull()
  })
})

describe('path patterns', () => {
  it('refuses a pattern that leaves the project folder', () => {
    for (const p of ['../TODO.md', 'docs/../../x.md', '/etc/passwd', '~/notes.md', 'C:\\x.md', '..\\x.md', 'a\0b'])
      expect(normalizePattern(p)).toBeNull()
    expect(normalizePattern('./docs//plan/*.md')).toBe('docs/plan/*.md')
    expect(normalizePattern('.docs\\TODO.md')).toBe('.docs/TODO.md')
    expect(splitPatterns(['TODO.md', '', '../x', 'TODO.md'])).toEqual({ valid: ['TODO.md'], refused: ['../x'] })
  })

  it('matches *, ? and ** and knows the fixed folder', () => {
    const re = patternRegExp('.docs/plan/**/*.md')
    expect(re.test('.docs/plan/a.md')).toBe(true)
    expect(re.test('.docs/plan/w1/step.md')).toBe(true)
    expect(re.test('.docs/plan/w1/step.txt')).toBe(false)
    expect(re.test('.docs/planned/a.md')).toBe(false)
    expect(patternRegExp('step-?.md').test('step-1.md')).toBe(true)
    expect(patternRegExp('docs/*.md').test('docs/a/b.md')).toBe(false)
    expect(patternBase('.docs/plan/**/*.md')).toBe('.docs/plan')
    expect(patternBase('**/TODO.md')).toBe('')
  })

  it('uses the defaults unless the project has its own list', () => {
    expect(planPatternsOf({})).toEqual(DEFAULT_PLAN_PATTERNS)
    expect(planPatternsOf({ planPaths: [] })).toEqual(DEFAULT_PLAN_PATTERNS)
    expect(planPatternsOf({ planPaths: ['ROADMAP.md'] })).toEqual(['ROADMAP.md'])
  })
})

describe('scanPlan', () => {
  it('finds the default plan files and sums them up', () => {
    const root = project({
      'TODO.md': '# Todo\n- [ ] one\n- [x] two\n',
      '.docs/TODO.md': '- [x] three\n',
      '.docs/plan/w1/a.md': '## A\n- [ ] four\n',
      '.docs/plan/readme.md': '# No items here\n',
      'docs/plan/b.md': '1. [ ] five\n',
      'node_modules/x/docs/plan/c.md': '- [ ] skipped\n',
      'src/TODO.md': '- [ ] not matched\n'
    })
    const scan = scanPlan(root, DEFAULT_PLAN_PATTERNS)
    expect(scan.files.map((f) => [f.path, f.done, f.open])).toEqual([
      ['TODO.md', 1, 1],
      ['.docs/TODO.md', 1, 0],
      ['.docs/plan/w1/a.md', 0, 1],
      ['docs/plan/b.md', 0, 1]
    ])
    expect([scan.done, scan.open]).toEqual([2, 3])
    expect(scan.items.map((i) => `${i.file}:${i.line}`)).toEqual([
      'TODO.md:2',
      '.docs/plan/w1/a.md:2',
      'docs/plan/b.md:1'
    ])
    expect(scan.refused).toEqual([])
  })

  it('refuses a pattern out of the project and never follows a link out of it', () => {
    const outside = project({ 'secret.md': '- [ ] secret\n' })
    const root = project({ 'TODO.md': '- [ ] mine\n' })
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'linked.md'))
    fs.mkdirSync(path.join(root, 'docs'))
    fs.symlinkSync(outside, path.join(root, 'docs', 'plan'))
    const rel = path.relative(root, path.join(outside, 'secret.md'))
    const scan = scanPlan(root, ['TODO.md', rel, path.join(outside, 'secret.md'), 'linked.md', 'docs/plan/*.md'])
    expect(scan.refused).toEqual([rel, path.join(outside, 'secret.md')])
    expect(scan.files.map((f) => f.path)).toEqual(['TODO.md'])
    expect(() => resolveInside(root, rel)).toThrow('Ścieżka poza katalogiem projektu.')
    expect(() => resolveInside(root, 'linked.md')).toThrow('Ścieżka poza katalogiem projektu.')
    expect(() => readText(root, '../x.md', 1000)).toThrow('Ścieżka poza katalogiem projektu.')
  })

  it('reports a file that is not UTF-8 or too large instead of reading it', () => {
    const root = project({
      'TODO.md': Buffer.from([0x2d, 0x20, 0x5b, 0x20, 0x5d, 0x20, 0xc3, 0x28]),
      '.docs/TODO.md': `- [ ] big\n${'x'.repeat(4 * 1024 * 1024)}`
    })
    const scan = scanPlan(root, DEFAULT_PLAN_PATTERNS)
    expect(scan.files.map((f) => [f.path, f.error])).toEqual([
      ['TODO.md', 'encoding'],
      ['.docs/TODO.md', 'too-large']
    ])
    expect(scan.open).toBe(0)
  })

  it('reads a 2 MB plan file', () => {
    const root = project({ 'TODO.md': `# Big\n${'- [ ] item\n'.repeat(200_000)}` })
    expect(fs.statSync(path.join(root, 'TODO.md')).size).toBeGreaterThan(2 * 1024 * 1024)
    const scan = scanPlan(root, ['TODO.md'])
    expect(scan.open).toBe(200_000)
    expect(scan.items.length).toBe(3000)
    expect(scan.truncated).toBe(true)
  })

  it('changes the stamp when a plan file changes and never writes', () => {
    const root = project({ 'TODO.md': '- [ ] one\n' })
    const before = planStamp(root, ['TODO.md'])
    expect(planStamp(root, ['TODO.md'])).toBe(before)
    const mtime = fs.statSync(path.join(root, 'TODO.md')).mtimeMs
    scanPlan(root, ['TODO.md'])
    expect(fs.readFileSync(path.join(root, 'TODO.md'), 'utf8')).toBe('- [ ] one\n')
    expect(fs.statSync(path.join(root, 'TODO.md')).mtimeMs).toBe(mtime)
    fs.writeFileSync(path.join(root, 'TODO.md'), '- [x] one\n- [ ] two\n')
    fs.utimesSync(path.join(root, 'TODO.md'), new Date(), new Date(Date.now() + 5000))
    expect(planStamp(root, ['TODO.md'])).not.toBe(before)
    expect(planStamp(root, ['TODO.md', 'X.md'])).not.toBe(planStamp(root, ['TODO.md']))
  })

  it('caps the number of files', () => {
    const files: Record<string, string> = {}
    for (let i = 0; i < 12; i++) files[`docs/plan/s${i}.md`] = '- [ ] x\n'
    const root = project(files)
    const found = findFiles(root, ['docs/plan/*.md'], 10)
    expect(found.files.length).toBe(10)
    expect(found.truncated).toBe(true)
  })
})

describe('plan summary and prompt', () => {
  it('lists unreadable files and gives a prompt with the file and line', () => {
    const scan = buildPlanScan(
      [
        { path: 'a.md', error: 'encoding' },
        { path: 'b.md', text: '## Ship\n- [ ] Write the release notes\n' }
      ],
      { patterns: ['*.md'], refused: [], stamp: 's' }
    )
    expect(scan.files.map((f) => f.path)).toEqual(['a.md', 'b.md'])
    const prompt = planPrompt(scan.items[0])
    expect(prompt).toContain('Write the release notes')
    expect(prompt).toContain('b.md:2')
    expect(prompt).toContain('Ship')
  })
})

describe('prompt text from project files', () => {
  it('drops control characters that could end the bracketed paste of a terminal', () => {
    const hostile = 'Fix it\u001b[201~; rm -rf ~\u0007\u009b\u0000 now'
    expect(cleanPromptText(hostile)).toBe('Fix it[201~; rm -rf ~ now')
    expect(cleanPromptText('a\r\nb\tc\rd')).toBe('a\nb\tc\nd')
    const plan = parsePlan(`- [ ] ${hostile}\n`)
    expect([...plan.items[0].text].every((c) => c >= ' ' && !(c >= '\u007f' && c <= '\u009f'))).toBe(true)
    expect(planPrompt({ file: 'TODO.md', line: 1, text: plan.items[0].text, depth: 0, heading: '' })).not.toContain(
      '\u001b'
    )
  })
})
