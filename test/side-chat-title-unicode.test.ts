/*
 * sideTitle (src/shared/side-chat.ts) keeps the first 80 UTF-16 units of "Pobocznie · <title>". A title with an emoji
 * at the cut must not end in half of a surrogate pair, which shows as a replacement character.
 */
import { describe, expect, it } from 'vitest'
import { sideTitle } from '../src/shared/side-chat'

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

describe('sideTitle', () => {
  it('prefixes the title and cuts long titles to 80 units', () => {
    expect(sideTitle('Login')).toBe('Pobocznie · Login')
    expect(sideTitle('x'.repeat(100))).toBe(`Pobocznie · ${'x'.repeat(68)}`)
  })

  it('does not cut an emoji in half at the 80th unit', () => {
    const title = sideTitle(`${'a'.repeat(67)}😀tail`)
    expect(LONE_SURROGATE.test(title)).toBe(false)
  })
})
