/*
 * Tests of the rule for a pasted image that is too large to attach: the size limit, quoting a path with spaces, and
 * adding the path to the draft.
 */
import { describe, expect, it } from 'vitest'
import { ATTACHMENT_LIMIT_BYTES, draftWithPath, pathForDraft, tooLargeToAttach } from '../src/shared/large-attachment'

describe('tooLargeToAttach', () => {
  it('is true only above the limit', () => {
    expect(tooLargeToAttach(ATTACHMENT_LIMIT_BYTES)).toBe(false)
    expect(tooLargeToAttach(ATTACHMENT_LIMIT_BYTES + 1)).toBe(true)
    expect(tooLargeToAttach(10, 5)).toBe(true)
  })
})

describe('pathForDraft', () => {
  it('leaves a plain path as it is and quotes a path with spaces', () => {
    expect(pathForDraft('/home/me/a.png')).toBe('/home/me/a.png')
    expect(pathForDraft('/home/me/my file.png')).toBe('"/home/me/my file.png"')
  })

  it('gives nothing for an empty path', () => {
    expect(pathForDraft('  ')).toBe('')
  })
})

describe('draftWithPath', () => {
  it('puts the path into an empty draft and after the text of a draft', () => {
    expect(draftWithPath('', '/a.png')).toBe('/a.png')
    expect(draftWithPath('look at', '/a.png')).toBe('look at /a.png')
  })
})
