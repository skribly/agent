/*
 * Quotes a text another person typed, for the Markdown files an agent reads, the same way Skribly Tracker writes them.
 * Every line of the text starts with ">", so a typed line can never open a section of the file, stand in for a comment
 * of somebody else or end the quote. `oneLine` keeps a title, a name or a label on its own line, and `unquoted` gives
 * the text back for a form; a text that is not a quote from the first line to the last comes back as it is.
 */

export const oneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim()

export const quoted = (text: string): string =>
  text
    .trim()
    .split(/\r\n|\r|\n/u)
    .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
    .join('\n')

export function unquoted(text: string): string {
  const lines = text.trim().split(/\r\n|\r|\n/u)
  if (!lines.every((line) => line.startsWith('>'))) return text
  return lines.map((line) => line.replace(/^> ?/u, '')).join('\n')
}
