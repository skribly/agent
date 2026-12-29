/*
 * Pure conversions for trackers: Markdown to ADF (Jira Cloud v3) and to wiki notation (Jira Server v2), task keys
 * and work time. No network; covered by unit tests.
 * Inline formatting (bold, italic, code, links) becomes ADF text nodes; ADF (Atlassian Document Format) is what Jira Cloud
 * requires in descriptions, comments and worklogs, and Jira Server / Data Center (API v2) takes plain text rendered as wiki.
 * Hours become a GitLab duration ("1h30m"), a day (YYYY-MM-DD) becomes the Jira worklog `started` in the local zone,
 * keys look like `owner/repo#12` (GitHub) or `group/subgroup/project#12` (GitLab), and a remote URL (ssh or https) gives
 * host and `owner/repo`.
 */

type AdfNode = {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
  content?: AdfNode[]
}

export function adfInline(text: string): AdfNode[] {
  const out: AdfNode[] = []
  const re =
    /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|~~([^~]+)~~)/g
  let last = 0
  let m: RegExpExecArray | null
  const push = (t: string, marks?: AdfNode['marks']) =>
    t && out.push(marks ? { type: 'text', text: t, marks } : { type: 'text', text: t })
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index))
    if (m[2] ?? m[3]) push(m[2] ?? m[3], [{ type: 'strong' }])
    else if (m[4]) push(m[4], [{ type: 'code' }])
    else if (m[5]) push(m[5], [{ type: 'link', attrs: { href: m[6] } }])
    else if (m[7] ?? m[8]) push(m[7] ?? m[8], [{ type: 'em' }])
    else if (m[9]) push(m[9], [{ type: 'strike' }])
    last = m.index + m[0].length
  }
  push(text.slice(last))
  return out
}

const paragraph = (lines: string[]): AdfNode => {
  const content: AdfNode[] = []
  lines.forEach((l, i) => {
    if (i) content.push({ type: 'hardBreak' })
    content.push(...adfInline(l))
  })
  return { type: 'paragraph', content }
}

export function markdownToAdf(markdown: string): AdfNode & { version: number } {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n')
  const content: AdfNode[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) content.push(paragraph(para))
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^```(\w*)\s*$/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i])
      content.push({
        type: 'codeBlock',
        ...(fence[1] ? { attrs: { language: fence[1] } } : {}),
        content: code.length ? [{ type: 'text', text: code.join('\n') }] : []
      })
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      content.push({ type: 'heading', attrs: { level: heading[1].length }, content: adfInline(heading[2].trim()) })
      continue
    }
    const list = /^\s*([-*+]|\d+[.)])\s+/.exec(line)
    if (list) {
      flush()
      const ordered = /\d/.test(list[1])
      const items: AdfNode[] = []
      while (i < lines.length) {
        const item = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i])
        if (!item || /\d/.test(item[1]) !== ordered) break
        items.push({
          type: 'listItem',
          content: [paragraph([item[2].replace(/^\[[ xX]\]\s*/, (c) => (/x/i.test(c) ? '☑ ' : '☐ '))])]
        })
        i++
      }
      i--
      content.push({ type: ordered ? 'orderedList' : 'bulletList', content: items })
      continue
    }
    if (/^>\s?/.test(line)) {
      flush()
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''))
      i--
      content.push({ type: 'blockquote', content: [paragraph(quote)] })
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      flush()
      content.push({ type: 'rule' })
      continue
    }
    if (!line.trim()) flush()
    else para.push(line)
  }
  flush()
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] }
}

const NUL = String.fromCharCode(0)
const NUL_PATTERN = new RegExp(NUL, 'g')

const isWikiLinkSpace = (char: string): boolean => /\s/.test(char)

function wikiLinks(text: string): string {
  const parts: string[] = []
  let copied = 0
  let at = text.indexOf('[')
  let runStart = -1
  let runEnd = -1
  while (at >= 0) {
    const close = text.indexOf(']', at + 1)
    if (close < 0) break
    let next = close + 1
    if (close > at + 1 && text[close + 1] === '(') {
      const start = close + 2
      let prefix = 0
      if (text.startsWith('https://', start)) prefix = 'https://'.length
      else if (text.startsWith('http://', start)) prefix = 'http://'.length
      if (prefix > 0) {
        if (!(runStart >= 0 && start >= runStart && start <= runEnd)) {
          runStart = start
          runEnd = start
          while (runEnd < text.length && text[runEnd] !== ')' && !isWikiLinkSpace(text[runEnd])) runEnd += 1
        }
        if (runEnd > start + prefix && text[runEnd] === ')') {
          parts.push(text.slice(copied, at), `[${text.slice(at + 1, close)}|${text.slice(start, runEnd)}]`)
          copied = runEnd + 1
          next = copied
          runStart = -1
        }
      }
    }
    at = text.indexOf('[', next)
  }
  if (copied === 0) return text
  parts.push(text.slice(copied))
  return parts.join('')
}

const inline = (t: string) =>
  wikiLinks(t.replace(/`([^`]+)`/g, '{{$1}}'))
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => `${NUL}${a ?? b}${NUL}`)
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1_$2_')
    .replace(/~~([^~]+)~~/g, '-$1-')
    .replace(NUL_PATTERN, '*')

export function markdownToJiraWiki(markdown: string): string {
  const out: string[] = []
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^```(\w*)\s*$/.exec(line)
    if (fence) {
      const code: string[] = []
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i])
      out.push(fence[1] ? `{code:${fence[1]}}` : '{code}', ...code, '{code}')
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      out.push(`h${heading[1].length}. ${inline(heading[2].trim())}`)
      continue
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (item) {
      const depth = Math.floor(item[1].replace(/\t/g, '  ').length / 2) + 1
      out.push(`${(/\d/.test(item[2]) ? '#' : '*').repeat(depth)} ${inline(item[3])}`)
      continue
    }
    if (/^>\s?/.test(line)) {
      out.push(`bq. ${inline(line.replace(/^>\s?/, ''))}`)
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push('----')
      continue
    }
    out.push(inline(line))
  }
  return out.join('\n')
}

export function gitlabDuration(hours: number): string {
  const minutes = Math.round(hours * 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}` || '0m'
}

export function jiraStarted(date?: string, now = new Date()): string {
  const day =
    date ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const local = new Date(`${day}T09:00:00`)
  const offset = -local.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return `${day}T09:00:00.000${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}${String(abs % 60).padStart(2, '0')}`
}

export function splitRepoKey(key: string): { repo: string; number: string } | undefined {
  const text = key.trim()
  const hash = text.indexOf('#')
  if (hash < 0) return undefined
  const repo = text.slice(0, hash)
  const number = text.slice(hash + 1)
  if (!number || /[^0-9]/.test(number) || /[\s#]/.test(repo)) return undefined
  const slash = repo.indexOf('/', 1)
  if (slash < 0 || slash === repo.length - 1) return undefined
  return { repo, number }
}

export function parseRemote(remote: string): { host: string; path: string } | undefined {
  const r = remote.trim()
  const ssh = /^(?:ssh:\/\/)?[\w.-]+@([^:/]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/.exec(r)
  const https = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(r)
  const m = https || ssh
  return m ? { host: m[1].toLowerCase(), path: m[2] } : undefined
}

export const jqlString = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
