/*
 * Cuts a text to a number of UTF-16 units without leaving half of a surrogate pair at its end: `slice` can cut an emoji
 * in two, and the lone half is not a valid character (a model API refuses it, a file shows a replacement mark). Pure.
 */

export function clipUnits(text: string, max: number): string {
  const cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}
