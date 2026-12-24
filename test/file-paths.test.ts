/*
 * Tests for joining a project folder with a path inside it (src/shared/file-paths.ts).
 */
import { describe, expect, it } from 'vitest'
import { absolutePath } from '../src/shared/file-paths'

describe('absolutePath', () => {
  it('joins with a slash on Unix paths', () => {
    expect(absolutePath('/home/me/app', 'src/index.ts')).toBe('/home/me/app/src/index.ts')
    expect(absolutePath('/home/me/app/', 'src/index.ts')).toBe('/home/me/app/src/index.ts')
  })

  it('joins with a backslash on Windows paths', () => {
    expect(absolutePath('C:\\work\\app', 'src/index.ts')).toBe('C:\\work\\app\\src\\index.ts')
  })

  it('returns the folder itself for an empty path', () => {
    expect(absolutePath('/home/me/app', '')).toBe('/home/me/app')
  })
})
