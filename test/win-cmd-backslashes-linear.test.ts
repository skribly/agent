/*
 * Windows command arguments escape backslashes and quotes in one pass and produce the same text as before.
 */
import { describe, expect, it } from 'vitest'
import { escapeArgument } from '../src/shared/win-cmd'

const META = /([()\][%!^"`<>&|;, *?])/g

const earlier = (arg: string, doubleEscape: boolean): string => {
  const quoted = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')
  const escaped = `"${quoted}"`.replace(META, '^$1')
  return doubleEscape ? escaped.replace(META, '^$1') : escaped
}

describe('backslashes in Windows command arguments', () => {
  it('escapes arguments the same way as the earlier patterns', () => {
    const parts = ['a', '\\', '\\\\', '"', ' ', '&', '😀']
    let seed = 114
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(16)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(escapeArgument(text)).toBe(earlier(text, false))
      expect(escapeArgument(text, true)).toBe(earlier(text, true))
    }
    expect(() => escapeArgument('a\nb')).toThrow('Argument polecenia')
  })

  it('reads a long argument with many backslashes in one pass', () => {
    const arg = `${'\\'.repeat(100_000)}x`
    const started = Date.now()
    expect(escapeArgument(arg) === `^"${arg}^"`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
