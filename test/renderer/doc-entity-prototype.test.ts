/*
 * The Documents view decodes named HTML entities in document text through a plain object. The name `constructor` is
 * also a property of Object.prototype, so `&constructor;` was shown as the text of the Object function.
 */
import { describe, expect, it } from 'vitest'
import { decodeEntities } from '../../src/renderer/src/lib/doc-render'

describe('named entities in documents', () => {
  it('still decodes the known entities', () => {
    expect(decodeEntities('a &amp; b &lt;c&gt;')).toBe('a & b <c>')
  })

  it('keeps an unknown entity named like an object property as written', () => {
    expect(decodeEntities('see &constructor; here')).toBe('see &constructor; here')
  })
})
