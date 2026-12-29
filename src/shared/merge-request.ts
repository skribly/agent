/*
 * The address of the "new merge request" page of a forge, for GitHub and GitLab alike. It is built from the origin
 * remote of the project, the task branch, the base branch and the merge request draft (the first line is the title,
 * the rest the description). Nothing is sent anywhere: the person opens the address, looks at the pre-filled page and
 * presses the forge's own button. Credentials in a remote address never reach the result, only the host and the path. `repositoryUrl` is the web address of any origin remote, with its port and without a login, as Skribly Tracker names a repository.
 * Helpers also recognise an existing pull request or merge request URL from gh or glab output.
 */

export type Forge = 'github' | 'gitlab'

export interface RemoteRef {
  host: string
  path: string
}

const MAX_URL = 6000

function withoutFinalSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

function withoutOuterSlashes(value: string): string {
  let start = 0
  while (start < value.length && value[start] === '/') start += 1
  return withoutFinalSlashes(value.slice(start))
}

export function parseRemote(remote: string): RemoteRef | undefined {
  const text = remote.trim()
  const scp = /^(?:[\w.-]+@)?([\w.-]+):(?!\/\/)(.+)$/.exec(text)
  const url = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(text)
  const m = url || scp
  if (!m) return undefined
  const path = withoutOuterSlashes(m[2].replace(/\.git$/, ''))
  if (!/^[\w.-]+(\/[\w.-]+)+$/.test(path)) return undefined
  return { host: m[1].toLowerCase(), path }
}

const bare = (path: string): string => withoutFinalSlashes(withoutFinalSlashes(path).replace(/\.git$/, ''))

export function repositoryUrl(remote: string): string | undefined {
  const text = remote.trim()
  const scp = /^(?:[^@\s/]+@)?([A-Za-z0-9.-]{2,}):([^/\s].*)$/.exec(text)
  if (scp && !text.includes('://')) return `https://${scp[1]}/${bare(scp[2])}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return undefined
  }
  const path = bare(url.pathname)
  if (!url.hostname || !path) return undefined
  if (url.protocol === 'ssh:' || url.protocol === 'git:') return `https://${url.hostname}${path}`
  return url.protocol === 'https:' || url.protocol === 'http:' ? `${url.protocol}//${url.host}${path}` : undefined
}

export function forgeOf(host: string): Forge | undefined {
  if (host === 'github.com' || host.startsWith('github.')) return 'github'
  if (host === 'gitlab.com' || host.startsWith('gitlab.') || host.includes('.gitlab.')) return 'gitlab'
  return undefined
}

export function splitDraft(text: string): { title: string; description: string } {
  const lines = text.replace(/\r/g, '').split('\n')
  const at = lines.findIndex((l) => l.trim())
  if (at < 0) return { title: '', description: '' }
  const title = lines[at]
    .replace(/^\s*#+\s*/, '')
    .replace(/^\s*(title|tytuł)\s*:\s*/i, '')
    .trim()
  return {
    title,
    description: lines
      .slice(at + 1)
      .join('\n')
      .trim()
  }
}

export interface MergeRequestLink {
  url: string
  forge: Forge
  descriptionIncluded: boolean
}

export function mergeRequestLink(opts: {
  remote: string
  branch: string
  base?: string
  draft?: string
}): MergeRequestLink | undefined {
  const ref = parseRemote(opts.remote)
  const forge = ref ? forgeOf(ref.host) : undefined
  if (!ref || !forge || !/^[\w./-]{1,200}$/.test(opts.branch) || opts.branch.startsWith('-')) return undefined
  const base = opts.base && /^[\w./-]{1,200}$/.test(opts.base) ? opts.base : undefined
  const { title, description } = splitDraft(opts.draft || '')
  const enc = encodeURIComponent
  const build = (withDescription: boolean): string => {
    if (forge === 'github') {
      const range = base
        ? `${enc(base).replace(/%2F/g, '/')}...${enc(opts.branch).replace(/%2F/g, '/')}`
        : enc(opts.branch).replace(/%2F/g, '/')
      const query = [
        'expand=1',
        title && `title=${enc(title)}`,
        withDescription && description && `body=${enc(description)}`
      ]
      return `https://${ref.host}/${ref.path}/compare/${range}?${query.filter(Boolean).join('&')}`
    }
    const query = [
      `merge_request[source_branch]=${enc(opts.branch)}`,
      base && `merge_request[target_branch]=${enc(base)}`,
      title && `merge_request[title]=${enc(title)}`,
      withDescription && description && `merge_request[description]=${enc(description)}`
    ]
    return `https://${ref.host}/${ref.path}/-/merge_requests/new?${query.filter(Boolean).join('&')}`
  }
  const full = build(true)
  if (full.length <= MAX_URL) return { url: full, forge, descriptionIncluded: !!description }
  return { url: build(false), forge, descriptionIncluded: false }
}

const findRequestUrl = (text: string, suffix: string): string | undefined => {
  let wordStart = 0
  while (wordStart < text.length) {
    if (/\s/.test(text[wordStart] ?? '')) {
      wordStart += 1
      continue
    }
    let wordEnd = wordStart + 1
    while (wordEnd < text.length && !/\s/.test(text[wordEnd] ?? '')) wordEnd += 1
    const start = text.indexOf('https://', wordStart)
    if (start >= 0 && start < wordEnd) {
      for (let at = wordEnd - 1; at >= start + 9; at -= 1) {
        if (text[at] !== '/' || !text.startsWith(suffix, at)) continue
        const digits = at + suffix.length
        let end = digits
        while (end < wordEnd && (text[end] ?? '') >= '0' && (text[end] ?? '') <= '9') end += 1
        if (end > digits) return text.slice(start, end)
      }
    }
    wordStart = wordEnd + 1
  }
  return undefined
}

export function mrUrl(text: string, forge?: Forge): string | undefined {
  const github = findRequestUrl(text, '/pull/')
  const gitlab = findRequestUrl(text, '/-/merge_requests/')
  if (forge === 'github') return github
  if (forge === 'gitlab') return gitlab
  return gitlab || github
}

export function mrNumber(url: string): string | undefined {
  return /(?:pull|merge_requests)\/(\d+)(?:\b|$)/.exec(url)?.[1]
}
