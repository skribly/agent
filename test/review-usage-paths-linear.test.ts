/*
 * Review sessions and usage reports compare folder paths after removing final separators in one pass from the end.
 */
import { describe, expect, it } from 'vitest'
import { pickReviewSession } from '../src/shared/review'
import { projectOf } from '../src/shared/usage'

const norm = (v: string): string => v.replace(/\\/g, '/').replace(/\/+$/, '')
const trim = (v: string): string => (v.length > 1 ? v.replace(/[\\/]+$/, '') : v)

const expectedProject = (a: string, b: string) => {
  if (!a) return { path: '', name: '' }
  const dir = trim(a)
  const root = trim(b)
  if (root && (dir === root || dir.startsWith(root + '/') || dir.startsWith(root + '\\'))) {
    return { name: 'P', path: root }
  }
  return { path: dir, name: dir.split(/[\\/]/).findLast(Boolean) || dir }
}

describe('paths in review sessions and usage reports', () => {
  it('chooses the same sessions and projects as the earlier patterns', () => {
    const values = ['', '/', '\\', 'a', '/a', '/a/', '\\a\\', '/a/b/', '/a//b', '//', 'C:\\work\\']
    for (const a of values) {
      for (const b of values) {
        const first = { id: 'first', cwd: 'unrelated' }
        const second = { id: 'second', cwd: b }
        expect(pickReviewSession([first, second], { id: 'p', path: a })).toBe(
          norm(a) === norm(first.cwd) ? first : norm(a) === norm(b) ? second : first
        )

        expect(projectOf(a, [{ name: 'P', path: b }])).toEqual(expectedProject(a, b))
      }
    }
  })

  it('reads long paths with many separators in one pass', () => {
    const path = `/work${'/\\'.repeat(50_000)}x`
    const sessions = [
      { id: 'a', cwd: 'other' },
      { id: 'b', cwd: `${path}///` }
    ]
    const started = Date.now()
    expect(pickReviewSession(sessions, { id: 'p', path })).toBe(sessions[1])
    expect(projectOf(`${path}/child`, [{ name: 'P', path: `${path}\\/` }]).name).toBe('P')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
