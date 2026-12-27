/*
 * Finds what should not be seen on a shared screen in a piece of text: secrets (the patterns of additions.ts), e-mail
 * addresses, one-time codes on a line that speaks of a code, and the names of the person's accounts given by the caller.
 * Returns character ranges and changes nothing. rangesOfPieces reads a text made of neighbouring pieces both whole and
 * piece by piece: a key can be split by syntax colours, and two labels side by side are not one word. A git address such as `git@github.com` is not an e-mail address.
 * A private key in PEM is hidden with its body, also when only a part of it is on the screen (pem-text.ts).
 */
import { secretRanges } from './additions'
import { pemBlocks, pemBodies, type TextRange } from './pem-text'

export type { TextRange }

const EMAIL = /(?<![\w.+-])(?!git@)[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,24}\b/gi
const CODE_LINE = /\b(?:code|codes|kod|kodu|codice|código|codigo)\b/i
const CODE = /\b(?=[A-Z0-9]*[A-Z0-9]-)[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/g
const MIN_NAME = 3
export const nameMatcher = (names: readonly string[]): RegExp | undefined => {
  const list = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= MIN_NAME))]
    .toSorted((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return list.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.join('|')})(?![\\p{L}\\p{N}_])`, 'giu') : undefined
}

function merge(found: readonly TextRange[]): TextRange[] {
  const merged: TextRange[] = []
  for (const range of found.toSorted((a, b) => a[0] - b[0])) {
    const last = merged.at(-1)
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  return merged
}

export function privateRanges(text: string, names?: RegExp): TextRange[] {
  if (text.length < MIN_NAME) return []
  const found: TextRange[] = [...secretRanges(text), ...pemBodies(text), ...pemBlocks(text)]
  const add = (re: RegExp, source: string, offset = 0): void => {
    for (const m of source.matchAll(re)) found.push([offset + m.index, offset + m.index + m[0].length])
  }
  if (text.includes('@')) add(EMAIL, text)
  if (names) add(names, text)
  let at = 0
  for (const line of text.split('\n')) {
    if (CODE_LINE.test(line)) add(CODE, line, at)
    at += line.length + 1
  }
  return merge(found)
}

export function rangesOfPieces(text: string, starts: readonly number[], names?: RegExp): TextRange[] {
  const whole = privateRanges(text, names)
  if (starts.length < 2) return whole
  const own = starts.flatMap((start, i) =>
    privateRanges(text.slice(start, starts[i + 1]), names).map(([a, b]): TextRange => [start + a, start + b])
  )
  return merge([...whole, ...own])
}
