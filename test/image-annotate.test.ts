/*
 * Image annotation: which paths count as images, and the name of the marked copy.
 */
import { describe, expect, it } from 'vitest'
import { annotatedName, isImagePath } from '../src/shared/image-annotate'

describe('image annotate', () => {
  it('recognises image paths and names the marked copy', () => {
    expect(isImagePath('/tmp/a.png')).toBe(true)
    expect(isImagePath('C:\\shots\\podglad.jpeg')).toBe(true)
    expect(isImagePath('notes.md')).toBe(false)
    expect(isImagePath('photo.png.txt')).toBe(false)
    expect(annotatedName('makieta.png')).toBe('makieta-oznaczone.png')
    expect(annotatedName('/tmp/makieta-oznaczone.png')).toBe('makieta-oznaczone.png')
    expect(annotatedName('zrzut')).toBe('zrzut-oznaczone.png')
  })
})
