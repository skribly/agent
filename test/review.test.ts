/*
 * Tests the review page logic: the parser of `git diff` text, the fingerprint and the reviewed marks that go away when
 * a file changes again, the order of the "next unreviewed file" key, the marks store, and both scopes of the page on a
 * real temporary git repository (uncommitted changes and everything going into the merge request).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  addedFile,
  nextUnreviewed,
  parseUnifiedDiff,
  pickReviewSession,
  pruneMarks,
  reviewedPaths,
  sanitizeMarks,
  setMark,
  withFingerprint
} from '../src/shared/review'
import { fingerprint } from '../src/shared/hash'
import { createReviewMarkStore } from '../src/main/services/review-marks'
import { must } from './helpers/must'

const entry = (id: string, extra: Record<string, string> = {}) => ({ id, cwd: '/elsewhere', ...extra })
const memory = () => {
  let data: Record<string, unknown> = {}
  return createReviewMarkStore({
    load: () => data,
    save: (all) => void (data = JSON.parse(JSON.stringify(all)))
  })
}
const fileOf = (name: string, text: string) => ({ ...addedFile(name, text) })

vi.mock('electron', () => import('./helpers/electron'))
const { reviewFiles } = await import('../src/main/services/git')

const SAMPLE = `diff --git a/src/a b.ts b/src/a b.ts
index 111..222 100644
--- a/src/a b.ts
+++ b/src/a b.ts
@@ -1,4 +1,4 @@ function head()
 one
-two
+TWO
 three
 four
@@ -20,2 +20,3 @@
 x
+y
 z
diff --git a/new.txt b/new.txt
new file mode 100644
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+hello
+world
\\ No newline at end of file
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
diff --git a/logo.bin b/logo.bin
index 1..2 100644
Binary files a/logo.bin and b/logo.bin differ
diff --git a/from.ts b/to.ts
similarity index 90%
rename from from.ts
rename to to.ts
--- a/from.ts
+++ b/to.ts
@@ -1,2 +1,2 @@
 keep
--- gone
+++ here
`

describe('parseUnifiedDiff', () => {
  const files = parseUnifiedDiff(SAMPLE)
  it('finds every file with its kind', () => {
    expect(files.map((f) => [f.path, f.kind])).toEqual([
      ['src/a b.ts', 'modified'],
      ['new.txt', 'added'],
      ['old.txt', 'deleted'],
      ['logo.bin', 'modified'],
      ['to.ts', 'renamed']
    ])
    expect(files[4].oldPath).toBe('from.ts')
    expect(files[3].binary).toBe(true)
  })
  it('numbers the lines of both sides and counts changes', () => {
    const first = files[0]
    expect(first.additions).toBe(2)
    expect(first.deletions).toBe(1)
    const lines = first.hunks[0].lines
    expect(lines.map((l) => [l.kind, l.oldNo, l.newNo, l.text])).toEqual([
      ['context', 1, 1, 'one'],
      ['del', 2, undefined, 'two'],
      ['add', undefined, 2, 'TWO'],
      ['context', 3, 3, 'three'],
      ['context', 4, 4, 'four']
    ])
    expect(first.hunks[1].lines[1]).toMatchObject({ kind: 'add', newNo: 21, text: 'y' })
  })
  it('keeps a removed line that looks like a header inside its hunk', () => {
    const last = files[4]
    expect(last.hunks[0].lines.map((l) => l.kind)).toEqual(['context', 'del', 'add'])
    expect(last.hunks[0].lines[1].text).toBe('-- gone')
  })
  it('ignores the no newline marker', () => {
    expect(files[1].hunks[0].lines.map((l) => l.text)).toEqual(['hello', 'world'])
  })
  it('returns nothing for empty text', () => {
    expect(parseUnifiedDiff('')).toEqual([])
  })
})

describe('fingerprint and marks', () => {
  const [a, b] = parseUnifiedDiff(SAMPLE).map(withFingerprint)
  it('differs when the diff differs and is stable otherwise', () => {
    expect(fingerprint('x')).toBe(fingerprint('x'))
    expect(fingerprint('x')).not.toBe(fingerprint('y'))
    expect(withFingerprint(parseUnifiedDiff(SAMPLE)[0]).fingerprint).toBe(a.fingerprint)
    expect(a.fingerprint).not.toBe(b.fingerprint)
  })
  it('counts a mark only while the diff of the file is the same', () => {
    const marks = setMark('uncommitted', {}, a.path, a.fingerprint)
    expect(reviewedPaths('uncommitted', [a, b], marks)).toEqual([a.path])
    const changed = { ...a, fingerprint: fingerprint('other') }
    expect(reviewedPaths('uncommitted', [changed, b], marks)).toEqual([])
    expect(reviewedPaths('merge-request', [a, b], marks)).toEqual([])
  })
  it('drops stale marks of one scope and keeps the other scope', () => {
    let marks = setMark('uncommitted', {}, a.path, a.fingerprint)
    marks = setMark('uncommitted', marks, 'gone.ts', 'abc')
    marks = setMark('merge-request', marks, 'gone.ts', 'abc')
    const kept = pruneMarks('uncommitted', [a], marks)
    expect(Object.keys(kept).toSorted()).toEqual(['merge-request\ngone.ts', `uncommitted\n${a.path}`])
  })
  it('clears a mark with null', () => {
    const marks = setMark('uncommitted', setMark('uncommitted', {}, 'f', 'abc'), 'f', null)
    expect(marks).toEqual({})
  })
  it('accepts only hex fingerprints from storage', () => {
    expect(sanitizeMarks({ k: 'abc', bad: 'not hex!', n: 3 })).toEqual({ k: 'abc' })
    expect(sanitizeMarks(null)).toEqual({})
  })
  it('fingerprints an added file by its content', () => {
    expect(addedFile('a.txt', 'one\n').fingerprint).not.toBe(addedFile('a.txt', 'two\n').fingerprint)
    expect(addedFile('a.bin', 'x\0y').binary).toBe(true)
    expect(addedFile('big.txt', null).binary).toBe(true)
  })
})

describe('nextUnreviewed', () => {
  const files = ['a', 'b', 'c', 'd'].map((name) => ({ path: name }))
  it('starts at the first unreviewed file', () => {
    expect(nextUnreviewed(files, new Set(['a']))).toBe('b')
  })
  it('walks forward from the current file and wraps around', () => {
    const done = new Set(['b'])
    expect(nextUnreviewed(files, done, 'a')).toBe('c')
    expect(nextUnreviewed(files, done, 'd')).toBe('a')
  })
  it('skips reviewed files and returns nothing when all are reviewed', () => {
    expect(nextUnreviewed(files, new Set(['c', 'd']), 'b')).toBe('a')
    expect(nextUnreviewed(files, new Set(['a', 'b', 'c', 'd']), 'a')).toBeUndefined()
    expect(nextUnreviewed([], new Set())).toBeUndefined()
  })
  it('stays on the only unreviewed file', () => {
    expect(nextUnreviewed(files, new Set(['a', 'b', 'c']), 'd')).toBe('d')
  })
})

describe('pickReviewSession', () => {
  const project = { id: 'p', path: '/work/p/' }
  it('prefers the running session of the current task in this folder', () => {
    const list = [entry('plain', { projectId: 'p' }), entry('task', { projectId: 'p', taskKey: 'K-1', cwd: '/work/p' })]
    expect(pickReviewSession(list, project)?.id).toBe('task')
  })
  it('prefers a task session of the project over a plain one', () => {
    const list = [entry('plain', { cwd: '/work/p' }), entry('task', { projectId: 'p', taskKey: 'K-1' })]
    expect(pickReviewSession(list, project)?.id).toBe('task')
  })
  it('then a session in the folder, then of the project, then any', () => {
    expect(pickReviewSession([entry('a', { projectId: 'p' }), entry('b', { cwd: '/work/p' })], project)?.id).toBe('b')
    expect(pickReviewSession([entry('a'), entry('b', { projectId: 'p' })], project)?.id).toBe('b')
    expect(pickReviewSession([entry('a'), entry('b')], project)?.id).toBe('a')
    expect(pickReviewSession([], project)).toBeUndefined()
  })
})

describe('review marks store', () => {
  it('keeps a mark per project and clears it when the file changes', () => {
    const store = memory()
    const v1 = fileOf('a.ts', 'one\n')
    store.mark('p', 'uncommitted', 'a.ts', v1.fingerprint)
    expect(store.reviewed('p', 'uncommitted', [v1])).toEqual(['a.ts'])
    expect(store.reviewed('q', 'uncommitted', [v1])).toEqual([])
    const v2 = fileOf('a.ts', 'two\n')
    expect(store.reviewed('p', 'uncommitted', [v2])).toEqual([])
    expect(store.reviewed('p', 'uncommitted', [v1])).toEqual([])
  })
  it('unticks with null', () => {
    const store = memory()
    const v1 = fileOf('a.ts', 'one\n')
    store.mark('p', 'merge-request', 'a.ts', v1.fingerprint)
    store.mark('p', 'merge-request', 'a.ts', null)
    expect(store.reviewed('p', 'merge-request', [v1])).toEqual([])
  })
})

describe('reviewFiles on a real repository', () => {
  let dir: string
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text)
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-review-'))
    git('init', '-q', '-b', 'main')
    git('config', 'user.email', 't@example.com')
    git('config', 'user.name', 't')
    write('keep.txt', 'a\nb\nc\n')
    write('edit.txt', 'one\ntwo\n')
    git('add', '.')
    git('commit', '-q', '-m', 'init')
    git('switch', '-q', '-c', 'feature')
    write('edit.txt', 'one\nTWO\n')
    write('added.txt', 'new\n')
    git('add', '.')
    git('commit', '-q', '-m', 'work')
    write('keep.txt', 'a\nB\nc\n')
    write('loose.txt', 'untracked\n')
  })
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('lists the working tree and the untracked files for the uncommitted scope', async () => {
    const { files } = await reviewFiles(dir, 'uncommitted')
    expect(files.map((f) => f.path)).toEqual(['keep.txt', 'loose.txt'])
    expect(must(files[1]).kind).toBe('added')
    expect(must(files[0]).additions).toBe(1)
  })
  it('lists everything since the merge base and the uncommitted changes for the merge request', async () => {
    const { base, files } = await reviewFiles(dir, 'merge-request', 'main')
    expect(base).toBe('main')
    expect(files.map((f) => f.path)).toEqual(['added.txt', 'edit.txt', 'keep.txt', 'loose.txt'])
  })
  it('falls back to main when the configured base does not exist', async () => {
    expect((await reviewFiles(dir, 'merge-request', 'nope')).base).toBe('main')
  })
  it('changes the fingerprint of a file when it changes again', async () => {
    const before = must((await reviewFiles(dir, 'uncommitted')).files[0]).fingerprint
    write('keep.txt', 'a\nB\nC\n')
    const after = must((await reviewFiles(dir, 'uncommitted')).files[0]).fingerprint
    expect(after).not.toBe(before)
  })
})
