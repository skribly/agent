/*
 * Reads the front matter of a Markdown file (a block of `key: value` lines between two `---` lines at the top) the way
 * skills, rules and prompts are written by hand and by other tools: with a byte order mark, with Windows or old Mac
 * line endings, with spaces after a fence, with quoted values and with folded (`>`) or literal (`|`) blocks. Returns
 * null when the text has no front matter. The values are text only; nothing here evaluates YAML.
 */

export interface FrontMatter {
  fields: Record<string, string>
  body: string
}

const FENCE = /^---[ \t]*$/
const END = /^(?:---|\.\.\.)[ \t]*$/
const KEY = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/
const BLOCK = /^[>|][+-]?\d*[ \t]*$/

const unquote = (value: string): string => {
  const v = value.trim()
  const m = /^(["'])([\s\S]*)\1$/.exec(v)
  return m ? m[2] : v
}

export function parseFrontMatter(text: string): FrontMatter | null {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const lines: Array<{ text: string; end: number }> = []
  const re = /([^\r\n]*)(\r\n|\r|\n|$)/gy
  re.lastIndex = start
  for (let m = re.exec(text); m !== null && lines.length < 2000; m = re.exec(text)) {
    lines.push({ text: m[1], end: re.lastIndex })
    if (m[2] === '' || re.lastIndex >= text.length) break
  }
  if (lines.length === 0 || !FENCE.test(lines[0].text)) return null
  const close = lines.findIndex((line, i) => i > 0 && END.test(line.text))
  if (close < 0) return null
  const fields: Record<string, string> = {}
  for (let i = 1; i < close; i++) {
    const kv = KEY.exec(lines[i].text)
    if (!kv) continue
    const value = kv[2].trim()
    if (!BLOCK.test(value)) {
      fields[kv[1]] = unquote(value)
      continue
    }
    const parts: string[] = []
    while (i + 1 < close && (lines[i + 1].text.trim() === '' || /^[ \t]/.test(lines[i + 1].text))) {
      i += 1
      parts.push(lines[i].text.trim())
    }
    fields[kv[1]] = (value.startsWith('>') ? parts.filter(Boolean).join(' ') : parts.join('\n')).trim()
  }
  return { fields, body: text.slice(lines[close].end) }
}
