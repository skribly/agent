/*
 * The plain-text copy of an HTML or Word task attachment decodes named HTML entities through a plain object. The name
 * `constructor` is also a property of Object.prototype, so `&constructor;` was replaced by the text of the Object
 * function instead of staying as written.
 */
import { describe, expect, it } from 'vitest'
import { decodeEntities, htmlToText } from '../src/shared/task-attachments'

describe('named entities in task attachments', () => {
  it('still decodes the known entities', () => {
    expect(decodeEntities('a &amp; b &lt;c&gt; &nbsp;')).toBe('a & b <c>  ')
  })

  it('keeps an unknown entity named like an object property as written', () => {
    expect(decodeEntities('see &constructor; here')).toBe('see &constructor; here')
    expect(htmlToText('<p>see &constructor; here</p>')).toBe('see &constructor; here')
  })
})
