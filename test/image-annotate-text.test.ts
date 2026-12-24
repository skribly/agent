/*
 * Tests of the text written on an image annotation: the size follows the image width within limits, and the text is
 * one trimmed line cut to the maximum length.
 */
import { describe, expect, it } from 'vitest'
import { ANNOTATION_TEXT_MAX, annotationText, annotationTextSize } from '../src/shared/image-annotate'

describe('annotationTextSize', () => {
  it('follows the image width', () => {
    expect(annotationTextSize(900)).toBe(30)
  })

  it('stays between the smallest and the largest size', () => {
    expect(annotationTextSize(100)).toBe(14)
    expect(annotationTextSize(6000)).toBe(72)
  })
})

describe('annotationText', () => {
  it('makes one trimmed line', () => {
    expect(annotationText('  fix\n here  ')).toBe('fix here')
  })

  it('cuts a long text', () => {
    expect(annotationText('a'.repeat(ANNOTATION_TEXT_MAX + 10))).toHaveLength(ANNOTATION_TEXT_MAX)
  })
})
