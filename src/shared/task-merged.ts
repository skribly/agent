/*
 * Pure helper for the stage of a task that is set from a merge: STATE.md gets "Etap: gotowe" and a next step that says
 * why, with the rest of the file and its line endings untouched.
 */

export const MERGED_NEXT = 'zadanie scalone, można je zarchiwizować'

const setField = (text: string, name: string, value: string): string => {
  const line = new RegExp(`^${name}:.*$`, 'mi')
  return line.test(text) ? text.replace(line, `${name}: ${value}`) : `${text.replace(/\s*$/, '')}\n${name}: ${value}\n`
}

export function markMerged(text: string): string {
  return setField(setField(text, 'Etap', 'gotowe'), 'Następny krok', MERGED_NEXT)
}
