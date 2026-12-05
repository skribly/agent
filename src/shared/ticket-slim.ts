/*
 * Slims the text of a tracker ticket before it is saved for an agent: quoted e-mail history, signatures and quotes that
 * repeat what the ticket already says are cut, and a marker such as "[… cut: quoted history]" stays where text was cut,
 * so a reader sees that something was removed. Pure and without Node or Electron, so the main process and the tests use
 * the same code. The data sent to the tracker is never touched; only the copy written to TASK.md is slimmed.
 * What is cut: from "On … wrote:", "W dniu … pisze:", "-----Original Message-----" or an "Od:/From: … Wysłano:/Sent:"
 * header to the end (the attribution needs a digit or an address, so ordinary prose is safe); runs of lines that start
 * with ">"; a "-- " signature line with the few short lines after it; a closing such as "Pozdrawiam" or "Best regards"
 * with a name, only at the very end and only when at most four short lines follow; and paragraphs of 60 characters or
 * more that already appear earlier in the ticket. Fenced code blocks (``` or ~~~) are never cut or scanned. Text above
 * 64 KB is left as it is, and every pattern and scan is linear, so hostile input cannot make it slow.
 */

export const CUT_QUOTED = '[… cut: quoted history]'
export const CUT_SIGNATURE = '[… cut: signature]'
export const CUT_REPEATED = '[… cut: repeated quote]'

