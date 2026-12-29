/*
 * Pure matcher of the command palette: every character of the query has to appear in the text in the same order,
 * without regard to case. The palette passes the text as it is shown, so a person finds a command by the words on
 * the screen in every interface language.
 */
export function matchesQuery(text: string, query: string): boolean {
  const t = text.toLowerCase()
  let i = 0
  for (const ch of query.toLowerCase()) {
    i = t.indexOf(ch, i)
    if (i < 0) return false
    i++
  }
  return true
}
