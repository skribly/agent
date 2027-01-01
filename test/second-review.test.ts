/* The review by a second agent: the diff it gets, reading its answer and who is asked (src/shared/second-review.ts, src/main/services/second-review.ts). */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeadlessOptions, HeadlessResult } from '../src/main/services/headless'
import { addedFile } from '../src/shared/review'
import {
  diffText,
  MAX_REMARKS,
  parseRemarks,
  pickReviewer,
  remarksMessage,
  reviewTask
} from '../src/shared/second-review'

const runHeadless = vi.hoisted(() => vi.fn<(opts: HeadlessOptions) => Promise<HeadlessResult>>())
vi.mock('../src/main/services/headless', () => ({ runHeadless }))
const { secondReview, stopSecondReview } = await import('../src/main/services/second-review')

const big = (name: string) => addedFile(name, 'x'.repeat(600))

describe('diffText', () => {
  it('hides a key and keeps the code', () => {
    const key = `ghp_${'a1B2'.repeat(9)}`
    const { text, cut } = diffText([addedFile('a.ts', `const key = '${key}'\n`)])
    expect(cut).toBe(false)
    expect(text).toContain('+const key')
    expect(text).not.toContain(key)
  })
  it('names the files that do not fit', () => {
    const { text, cut } = diffText([big('a.ts'), big('b.ts'), big('c.ts')], 1000)
    expect(cut).toBe(true)
    expect(text).toMatch(/also changed.*b\.ts, c\.ts/)
  })
})

describe('the size of the question', () => {
  it('measures the diff in bytes', () => {
    const { text, cut } = diffText([addedFile('uk.json', 'ї'.repeat(900))], 1000)
    expect(cut).toBe(true)
    expect(new TextEncoder().encode(text).length).toBeLessThan(1100)
  })
  it('says that the end of a long file is missing', () => {
    const { text, cut } = diffText([addedFile('long.ts', 'x\n'.repeat(3500))])
    expect(cut).toBe(true)
    expect(text).toContain('the rest of this file is cut')
  })
  it('keeps the goal and the newest messages and hides keys', () => {
    const key = `ghp_${'a1B2'.repeat(9)}`
    const task = reviewTask(`goal ${key}`, ['old '.repeat(50), 'newer', 'newest'], 120)
    expect(task).toMatch(/^goal /)
    expect(task).toMatch(/newer\n\nnewest$/)
    expect(task).not.toContain(key)
  })
})

describe('parseRemarks', () => {
  it('reads the array inside prose and a code block', () => {
    const text =
      'See [1].\n```json\n[{"title":"Empty list","file":"a.ts","line":4,"fails":"At 00:05 nothing shows."}]\n```'
    expect(parseRemarks(text)).toEqual([
      { title: 'Empty list', file: 'a.ts', line: 4, fails: 'At 00:05 nothing shows.' }
    ])
  })
  it('keeps five, and drops a remark that names no failure', () => {
    const all = Array.from({ length: 8 }, (_, i) => ({ title: `t${i}`, fails: i ? 'breaks' : '' }))
    const found = parseRemarks(JSON.stringify(all))
    expect(found).toHaveLength(MAX_REMARKS)
    expect(found?.[0]?.title).toBe('t1')
  })
  it('tells no faults from no answer', () => {
    expect(parseRemarks('[]')).toEqual([])
    expect(parseRemarks('No faults.\n```json\n[]\n```')).toEqual([])
    expect(parseRemarks('All good!')).toBeUndefined()
    expect(parseRemarks('The loop never fills items[]')).toBeUndefined()
  })
  it('reads the list when prose with brackets follows it', () => {
    expect(parseRemarks('[{"title":"T","fails":"a ] in text"}]\nSee also [2].')).toEqual([
      { title: 'T', fails: 'a ] in text' }
    ])
  })
  it('writes the message for the author', () => {
    expect(remarksMessage('Fix:', [{ title: 'T', fails: 'F', file: 'a.ts', line: 2 }])).toBe(
      'Fix:\n\n1. T (a.ts:2)\n   F'
    )
  })
})

