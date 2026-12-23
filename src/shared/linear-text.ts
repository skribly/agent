/*
 * Cuts markup out of text that does not come from us (tracker pages, attachments, Word files) in one pass. A pattern
 * such as `<[^>]+>` or `<!--[\s\S]*?-->` rescans the rest of the text from every opener that has no closer, so 200 KB
 * of `<a ` took about 10 s; these helpers use indexOf and read each character a constant number of times. An opener
 * without a closer stays in the text, as the patterns left it.
 */

export function stripTags(text: string, replace: string | ((tag: string) => string) = '', empty = false): string {
  let out = ''
  let from = 0
  for (;;) {
    const open = text.indexOf('<', from)
    if (open < 0) return out + text.slice(from)
    const close = text.indexOf('>', open + 1)
    if (close < 0) return out + text.slice(from)
    if (close === open + 1 && !empty) {
      out += text.slice(from, open + 1)
      from = open + 1
      continue
    }
    out += text.slice(from, open) + (typeof replace === 'function' ? replace(text.slice(open, close + 1)) : replace)
    from = close + 1
  }
}

export function stripComments(text: string): string {
  let out = ''
  let from = 0
  for (;;) {
    const open = text.indexOf('<!--', from)
    if (open < 0) return out + text.slice(from)
    const close = text.indexOf('-->', open + 4)
    if (close < 0) return out + text.slice(from)
    out += text.slice(from, open)
    from = close + 3
  }
}

const asciiLower = (text: string): string => text.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32))

export function dropElements(html: string, names: readonly string[]): string {
  const lower = asciiLower(html)
  const next = names.map(() => 0)
  const dead = names.map(() => false)
  const find = (i: number, from: number): number => {
    const name = names[i] as string
    let at = lower.indexOf(`<${name}`, from)
    while (at >= 0 && /[a-z0-9]/.test(lower[at + name.length + 1] ?? '')) at = lower.indexOf(`<${name}`, at + 1)
    return at
  }
  let out = ''
  let from = 0
  for (;;) {
    let pick = -1
    for (let i = 0; i < names.length; i += 1) {
      if (dead[i]) continue
      const known = next[i] as number
      if (known === 0 || (known > 0 && known < from)) next[i] = find(i, from)
      const at = next[i] as number
      if (at >= 0 && (pick < 0 || at < (next[pick] as number))) pick = i
    }
    if (pick < 0) return out + html.slice(from)
    const name = names[pick] as string
    const open = next[pick] as number
    let close = lower.indexOf(`</${name}`, open + name.length + 1)
    while (close >= 0 && !/^\s*>/.test(lower.slice(close + name.length + 2, close + name.length + 40))) {
      close = lower.indexOf(`</${name}`, close + 1)
    }
    if (close < 0) {
      dead[pick] = true
      continue
    }
    out += html.slice(from, open)
    from = lower.indexOf('>', close) + 1
  }
}

export function trimLineEnds(text: string): string {
  const lines = text.split('\n')
  return lines
    .map((line, i) => {
      if (i === lines.length - 1) return line
      let end = line.length
      while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1
      return end === line.length ? line : line.slice(0, end)
    })
    .join('\n')
}
