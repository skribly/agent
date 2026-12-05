/*
 * When a file of the Code view opens as a rendered Markdown preview: only a new .md or .markdown tab, and never when
 * jumping to a line or when the tab is already open.
 */
import { describe, expect, it } from 'vitest'
import { isMarkdownFile, markdownPreviewOnOpen } from '../src/shared/markdown-preview'

describe('markdown preview', () => {
  it('recognises Markdown file names', () => {
    expect(isMarkdownFile('docs/how-to.md')).toBe(true)
    expect(isMarkdownFile('README.MARKDOWN')).toBe(true)
    expect(isMarkdownFile('notes.mdx')).toBe(false)
    expect(isMarkdownFile('readme.ts')).toBe(false)
    expect(isMarkdownFile('hidden.md.txt')).toBe(false)
    expect(isMarkdownFile('C:\\\\docs\\\\guide.md')).toBe(true)
  })

  it('opens a new Markdown tab from the tree as a preview', () => {
    expect(markdownPreviewOnOpen('docs/guide.md', false)).toBe(true)
    expect(markdownPreviewOnOpen('docs/guide.md', false, true)).toBe(false)
    expect(markdownPreviewOnOpen('docs/guide.md', true)).toBe(false)
    expect(markdownPreviewOnOpen('src/app.ts', false)).toBe(false)
  })
})
