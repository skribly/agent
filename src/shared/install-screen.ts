/*
 * Reads the screen of a hidden installer or sign-in and says what the app should show instead of a terminal: how far a
 * download is, the address and the one-time code of a sign-in, and the question the program waits on. A question is a
 * choice (a menu with a marked row, yes or no, the [Y] letters of PowerShell), a text to paste (the code of a sign-in),
 * a password, or a plain Enter. Only what stands at the bottom of the screen counts, so an answered question that
 * scrolled up is not asked again. installKeys turns an answer into the keys the program expects, sent one after another.
 * The address must be https and look like a sign-in page; an address printed over several lines is put together.
 */
export interface InstallAsk {
  kind: 'choice' | 'text' | 'secret' | 'enter'
  question: string
  options?: string[]
  key: string
}

export interface InstallScreen {
  line: string
  percent?: number
  url?: string
  code?: string
  ask?: InstallAsk
}

export interface InstallAnswer {
  option?: number
  text?: string
}

interface Found {
  ask: InstallAsk
  keys: string[][]
}

const DOWN = '\x1b[B'
const UP = '\x1b[A'
const BOX = /[│┃║╭╮╰╯┌┐└┘─━═┏┓┗┛▀▄█▌▐▖▗▘▝▙▟▛▜▚▞░▒▓]+/g
const MARKED = /^(\s*)([●◉❯›▸▶➜→>*])\s+(?=\S)/
const PLAIN = /^(\s*)(?:[○◯◌]\s+)?(?=\S)/
const NUMBER = /^(\d{1,2})[.)]\s+/
const SIGN_IN = /oauth|authori[sz]e|log-?in|sign-?in|device|\bauth\b|\/auth|activate/i
const URL_PART = /^[\w\-.~:/?#[\]@!$&'()*+,;=%]+$/
const AFTER_MENU = 10

const tidy = (line: string): string => line.replace(BOX, ' ').trimEnd()

const bytes = (n: string, unit: string): number => Number(n) * 1024 ** ('KMG'.indexOf(unit[0].toUpperCase()) + 1)

function percentOf(line: string): number | undefined {
  const share = [...line.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)].at(-1)
  if (share && Number(share[1]) <= 100) return Math.floor(Number(share[1]))
  const size = /([\d.]+)\s?([KMG]i?B)\s*\/\s*([\d.]+)\s?([KMG]i?B)/i.exec(line)
  if (!size) return undefined
  const all = bytes(size[3], size[4])
  const part = bytes(size[1], size[2]) / all
  return all > 0 && part <= 1 ? Math.floor(part * 100) : undefined
}