const MARKERS = new Set([CUT_QUOTED, CUT_SIGNATURE, CUT_REPEATED])
const FENCE = /^\s*(```|~~~)/
const START = /^\s*(on|w dniu|dnia)\s/i
const WROTE = /\b(?:wrote|pisze|napisał(?:a|o)?|napisali)\s*:?$/i
const ORIGINAL =
  /^[-–—_=*\s]*(original message|oryginalna wiadomość|wiadomość oryginalna|pierwotna wiadomość)[-–—_=*\s]*$/i
const FROM = /^\s*\**(from|od)\**\s*:\s*\S/i
const SENT = /^\s*\**(sent|wysłano|date|data)\**\s*:\s*\S/i
const SIGNATURE = /^--\s?$/
const CLOSING =
  /^(pozdrawiam|pozdrowienia|z poważaniem|z wyrazami szacunku|serdecznie pozdrawiam|miłego dnia|best regards|kind regards|warm regards|regards|best|thanks|thank you|many thanks|cheers|sincerely|yours sincerely|dzięki|dziękuję)(?:[,.!]+)?(?:\s+([A-ZŁŚŻŹĆŃÓ][\p{L}.'-]*(?:\s+[A-ZŁŚŻŹĆŃÓ][\p{L}.'-]*){0,2}))?$/iu

const isQuoteLine = (line: string): boolean => /^\s{0,3}>(?!=)/.test(line)

function attributionLength(lines: string[], i: number): number {
  if (!START.test(lines[i])) return 0
  for (let n = 1; n <= 3 && i + n <= lines.length; n++) {
    const joined = lines.slice(i, i + n).join(' ')
    if (WROTE.test(joined.trimEnd())) return /\d|@/.test(joined) ? n : 0
    if (!lines[i + n]?.trim()) return 0
  }
  return 0
}

function codeMask(lines: string[]): boolean[] {
  const mask: boolean[] = []
  let fence = ''
  for (const line of lines) {
    const m = FENCE.exec(line)
    if (fence) {
      mask.push(true)
      if (m && m[1] === fence) fence = ''
    } else if (m) {
      fence = m[1]
      mask.push(true)
    } else mask.push(false)
  }
  return mask
}

function cutHistory(lines: string[]): string[] {
  const code = codeMask(lines)
  for (let i = 0; i < lines.length; i++) {
    if (code[i] || MARKERS.has(lines[i])) continue
    const attribution = attributionLength(lines, i)
    if (attribution) {
      let next = i + attribution
      while (next < lines.length && !lines[next].trim()) next++
      if (next < lines.length && isQuoteLine(lines[next])) continue
      return [...lines.slice(0, i), CUT_QUOTED]
    }
    if (ORIGINAL.test(lines[i])) return [...lines.slice(0, i), CUT_QUOTED]
    if (FROM.test(lines[i])) {
      const near = lines.slice(i + 1, i + 5)
      if (near.some((l) => SENT.test(l)) && near.some((l) => /^\s*\**(to|do|subject|temat|cc)\**\s*:/i.test(l)))
        return [...lines.slice(0, i), CUT_QUOTED]
    }
  }
  return lines
}

function cutQuotes(lines: string[]): string[] {
  const code = codeMask(lines)
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (code[i]) {
      out.push(lines[i])
      continue
    }
    const attribution = attributionLength(lines, i)
    let start = i
    if (attribution) {
      let next = i + attribution
      while (next < lines.length && !lines[next].trim()) next++
      if (next < lines.length && isQuoteLine(lines[next])) start = next
      else {
        out.push(lines[i])
        continue
      }
    }
    if (!isQuoteLine(lines[start])) {
      out.push(lines[i])
      continue
    }
    let end = start
    for (let j = start + 1; j < lines.length; j++) {
      if (code[j]) break
      if (isQuoteLine(lines[j])) end = j
      else if (!lines[j].trim() && j + 1 < lines.length && isQuoteLine(lines[j + 1])) continue
      else break
    }
    out.push(CUT_QUOTED)
    i = end
  }
  return out
}

function cutSignature(lines: string[]): string[] {
  const code = codeMask(lines)
  const n = lines.length
  const count = Array.from({ length: n + 1 }, () => 0)
  const longest = Array.from({ length: n + 1 }, () => 0)
  const longestTrim = Array.from({ length: n + 1 }, () => 0)
  let lastCode = -1
  for (let i = n - 1; i >= 0; i--) {
    const counted = Boolean(lines[i].trim()) && !MARKERS.has(lines[i])
    count[i] = count[i + 1] + (counted ? 1 : 0)
    longest[i] = counted ? Math.max(longest[i + 1], lines[i].length) : longest[i + 1]
    longestTrim[i] = counted ? Math.max(longestTrim[i + 1], lines[i].trim().length) : longestTrim[i + 1]
    if (code[i] && lastCode < 0) lastCode = i
  }
  const keepMarkers = (i: number) => lines.slice(i + 1).filter((l) => MARKERS.has(l))
  for (let i = 0; i < n; i++) {
    if (code[i] || MARKERS.has(lines[i]) || count[i + 1] > 10 || i < lastCode) continue
    const restCount = count[i + 1]
    if (SIGNATURE.test(lines[i]) && longest[i + 1] <= 100)
      return [...lines.slice(0, i), CUT_SIGNATURE, ...keepMarkers(i)]
    const trimmed = lines[i].trim()
    if (trimmed.length > 40) continue
    const closing = CLOSING.exec(trimmed)
    if (closing) {
      const oneLine = Boolean(closing[2]) && restCount === 0
      const withName = !closing[2] && restCount >= 1 && restCount <= 4 && longestTrim[i + 1] <= 60
      if (oneLine || withName) return [...lines.slice(0, i), CUT_SIGNATURE, ...keepMarkers(i)]
    }
  }
  return lines
}

const norm = (text: string): string =>
  text
    .toLowerCase()
    .replace(/^[ \t]*>+[ \t]?/gm, '')
    .replace(/[*_`~#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

function cutRepeated(lines: string[], earlier: string[]): string[] {
  if (!earlier.length) return lines
  const corpus = earlier.map(norm).join('\n')
  const code = codeMask(lines)
  const out: string[] = []
  let block: string[] = []
  const flush = () => {
    if (!block.length) return
    const text = norm(block.join('\n'))
    out.push(...(text.length >= 60 && corpus.includes(text) ? [CUT_REPEATED] : block))
    block = []
  }
  lines.forEach((line, i) => {
    if (code[i]) {
      flush()
      out.push(line)
    } else if (!line.trim()) {
      flush()
      out.push(line)
    } else block.push(line)
  })
  flush()
  return out
}

function tidy(lines: string[]): string {
  const out: string[] = []
  for (const line of lines) {
    if (MARKERS.has(line)) {
      let last = out.length - 1
      while (last >= 0 && !out[last].trim()) last--
      if (out[last] === line) continue
    }
    out.push(line)
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()
}

export const MAX_SLIM_CHARS = 64 * 1024

export function slimText(text: string, earlier: string[] = []): string {
  if (!text || text.length > MAX_SLIM_CHARS) return text
  const unified = text.replace(/\r\n?/g, '\n')
  const lines = unified.split('\n')
  const corpus = earlier.filter((e) => e.length <= MAX_SLIM_CHARS)
  const slim = tidy(cutRepeated(cutSignature(cutQuotes(cutHistory(lines))), corpus))
  return slim === unified.trimEnd() ? text : slim
}

export interface SlimTicket {
  description?: string
  comments?: Array<{ author: string; date: string; body: string }>
}

export function slimTicket<T extends SlimTicket>(ticket: T): T {
  const earlier: string[] = []
  const description = ticket.description === undefined ? undefined : slimText(ticket.description)
  if (ticket.description) earlier.push(ticket.description)
  const comments = ticket.comments?.map((c) => {
    const body = slimText(c.body, earlier)
    earlier.push(c.body)
    return { ...c, body }
  })
  return { ...ticket, ...(description === undefined ? {} : { description }), ...(comments ? { comments } : {}) }
}
