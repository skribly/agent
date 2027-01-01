/*
 * This module defines the tracker client interface and account management functions.
 * It selects tracker implementations and stores account metadata and credentials.
 * Accounts saved before the rename keep the former kind in trackers.json; the API key (tracker:<id>) does not change. Only
 * trackers with time tracking (Redmine, Jira, GitLab) log work. The repository from the project remote is used when it
 * points at the same server as the account (github.com and api.github.com); places for new tasks put the project assigned
 * in the project settings and the remote repository first. A search runs in one or all accounts, and an error of one
 * account does not hide the results of the others. An attachment is fetched only over http or https, and the account's
 * credentials go with it only when it lives on the account's own origin (same scheme, host and port). An upload (a file
 * for a comment, e.g. an end-to-end screenshot) exists only where the tracker's API takes one on its own address: GitLab
 * project uploads, Jira and Redmine issue attachments; it returns the Markdown that shows the file in a comment.
 */
import { randomUUID } from 'node:crypto'
import type {
  Task,
  TaskAttachment,
  TaskCreateInput,
  TimeEntryInput,
  TrackerAccount,
  TrackerAccountInput,
  TrackerCapabilities,
  TrackerCreateMeta,
  TrackerKind,
  TrackerOption,
  TrackerProject
} from '@shared/types'
import { withoutFinalSlashes, withoutOuterSlashes } from '../../../shared/slash-edges'
import { LEGACY_TRACKER_KIND } from '../../legacy'
import { getSecret, hasSecret, readJson, setSecret, writeJson } from '../../store'
import { git } from '../git'
import { download } from './http'
import { getProject } from '../projects'
import { parseRemote } from './format'
import { github } from './github'
import { gitlab } from './gitlab'
import { jira } from './jira'
import { linear } from './linear'
import { redmine } from './redmine'
import { skribly } from './skribly'

export interface TrackerUpload {
  name: string
  type: string
  data: Uint8Array
}

export interface TrackerClient {
  whoami(): Promise<string>
  mine(since?: string): Promise<Task[]>
  get(key: string): Promise<Task>
  comment(key: string, markdown: string): Promise<void>
  statuses(key: string): Promise<TrackerOption[]>
  setStatus(key: string, statusId: string): Promise<void>
  assign(key: string, to: 'me' | null | string): Promise<void>
  projects(): Promise<TrackerProject[]>
  createMeta(project: string): Promise<TrackerCreateMeta>
  create(input: Omit<TaskCreateInput, 'trackerId'>): Promise<Task>
  logTime?(key: string, entry: TimeEntryInput): Promise<void>
  activities?(): Promise<TrackerOption[]>
  search(query: string, project?: string): Promise<Task[]>
  upload?(key: string, file: TrackerUpload): Promise<string>
  downloadHeaders?: Record<string, string>
}

const ALL = { comment: true, statuses: true, assign: true, create: true, search: true }
export const CAPABILITIES: Record<TrackerKind, TrackerCapabilities> = {
  skribly: { ...ALL, logTime: true, activities: true, types: true, priority: true, labels: true, attach: false },
  redmine: { ...ALL, logTime: true, activities: true, types: true, priority: true, labels: false, attach: true },
  jira: { ...ALL, logTime: true, activities: false, types: true, priority: true, labels: true, attach: true },
  github: { ...ALL, logTime: false, activities: false, types: false, priority: false, labels: true, attach: false },
  gitlab: { ...ALL, logTime: true, activities: false, types: true, priority: false, labels: true, attach: true },
  linear: { ...ALL, logTime: false, activities: false, types: false, priority: true, labels: true, attach: true }
}

export interface Credentials {
  account: TrackerAccount
  secret: string
}

const factories = { skribly, redmine, jira, github, gitlab, linear }

const currentKind = (kind: string): TrackerKind => (kind === LEGACY_TRACKER_KIND ? 'skribly' : (kind as TrackerKind))

export const listAccounts = (): TrackerAccount[] =>
  readJson<TrackerAccount[]>('trackers', []).map((a) =>
    Object.assign({}, a, { kind: currentKind(a.kind), hasSecret: hasSecret(`tracker:${a.id}`) })
  )

const optionalText = (value: unknown): boolean => value === undefined || value === null || typeof value === 'string'

function validAccountInput(input: TrackerAccountInput): boolean {
  if (!input || typeof input !== 'object' || typeof input.kind !== 'string') return false
  if (!Object.hasOwn(CAPABILITIES, currentKind(input.kind))) return false
  if (![input.id, input.name, input.url, input.user, input.secret].every(optionalText)) return false
  const scope: unknown = input.scope
  return scope === undefined || scope === null || (Array.isArray(scope) && scope.every((x) => typeof x === 'string'))
}

export async function saveAccount(input: TrackerAccountInput): Promise<TrackerAccount> {
  if (!validAccountInput(input)) throw new Error('Niepoprawne konto trackera.')
  const all = readJson<TrackerAccount[]>('trackers', [])
  const id = input.id || randomUUID()
  const defaults: Record<string, string> = {
    skribly: 'https://tracker.skribly.pl',
    github: 'https://api.github.com',
    linear: 'https://api.linear.app',
    gitlab: 'https://gitlab.com'
  }
  const kind = currentKind(input.kind)
  const account: TrackerAccount = {
    id,
    kind,
    name: input.name || input.kind,
    url: withoutFinalSlashes(input.url || (Object.hasOwn(defaults, kind) ? defaults[kind] : '')),
    user: input.user,
    hasSecret: false,
    ...(input.scope?.length ? { scope: input.scope.map((x) => withoutOuterSlashes(x.trim())).filter(Boolean) } : {})
  }
  if (input.secret) await setSecret(`tracker:${id}`, input.secret)
  const current = input.secret ? readJson<TrackerAccount[]>('trackers', []) : all
  writeJson('trackers', [...current.filter((a) => a.id !== id), account])
  return { ...account, hasSecret: hasSecret(`tracker:${id}`) }
}

