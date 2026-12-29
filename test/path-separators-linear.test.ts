/*
 * Project paths, settled worktrees and scratch chat folders remove final separators by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { absolutePath } from '../src/shared/file-paths'
import { settleTree } from '../src/shared/project-actions'
import { unusedScratch } from '../src/shared/scratch-chat'

const name = '20261229-040000-a'

describe('final separators of folder paths', () => {
  it('removes the same separators as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 5; count += 1) {
      level = level.flatMap((text) => ['/', '\\', 'a'].map((part) => text + part))
      values.push(...level)
    }
    for (const root of values) {
      const base = root.replace(/[\\/]+$/, '')
      const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
      expect(absolutePath(root, '')).toBe(base)
      expect(absolutePath(root, '/file')).toBe(`${base}${sep}file`)

      const trees = [{ path: root }]
      for (const cwd of [base, `${base}/child`, `${base}\\child`, `${base}other`]) {
        if (!cwd) continue
        const match = root !== '' && (cwd === base || cwd.startsWith(`${base}/`) || cwd.startsWith(`${base}\\`))
        expect(settleTree(trees, cwd)).toBe(match ? root : undefined)
      }
      const expected = [name]
      expect(unusedScratch([name], [`${base}${sep}${name}///`], root)).toEqual([])
      expect(unusedScratch([name], [`${base}${sep}other`], root)).toEqual(expected)
    }
  })

  it('reads long paths with many separators in one pass', () => {
    const root = `/work${'/\\'.repeat(50_000)}x`
    const started = Date.now()
    expect(absolutePath(root, 'file') === `${root}/file`).toBe(true)
    const trees = [{ path: root }]
    expect(settleTree(trees, `${root}/file`) === root).toBe(true)
    expect(unusedScratch([name], [`${root}/${name}/`], root)).toEqual([])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
