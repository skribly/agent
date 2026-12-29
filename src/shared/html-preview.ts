/*
 * Which HTML files of the Code view open as a sandboxed preview, and helpers for a preview of HTML an agent wrote in
 * a chat answer. An .html or .htm file opened from the file tree (a new tab, with no line to jump to) starts as a
 * preview that runs no script. Allowing scripts adds only allow-scripts, never allow-same-origin, so a page cannot
 * reach the app. Search, a reveal, or a tab that is already open still shows the source. A chat preview also wraps the
 * document in a Content-Security-Policy that blocks network access, and still never sets allow-same-origin.
 */

const HTML_FILE = /\.(?:html|htm)$/i

export const isHtmlFile = (path: string): boolean => HTML_FILE.test(path.replace(/\\/g, '/').split('/').pop() || '')

export const htmlPreviewOnOpen = (path: string, alreadyOpen: boolean, jump?: boolean): boolean =>
  isHtmlFile(path) && !alreadyOpen && !jump

export const htmlSandbox = (allowScripts: boolean): string => (allowScripts ? 'allow-scripts' : '')

export const HTML_FENCE = /```(?:html|xhtml)\s*\n([\s\S]*?)```/gi

export function isHtmlDocument(text: string): boolean {
  const trimmed = text.trimStart()
  return /^<!DOCTYPE\s+html\b/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)
}

export function extractHtmlBlocks(text: string): string[] {
  const out: string[] = []
  const re = new RegExp(HTML_FENCE.source, 'gi')
  for (const match of text.matchAll(re)) {
    const block = match[1].trim()
    if (block) out.push(block)
  }
  if (!out.length && isHtmlDocument(text)) out.push(text.trim())
  return out
}

const CSP_OFF =
  "default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; font-src data:; media-src data:; script-src 'none'; base-uri 'none'; form-action 'none'"
const CSP_ON =
  "default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; font-src data:; media-src data:; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'"

const cspTag = (allowScripts: boolean): string =>
  `<meta http-equiv="Content-Security-Policy" content="${allowScripts ? CSP_ON : CSP_OFF}" />`

function addAfterOpening(html: string, opening: RegExpExecArray, insertion: string): string {
  const close = html.indexOf('>', opening.index + opening[0].length)
  if (close < 0) return html
  return `${html.slice(0, close + 1)}${insertion}${html.slice(close + 1)}`
}

export function previewSrcDoc(html: string, allowScripts: boolean): string {
  const tag = cspTag(allowScripts)
  const head = /<head\b/i.exec(html)
  if (head) return addAfterOpening(html, head, `\n${tag}`)
  const root = /<html\b/i.exec(html)
  if (root) return addAfterOpening(html, root, `\n<head>${tag}</head>`)
  return `<!DOCTYPE html><html><head>${tag}</head><body>${html}</body></html>`
}
