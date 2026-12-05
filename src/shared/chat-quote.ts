/*
 * Pure helpers for quoting a span of an agent answer in the next prompt.
 * The quote is a Markdown blockquote; a comment after it is optional and typed
 * in the composer.
 */
export function quoteBlock(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (!lines.length) return ''
  return `${lines.map((line) => `> ${line}`).join('\n')}\n\n`
}
