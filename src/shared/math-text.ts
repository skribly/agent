/*
 * Finds LaTeX formulas in a text: $$...$$ and \[...\] on a line of their own, $...$ and \(...\) inside a sentence, and a
 * fenced block marked "math". A dollar sign is far more often a price or a shell variable, so $...$ is a formula only
 * by the rule GitHub and Pandoc use (no space inside the signs, no letter, digit or bracket right after them) and never
 * when it holds plain words. In Markdown \( and \[ are also escaped brackets, so there they need something that only
 * LaTeX has (looksLikeTex). splitMath cuts the plain text of an agent's answer into text and formulas; code in it, in
 * a fence or between backticks, is left alone. The pieces put together are always the text that came in.
 */

export const MAX_FORMULA_CHARS = 5000

export interface Formula {
  raw: string
  tex: string
  display: boolean
}

export type MathPart = string | Formula

const DISPLAY_DOLLARS = /\$\$((?:\\[\s\S]|(?!\$\$)[^\\]){1,5000}?)\$\$/y
const DISPLAY_BRACKETS = /\\\[((?:(?!\\\])[\s\S]){1,5000}?)\\\]/y
const INLINE_BRACKETS = /\\\(((?:(?!\\\))[\s\S]){1,5000}?)\\\)/y
const INLINE_DOLLARS = /\$((?:\\[\s\S]|[^\\$]){1,5000}?)\$(?![\w({$])/y
const FENCE = /( {0,3})(`{3,}|~{3,})([^\n]*)(?:\n|$)/y
const BLANK_LINE = /\n[ \t]*\n/

const at = (pattern: RegExp, text: string, index: number): RegExpExecArray | null => {
  pattern.lastIndex = index
  return pattern.exec(text)
}

const looksLikeTex = (tex: string): boolean => /\\[a-z]{2,}|\^|_\{/i.test(tex)
const isProse = (tex: string): boolean => /\s/.test(tex) && /[a-z]{2,}/i.test(tex) && !/[\\^_{}=<>]/.test(tex)

function formula(match: RegExpExecArray | null, display: boolean): Formula | undefined {
  const tex = match?.[1].trim()
  return match && tex && !BLANK_LINE.test(match[1]) ? { raw: match[0], tex, display } : undefined
}

export function mathAt(text: string, index: number, before: string, markdown: boolean): Formula | undefined {
  if (text[index] === '\\') {
    const found =
      text[index + 1] === '['
        ? formula(at(DISPLAY_BRACKETS, text, index), true)
        : text[index + 1] === '('
          ? formula(at(INLINE_BRACKETS, text, index), false)
          : undefined
    return found && (!markdown || looksLikeTex(found.tex)) ? found : undefined
  }
  if (text[index] !== '$' || /[\w$]/.test(before)) return undefined
  if (text[index + 1] === '$') return formula(at(DISPLAY_DOLLARS, text, index), true)
  const match = at(INLINE_DOLLARS, text, index)
  if (!match || /^\s|\s$/.test(match[1]) || isProse(match[1])) return undefined
  return formula(match, false)
}

function fencedMath(raw: string, opening: RegExpExecArray): Formula | undefined {
  if (opening[3].trim().toLowerCase() !== 'math') return undefined
  const lines = raw.replace(/\n$/, '').split('\n').slice(1, -1)
  const tex = lines.join('\n').trim()
  return tex && tex.length <= MAX_FORMULA_CHARS ? { raw, tex, display: true } : undefined
}

export function fenceAt(text: string, index: number): { raw: string; math?: Formula } | undefined {
  const opening = at(FENCE, text, index)
  if (!opening || (opening[2][0] === '`' && opening[3].includes('`'))) return undefined
  const mark = opening[2]
  const closing = new RegExp(`^ {0,3}${mark[0]}{${mark.length},}[ \\t]*(?:\\n|$)`, 'gm')
  closing.lastIndex = index + opening[0].length
  const end = closing.exec(text)
  if (!end) return { raw: text.slice(index) }
  const raw = text.slice(index, end.index + end[0].length)
  return { raw, math: fencedMath(raw, opening) }
}

const codeSpanAt = (text: string, index: number): string => {
  const ticks = /`+/y
  const run = at(ticks, text, index)?.[0] ?? '`'
  let end = text.indexOf(run, index + run.length)
  while (end !== -1 && text[end + run.length] === '`') {
    end += at(/`+/y, text, end)?.[0].length ?? 1
    end = text.indexOf(run, end)
  }
  return end === -1 ? run : text.slice(index, end + run.length)
}

function joinLines(parts: MathPart[]): MathPart[] {
  const out = [...parts]
  out.forEach((part, i) => {
    if (typeof part === 'string' || !part.display) return
    const previous = out[i - 1]
    const next = out[i + 1]
    const head = typeof previous === 'string' ? (/[ \t]*\n\s*$/.exec(previous)?.[0] ?? '') : ''
    const tail = typeof next === 'string' ? (/^\s*\n/.exec(next)?.[0] ?? '') : ''
    if (head) out[i - 1] = (previous as string).slice(0, -head.length)
    if (tail) out[i + 1] = (next as string).slice(tail.length)
    out[i] = { ...part, raw: `${head}${part.raw}${tail}` }
  })
  return out.filter((part) => part !== '')
}

export function splitMath(text: string): MathPart[] {
  if (!/\$|\\[([]|(?:`{3}|~{3})\s*math/i.test(text)) return [text]
  const parts: MathPart[] = []
  let from = 0
  let i = 0
  const take = (found: Formula): void => {
    parts.push(text.slice(from, i), found)
    i += found.raw.length
    from = i
  }
  while (i < text.length) {
    const fence = i === 0 || text[i - 1] === '\n' ? fenceAt(text, i) : undefined
    if (fence?.math) take(fence.math)
    else if (fence) i += fence.raw.length
    else if (text[i] === '`') i += codeSpanAt(text, i).length
    else if (text[i] === '$' || text[i] === '\\') {
      const found = mathAt(text, i, text[i - 1] ?? '', false)
      if (found) take(found)
      else i += text[i] === '\\' ? 2 : (/^\$+/.exec(text.slice(i, i + 8))?.[0].length ?? 1)
    } else i++
  }
  parts.push(text.slice(from))
  return joinLines(parts)
}
