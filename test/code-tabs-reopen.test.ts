/*
 * Reopening the last closed tab of the Code view (src/renderer/src/components/code/store.ts): every kind of tab comes
 * back as itself, a commit diff with its commit, its file and the old path of a renamed file.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tab, useCode as Store } from '../src/renderer/src/components/code/store'

let useCode: typeof Store

const code = () => useCode.getState()
const active = (): Tab | undefined => code().tabs.find((t) => t.id === code().active)
const reopened = (): Tab | undefined => {
  code().close(active()?.id ?? '')
  expect(code().tabs).toHaveLength(1)
  code().reopenClosed()
  return active()
}

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
  useCode = (await import('../src/renderer/src/components/code/store')).useCode
  code().load('p')
  code().openFile('src/a.ts')
  return () => vi.unstubAllGlobals()
})

describe('reopening the last closed tab', () => {
  it('opens a commit diff as the diff of that commit and file', () => {
    code().openCommitDiff('abc1234', { path: 'src/b.ts' })
    expect(reopened()).toMatchObject({ kind: 'commit', hash: 'abc1234', path: 'src/b.ts' })
  })

  it('keeps the old path of a renamed file, so its diff still compares both sides', () => {
    code().openCommitDiff('abc1234', { path: 'src/new.ts', from: 'src/old.ts' })
    expect(reopened()).toMatchObject({ kind: 'commit', path: 'src/new.ts', from: 'src/old.ts' })
  })

  it('opens the diffs of two commits of one file one by one, the last closed first', () => {
    code().openCommitDiff('aaaaaaa', { path: 'src/b.ts' })
    code().openCommitDiff('bbbbbbb', { path: 'src/b.ts' })
    code().close('c:aaaaaaa:src/b.ts')
    code().close('c:bbbbbbb:src/b.ts')
    code().reopenClosed()
    expect(active()).toMatchObject({ hash: 'bbbbbbb' })
    code().reopenClosed()
    expect(active()).toMatchObject({ hash: 'aaaaaaa' })
  })

  it('opens the other kinds as themselves', () => {
    code().openFile('src/c.ts')
    expect(reopened()).toMatchObject({ kind: 'file', path: 'src/c.ts' })
    code().close('f:src/c.ts')
    code().openDiff('src/c.ts', true)
    expect(reopened()).toMatchObject({ kind: 'diff', path: 'src/c.ts', staged: true })
    code().close('d:1:src/c.ts')
    code().openHistory()
    expect(reopened()).toMatchObject({ kind: 'history' })
    code().close('history')
    code().openReview()
    expect(reopened()).toMatchObject({ kind: 'review' })
  })
})