export function signInUrl(lines: string[]): string | undefined {
  let found: string | undefined
  for (let i = 0; i < lines.length; i++) {
    const at = lines[i].search(/https:\/\//)
    if (at < 0) continue
    let url = lines[i].slice(at).split(/\s/)[0]
    let width = lines[i].length
    if (lines[i].endsWith(url))
      for (let next = i + 1; next < lines.length; next++) {
        const part = lines[next].trim()
        if (width < 60 || !part || !URL_PART.test(part) || part.includes('://')) break
        url += part
        width = lines[next].length
      }
    url = url.replace(/[.,;:'")\]]+$/, '')
    if (SIGN_IN.test(url) && URL.canParse(url)) found = url
  }
  return found
}

const oneTimeCode = (lines: string[]): string | undefined =>
  /\bcode\b[^\n]{0,60}?[\s:]([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/.exec(lines.join('\n').replace(/\n+/g, ' '))?.[1]

function questionAbove(lines: string[], first: number): { text: string; asks: boolean } {
  const above: string[] = []
  for (let i = first - 1; i >= 0 && above.length < 6; i--) if (lines[i].trim()) above.push(lines[i].trim())
  const asked = above.find((line) => /\?$|^\?\s/.test(line)) ?? above.find((line) => line.endsWith(':'))
  return { text: (asked ?? above[0] ?? '').replace(/^\?\s+/, ''), asks: asked !== undefined }
}

function choice(question: string, options: string[], keys: string[][]): Found {
  return { ask: { kind: 'choice', question, options, key: `choice|${question}|${options.join('|')}` }, keys }
}

const arrows = (by: number): string[] => [...Array.from({ length: Math.abs(by) }, () => (by > 0 ? DOWN : UP)), '\r']

function menu(lines: string[]): Found | undefined {
  for (let at = lines.length - 1; at >= 0; at--) {
    const marked = MARKED.exec(lines[at])
    if (!marked) continue
    const column = marked[0].length
    const textAt = (i: number): string | undefined => {
      const line = lines[i]
      if (line === undefined || !line.trim()) return undefined
      const start = PLAIN.exec(line)?.[0].length
      return start === column ? line.slice(column).trim() : undefined
    }
    const rows = [lines[at].slice(column).trim()]
    let first = at
    for (let text = textAt(first - 1); text !== undefined; text = textAt(first - 1)) {
      rows.unshift(text)
      first--
    }
    let last = at
    for (let text = textAt(last + 1); text !== undefined; text = textAt(last + 1)) {
      rows.push(text)
      last++
    }
    if (rows.length < 2 || rows.length > 12) continue
    const numbered = rows.every((row, i) => Number(NUMBER.exec(row)?.[1]) === i + 1)
    const { text: question, asks } = questionAbove(lines, first)
    if (!numbered && !asks) continue
    if (lines.slice(last + 1).filter((line) => line.trim()).length > AFTER_MENU) return undefined
    const selected = at - first
    return choice(
      question,
      rows.map((row) => row.replace(NUMBER, '')),
      rows.map((_, i) => arrows(i - selected))
    )
  }
  return undefined
}

const plain = (kind: InstallAsk['kind'], question: string): Found => ({
  ask: { kind, question, key: `${kind}|${question}` },
  keys: [['\r']]
})

function promptLine(lines: string[]): Found | undefined {
  const filled = lines.map((line) => line.trim()).filter(Boolean)
  const line = filled.at(-1) ?? ''
  const letters = [...line.matchAll(/\[(\w)\]\s+([^[\]()]+?)(?=\s*(?:\[|\(|:|$))/g)]
  if (letters.length > 1 && /[:>]$/.test(line))
    return choice(
      filled.at(-2) ?? '',
      letters.map((m) => m[2]),
      letters.map((m) => [m[1], '\r'])
    )
  if (/[([](y\/n|yes\/no)[)\]]\s*[:?>]?$/i.test(line)) {
    const long = /yes\/no/i.test(line)
    return choice(
      line.replace(/^\?\s+/, '').replace(/\s*[([](y\/n|yes\/no)[)\]]\s*[:?>]?$/i, ''),
      ['yes', 'no'],
      [
        [long ? 'yes' : 'y', '\r'],
        [long ? 'no' : 'n', '\r']
      ]
    )
  }
  if (/(password|passphrase|hasło)[^:]*:$/i.test(line)) return plain('secret', line.replace(/:$/, ''))
  const code = filled.slice(-4).findLast((l) => /\b(paste|enter|input|type)\b.{0,40}\b(code|token)\b/i.test(l))
  if (code && !/https?:/.test(code)) return plain('text', code.replace(/\s*[>:]\s*$/, ''))
  if (/press\b.*\b(enter|return|any key)\b/i.test(line)) return plain('enter', line)
  return undefined
}

const ask = (lines: string[]): Found | undefined => promptLine(lines) ?? menu(lines)

const clean = (text: string): string[] => text.split('\n').map(tidy)

export function readInstallScreen(text: string, login: boolean): InstallScreen {
  const lines = clean(text)
  const line = lines.findLast((l) => l.trim())?.trim() ?? ''
  const percent = percentOf(line)
  const url = login ? signInUrl(lines) : undefined
  const code = login ? oneTimeCode(lines) : undefined
  const found = ask(lines)
  return {
    line: line.slice(0, 160),
    ...(percent === undefined ? {} : { percent }),
    ...(url ? { url } : {}),
    ...(code ? { code } : {}),
    ...(found ? { ask: found.ask } : {})
  }
}

export function installKeys(text: string, key: string, answer: InstallAnswer): string[] | undefined {
  const found = ask(clean(text))
  if (!found || found.ask.key !== key) return undefined
  if (found.ask.kind === 'choice') return found.keys[answer.option ?? -1]
  if (found.ask.kind === 'enter') return ['\r']
  const typed = [...(answer.text ?? '')]
    .filter((c) => c >= ' ' && c !== '\x7f')
    .join('')
    .slice(0, 4096)
  const value = found.ask.kind === 'text' ? typed.trim() : typed
  return value ? [value, '\r'] : undefined
}
