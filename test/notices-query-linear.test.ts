/*
 * The notices generator removes query suffixes from imported package names without reading the same suffix again.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { importedNames } from '../scripts/notices.mjs'

const earlier = (specs: string[]): string[] => {
  const names = new Set<string>()
  for (const spec of specs) {
    const clean = spec.replace(/\?.*$/, '')
    const bare = !/^(?:\.|\/|node:|@\/|@shared\/|virtual:|data:|https?:)/.test(clean) && clean !== '@shared'
    if (bare && clean) names.add(clean.split('/')[0] ?? clean)
  }
  return [...names].toSorted()
}

describe('query suffixes of imported packages', () => {
  let root = ''
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-query-'))
    fs.mkdirSync(path.join(root, 'src'))
  })
  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  const namesOf = (specs: string[]): string[] => {
    fs.writeFileSync(path.join(root, 'src', 'index.ts'), specs.map((spec) => `import('${spec}')`).join('\n'))
    return importedNames(root)
  }

  it('removes the same suffixes as the earlier pattern', () => {
    const parts = ['a', '?', '?', '\r', '\u2028', '\u2029', 'b']
    let seed = 153
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 100; count += 1) {
      const specs: string[] = []
      for (let index = 0; index < 5; index += 1) {
        let spec = 'pkg'
        const length = random(8)
        for (let j = 0; j < length; j += 1) spec += parts[random(parts.length)] ?? ''
        specs.push(spec)
      }
      expect([namesOf(specs), JSON.stringify(specs)]).toEqual([earlier(specs), JSON.stringify(specs)])
    }
    expect(namesOf(['alpha?raw', 'beta'])).toEqual(['alpha', 'beta'])
  })

  it('reads a long suffix once', () => {
    const started = Date.now()
    expect(namesOf([`alpha${'?'.repeat(100_000)}\r?raw`])).toEqual([`alpha${'?'.repeat(100_000)}\r`])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
