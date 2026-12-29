/*
 * Measurements shorten application paths in stack frames by reading each frame in one pass.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../src/main/services/measure.ts', import.meta.url), 'utf8')
const start = source.indexOf('const shortenAppFile =')
const end = source.indexOf('function callerSite(', start)
if (start < 0 || end < 0) throw new Error('Could not read the stack frame shortener')
const code = source.slice(start, end).replace('(frame: string): string', '(frame)')
const shortenAppFile = new Function(`${code}\nreturn shortenAppFile`)() as (frame: string) => string

const earlier = (frame: string): string => frame.replace(/\(?file:\/\/[^)]*\/(out|app\.asar)\//, '($1/')

describe('application paths in measured stack frames', () => {
  it('shortens the same frames as the earlier pattern', () => {
    const parts = ['file://', '(', ')', '/', '/out/', '/app.asar/', 'out', 'app.asar', 'x', '$&']
    let seed = 127
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(shortenAppFile(text)).toBe(earlier(text))
    }
    expect(shortenAppFile('run (file:///work/out/main.js:1:2)')).toBe('run (out/main.js:1:2)')
    expect(shortenAppFile('file:///work/app.asar/main.js')).toBe('(app.asar/main.js')
  })

  it('reads a long stack frame with many file addresses in one pass', () => {
    const frame = 'file://'.repeat(100_000)
    const started = Date.now()
    expect(shortenAppFile(frame) === frame).toBe(true)
    expect(shortenAppFile(`${frame}/out/main.js`)).toBe('(out/main.js')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
