/*
 * Tests of the review guide picker: a project file wins over the default checklist, `.skribly/review-guide.md` is
 * preferred over `.docs/review-guide.md`, and an empty file is skipped.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_REVIEW_GUIDE, pickReviewGuide } from '../src/shared/review-guide'

describe('review guide', () => {
  it('prefers .skribly/review-guide.md, then .docs, then the default checklist', () => {
    expect(pickReviewGuide({})).toEqual({ text: DEFAULT_REVIEW_GUIDE, fallback: true })
    expect(pickReviewGuide({ '.docs/review-guide.md': '  ' })).toEqual({ text: DEFAULT_REVIEW_GUIDE, fallback: true })
    expect(pickReviewGuide({ '.docs/review-guide.md': 'docs guide\n' })).toEqual({
      path: '.docs/review-guide.md',
      text: 'docs guide\n',
      fallback: false
    })
    expect(
      pickReviewGuide({
        '.skribly/review-guide.md': 'team guide\n',
        '.docs/review-guide.md': 'docs guide\n'
      })
    ).toEqual({ path: '.skribly/review-guide.md', text: 'team guide\n', fallback: false })
  })
})
