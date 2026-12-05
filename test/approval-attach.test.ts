/*
 * Tests the message sent after an approval answer that carries attached files.
 */
import { describe, expect, it } from 'vitest'
import { MAX_ATTACHED, addAttached, approvalNote, fileLabel, quotePath } from '../src/shared/approval-attach'

describe('approval attachments', () => {
  it('quotes only paths that need it', () => {
    expect(quotePath('/tmp/a.png')).toBe('/tmp/a.png')
    expect(quotePath('/tmp/my shot.png')).toBe('"/tmp/my shot.png"')
  })
  it('adds unique paths up to the limit', () => {
    expect(addAttached(['/a'], ['/a', '/b'])).toEqual(['/a', '/b'])
    const many = Array.from({ length: 20 }, (_, i) => `/f${i}`)
    expect(addAttached([], many)).toHaveLength(MAX_ATTACHED)
  })
  it('writes nothing without files', () => {
    expect(approvalNote([], 'yes')).toBe('')
  })
  it('says what the answer was', () => {
    expect(approvalNote(['/a.png'], 'no')).toMatch(/^Odmówiłem.*: \/a\.png$/)
    expect(approvalNote(['/a.png', '/b c.log'], 'yes')).toMatch(/^Zgoda.*: \/a\.png "\/b c\.log"$/)
  })
  it('shows the file name', () => {
    expect(fileLabel('/x/y/z.png')).toBe('z.png')
    expect(fileLabel('C:\\x\\z.png')).toBe('z.png')
  })
})