export async function removeAccount(id: string): Promise<void> {
  await setSecret(`tracker:${id}`, undefined)
  writeJson(
    'trackers',
    readJson<TrackerAccount[]>('trackers', []).filter((a) => a.id !== id)
  )
}

export async function client(id: string): Promise<TrackerClient> {
  const account = listAccounts().find((a) => a.id === id)
  if (!account) throw new Error('Nie ma takiego konta trackera.')
  const secret = await getSecret(`tracker:${id}`)
  if (!secret) throw new Error(`Brak klucza API dla „${account.name}”. Uzupełnij go w Ustawieniach → Trackery.`)
  return factories[account.kind]({ account, secret })
}

export async function tasksMine(trackerId?: string): Promise<Task[]> {
  const accounts = listAccounts().filter((a) => a.hasSecret && (!trackerId || a.id === trackerId))
  const results = await Promise.allSettled(accounts.map(async (a) => (await client(a.id)).mine()))
  const tasks: Task[] = []
  const errors: string[] = []
  results.forEach((r, i) =>
    r.status === 'fulfilled'
      ? tasks.push(...r.value)
      : errors.push(`${accounts[i].name}: ${(r.reason as Error).message}`)
  )
  if (!tasks.length && errors.length) throw new Error(errors.join('\n'))
  return tasks.toSorted((a, b) => b.updated.localeCompare(a.updated))
}

const accountOf = (id: string): TrackerAccount => {
  const account = listAccounts().find((a) => a.id === id)
  if (!account) throw new Error('Nie ma takiego konta trackera.')
  return account
}

export const capabilities = (trackerId: string): TrackerCapabilities => CAPABILITIES[accountOf(trackerId).kind]

export async function remoteRepo(account: TrackerAccount, projectPath: string): Promise<string | undefined> {
  if (account.kind !== 'github' && account.kind !== 'gitlab') return undefined
  const remote = parseRemote(await git(projectPath, ['remote', 'get-url', 'origin']).catch(() => ''))
  if (!remote) return undefined
  const host = new URL(
    account.url || (account.kind === 'github' ? 'https://api.github.com' : 'https://gitlab.com')
  ).host.toLowerCase()
  const same = remote.host === host || `api.${remote.host}` === host
  return same ? remote.path : undefined
}

export async function trackerProjects(trackerId: string, projectId?: string): Promise<TrackerProject[]> {
  const account = accountOf(trackerId)
  const list = await (await client(trackerId)).projects()
  if (!projectId) return list
  const project = getProject(projectId)
  const hints = [
    project.config.trackerId === trackerId ? project.config.trackerProject : undefined,
    await remoteRepo(account, project.path)
  ].filter(Boolean) as string[]
  const out = [...list]
  for (const hint of hints.toReversed()) {
    const i = out.findIndex((p) => [p.id, p.key].some((v) => v?.toLowerCase() === hint.toLowerCase()))
    const found =
      i >= 0
        ? out.splice(i, 1)[0]
        : account.kind === 'github' || account.kind === 'gitlab'
          ? { id: hint, key: hint, name: hint }
          : undefined
    if (found) out.unshift({ ...found, suggested: true })
  }
  return out
}

export async function logTime(trackerId: string, key: string, entry: TimeEntryInput): Promise<void> {
  const c = await client(trackerId)
  if (!c.logTime) throw new Error('Ten tracker nie obsługuje rejestrowania czasu z poziomu Skribly.')
  if (!(entry.hours > 0) || entry.hours > 24) throw new Error('Podaj liczbę godzin większą od zera (najwyżej 24).')
  await c.logTime(key, entry)
}

export async function searchTasks(query: string, opts: { trackerId?: string; project?: string } = {}): Promise<Task[]> {
  if (typeof query !== 'string' || !query.trim()) return []
  const accounts = listAccounts().filter((a) => a.hasSecret && (!opts.trackerId || a.id === opts.trackerId))
  const results = await Promise.allSettled(
    accounts.map(async (a) => (await client(a.id)).search(query, opts.trackerId ? opts.project : undefined))
  )
  const tasks: Task[] = []
  const errors: string[] = []
  results.forEach((r, i) =>
    r.status === 'fulfilled'
      ? tasks.push(...r.value)
      : errors.push(`${accounts[i].name}: ${(r.reason as Error).message}`)
  )
  if (!tasks.length && errors.length) throw new Error(errors.join('\n'))
  return tasks
}

export async function attachmentSource(task: Task): Promise<{
  list: TaskAttachment[] | undefined
  load: (attachment: TaskAttachment, maxBytes: number) => Promise<Buffer>
}> {
  const account = accountOf(task.trackerId)
  const c = await client(task.trackerId)
  const list =
    task.attachments ??
    (account.kind === 'jira' || account.kind === 'redmine' ? (await c.get(task.key)).attachments : undefined)
  const origin = new URL(account.url).origin
  return {
    list,
    load: (attachment, maxBytes) => {
      const url = new URL(attachment.url)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Nieobsługiwany adres załącznika.')
      return download(url.href, { headers: url.origin === origin ? c.downloadHeaders : undefined, maxBytes })
    }
  }
}