describe('pickReviewer', () => {
  const agents = ['claude', 'cursor', 'antigravity'].map((id) => ({ id, installed: true, headless: true }))
  it('offers another agent than the author and spares Claude', () => {
    expect(pickReviewer(agents, 'claude')?.id).toBe('cursor')
    expect(pickReviewer(agents, 'cursor')?.id).toBe('antigravity')
  })
  it('remembers a choice unless that agent is the author', () => {
    expect(pickReviewer(agents, 'claude', 'antigravity')?.id).toBe('antigravity')
    expect(pickReviewer(agents, 'antigravity', 'antigravity')?.id).toBe('cursor')
  })
  it('takes the author when nobody else is there', () => {
    expect(pickReviewer(agents.slice(0, 1), 'claude')?.id).toBe('claude')
  })
})

describe('secondReview', () => {
  let repo = ''
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo })
  const input = (chatId = 'c1') => ({ chatId, cwd: repo, agent: 'cursor' as const, language: 'English', task: 'Do it' })

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-second-'))
    git('init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(repo, 'a.ts'), 'one\n')
    git('add', '.')
    git('commit', '-qm', 'one')
  })
  beforeEach(() => void runHeadless.mockReset())
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }))

  it('asks nobody when nothing changed', async () => {
    await expect(secondReview(input())).rejects.toThrow('nie ma zmian')
    expect(runHeadless).not.toHaveBeenCalled()
  })

  it('sends commits since the base and new files, without the right to edit', async () => {
    git('checkout', '-qb', 'topic')
    fs.writeFileSync(path.join(repo, 'a.ts'), 'two\n')
    git('commit', '-qam', 'two')
    fs.writeFileSync(path.join(repo, 'new.ts'), 'fresh\n')
    runHeadless.mockResolvedValue({ text: '[]', code: 0 })
    await expect(secondReview(input())).resolves.toEqual({ files: 2, cut: false, base: 'main', remarks: [] })
    const asked = runHeadless.mock.calls[0]?.[0]
    expect(asked?.allowEdits).toBe(false)
    expect(asked?.readsFolder).toBe(true)
    expect(asked?.prompt).toContain('+two')
    expect(asked?.prompt).toContain('+fresh')
    expect(asked?.prompt).toContain('Do it')
  })

  it('names the files that changed while the reviewer should only read', async () => {
    runHeadless.mockImplementation(async () => {
      fs.writeFileSync(path.join(repo, 'new.ts'), 'edited\n')
      return { text: '[]', code: 0 }
    })
    await expect(secondReview(input())).resolves.toMatchObject({ touched: ['new.ts'] })
  })

  it('says what the agent said when it fails, and still names the files it touched', async () => {
    runHeadless.mockImplementation(async (opts) => {
      fs.writeFileSync(path.join(repo, 'new.ts'), 'edited again\n')
      opts.onEvent?.({ t: 'error', message: 'You have hit your usage limit' })
      return { text: '', code: 1 }
    })
    await expect(secondReview(input())).resolves.toMatchObject({
      fault: 'You have hit your usage limit',
      touched: ['new.ts'],
      remarks: []
    })
  })

  it('runs once per chat and can be stopped', async () => {
    runHeadless.mockImplementation(
      (opts) => new Promise((done) => opts.signal?.addEventListener('abort', () => done({ text: '', code: 0 })))
    )
    const first = secondReview(input())
    await expect(secondReview(input())).rejects.toThrow('już trwa')
    await vi.waitFor(() => expect(runHeadless).toHaveBeenCalled())
    stopSecondReview('c1')
    await expect(first).resolves.toMatchObject({ fault: 'Recenzja przerwana.' })
  })
})
