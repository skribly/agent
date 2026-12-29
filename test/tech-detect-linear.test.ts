/*
 * Technology detection reads Python dependency lists and Rails declarations in one pass.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { detectTechnologies, pythonPackages } from '../src/main/services/tech-detect'

const earlier = (text: string): string[] => {
  const names = new Set<string>()
  for (const m of text.matchAll(/^\s*(?:dependencies|optional-dependencies\.\w+|[\w-]+)\s*=\s*\[([^\]]*)\]/gm)) {
    for (const s of (m[1] ?? '').matchAll(/["']([^"']+)["']/g)) {
      const found = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(s[1] ?? '')
      if (found) names.add((found[1] ?? '').toLowerCase())
    }
  }
  return [...names]
}

describe('linear technology detection', () => {
  let root = ''
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'tech-detect-'))
  })
  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })
  const gemfile = (content: string): boolean => {
    fs.writeFileSync(path.join(root, 'Gemfile'), content)
    return detectTechnologies(root).some((technology) => technology.id === 'rails')
  }

  it('reads the same Python packages as the earlier search', () => {
    const parts = [
      'dependencies',
      'optional-dependencies',
      '.',
      'a',
      '-',
      '=',
      '[',
      ']',
      '"django"',
      "'flask'",
      ' ',
      '\n',
      '\r',
      '\u2028',
      '\u2029',
      '#',
      '[tool]'
    ]
    let seed = 142
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect([pythonPackages(text, undefined), text]).toEqual([earlier(text), text])
    }
    for (let count = 0; count < 300; count += 1) {
      let text = ''
      for (let index = 0; index < 4; index += 1) {
        text += ['', ' ', '\n', '\r', 'x'][random(5)]
        text += ['dependencies', 'optional-dependencies.dev', 'optional-dependencies.', 'x-y'][random(4)]
        text += ['', ' ', '\n', '\r\n'][random(4)]
        text += ['=', '= =', ''][random(3)]
        text += ['', ' ', '\n'][random(3)]
        text += ['["django"]', '[', '["flask"', ']', '["pytest"]\n'][random(5)]
      }
      expect([pythonPackages(text, undefined), text]).toEqual([earlier(text), text])
    }
  })

  it('detects Rails in the same places as the earlier search', () => {
    const parts = ['gem', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '"rails"', "'rails'", '\'rails"', 'x', '#']
    let seed = 7
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 300; count += 1) {
      let text = ''
      const length = random(8)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect([gemfile(text), text]).toEqual([/^\s*gem\s+["']rails["']/m.test(text), text])
    }
    expect(gemfile('\n  gem "rails"')).toBe(true)
  })

  it('reads long manifests with many line breaks', () => {
    const started = Date.now()
    expect(pythonPackages(`${'\n'.repeat(100_000)}dependencies = ["django"]`, undefined)).toEqual(['django'])
    expect(pythonPackages('dependencies = [\n'.repeat(10_000), undefined)).toEqual([])
    expect(gemfile('\n'.repeat(100_000))).toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
