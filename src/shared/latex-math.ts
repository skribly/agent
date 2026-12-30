/*
 * Splits Markdown or chat text into plain text and inline/display LaTeX math
 * segments while leaving fenced code blocks, inline code, and escaped dollars intact.
 */

export type MathSegment = { kind: 'text'; value: string } | { kind: 'math'; formula: string; display: boolean }

const TOKEN_RE =
  /(```[\s\S]*?```|`[^`\n]+`|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(?<!\\)\$([^$\n]+?)(?<!\\)\$|\\\(([^)\n]+?)\\\))/g

export function parseLatexMathSegments(input: string): MathSegment[] {
  const segments: MathSegment[] = []
  let cursor = 0

  const pushText = (value: string) => {
    if (!value) return
    const last = segments[segments.length - 1]
    if (last && last.kind === 'text') last.value += value
    else segments.push({ kind: 'text', value })
  }

  for (const match of input.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0
    if (start > cursor) {
      pushText(input.slice(cursor, start))
    }

    const full = match[0]
    const displayDollar = match[2]
    const displayBracket = match[3]
    const inlineDollar = match[4]
    const inlineParen = match[5]

    if (displayDollar !== undefined || displayBracket !== undefined) {
      const formula = (displayDollar ?? displayBracket ?? '').trim()
      if (formula) segments.push({ kind: 'math', formula, display: true })
      else pushText(full)
    } else if (inlineDollar !== undefined || inlineParen !== undefined) {
      const formula = (inlineDollar ?? inlineParen ?? '').trim()
      if (formula) segments.push({ kind: 'math', formula, display: false })
      else pushText(full)
    } else {
      pushText(full)
    }
    cursor = start + full.length
  }

  if (cursor < input.length) {
    pushText(input.slice(cursor))
  }
  return segments
}

export function hasLatexMath(input: string): boolean {
  return parseLatexMathSegments(input).some((seg) => seg.kind === 'math')
}
