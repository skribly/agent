/*
 * Which files of the Code view open as a rendered Markdown preview: a .md or .markdown file opened from the file tree
 * (a new tab, with no line to jump to). Search, a reveal, or a tab that is already open still shows the source. The
 * preview itself is rendered in the editor area.
 */

const MARKDOWN_FILE = /\.(?:md|markdown)$/i

export const isMarkdownFile = (path: string): boolean =>
  MARKDOWN_FILE.test(path.replace(/\\/g, '/').split('/').pop() || '')

export const markdownPreviewOnOpen = (path: string, alreadyOpen: boolean, jump?: boolean): boolean =>
  isMarkdownFile(path) && !alreadyOpen && !jump
