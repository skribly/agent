/*
 * Tests of the rule for a file that is too large to attach: the size limit, quoting a path with spaces, adding the path
 * to the draft, splitting picked files into attachments and draft paths, and finding the paths a message still names.
 */
import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_LIMIT_BYTES,
  draftWithPath,
  namedPaths,
  pathForDraft,
  splitLarge,
  tooLargeToAttach
} from '../src/shared/large-attachment'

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

describe('splitLarge', () => {
  it('attaches the files within the limit and leaves the others for the draft', () => {
    expect(splitLarge(['/a.png', '/big.zip', '/b.txt'], ['/big.zip'])).toEqual({
      attach: ['/a.png', '/b.txt'],
      draft: ['/big.zip']
    })
    expect(splitLarge(['/a.png'])).toEqual({ attach: ['/a.png'], draft: [] })
  })
})

describe('namedPaths', () => {
  it('finds a path written plainly or in quotes, and not one that was deleted from the text', () => {
    const paths = ['/logs/big.log', '/my logs/big "1".log', '/gone.zip']
    expect(namedPaths(`read /logs/big.log and ${pathForDraft(paths[1])}`, paths)).toEqual([paths[0], paths[1]])
    expect(namedPaths('nothing here', paths)).toEqual([])
  })
})
