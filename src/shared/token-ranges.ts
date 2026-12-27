/*
 * Finds web tokens (JWT) and a name with a password in an address, as character ranges, reading each sign of the text a
 * fixed number of times. A plain pattern for either can begin at many places of one long run of signs and reads the rest
 * of the run again from each, so a text of a guest or a tracker could hold the app for minutes.
 * webTokens cuts a run at its dots: only the first `eyJ` of a part matters, because a later one has the same parts after
 * it. The part after the first dot begins with `eyJ` too, unless any part is asked for, as the screen mask does.
 * urlCredentials looks for the part after the scheme and walks back to where the scheme begins.
 */
import type { TextRange } from './pem-text'

const RUN = /[\w.-]+/g
const HEAD = /(?:^|-)eyJ/
const MIN_PART = 10
const MIN_HEAD = MIN_PART + 'eyJ'.length
const AFTER_SCHEME = /:\/\/[^\s/:@$]+:(?!\$|\{)[^\s/@]+@/g

function lastWordEnd(part: string): number {
  let end = part.length
  while (end > 0 && part[end - 1] === '-') end--
  return end
}

export function webTokens(text: string, anyClaims = false): TextRange[] {
  const found: TextRange[] = []
  if (!text.includes('eyJ')) return found
  for (const run of text.matchAll(RUN)) {
    const parts = run[0].split('.')
    let at = run.index
    for (let i = 0; i + 2 < parts.length; i++) {
      const [part, claims, signature] = [parts[i], parts[i + 1], parts[i + 2]]
      const head = HEAD.exec(part)
      const start = head ? head.index + head[0].length - 'eyJ'.length : part.length
      const isToken =
        part.length - start >= MIN_HEAD &&
        (anyClaims ? claims.length >= MIN_PART : claims.length >= MIN_HEAD && claims.startsWith('eyJ'))
      const end = anyClaims ? signature.length : lastWordEnd(signature)
      if (isToken && end >= MIN_PART) {
        const from = at + part.length + claims.length + 2
        found.push([at + start, from + end])
        at = from
        i += 2
      }
      at += parts[i].length + 1
    }
  }
  return found
}

function schemeStart(text: string, end: number): number {
  let start = -1
  for (let i = end - 1; i >= 0 && /[a-z0-9+.-]/i.test(text[i]); i--)
    if (/[a-z]/i.test(text[i]) && !/\w/.test(text[i - 1] ?? '')) start = i
  return start
}

export function urlCredentials(text: string): TextRange[] {
  const found: TextRange[] = []
  for (const m of text.matchAll(AFTER_SCHEME)) {
    const start = schemeStart(text, m.index)
    if (start >= 0) found.push([start, m.index + m[0].length])
  }
  return found
}
