/*
 * Pure comparison of a tracker ticket with what was seen before, shared by the main process, the renderer and the tests.
 *
 * A snapshot is what is kept of a ticket between two checks: the hash of the description, the status, the time of the
 * last update and an id plus hash for every comment. diffTicket() says what changed between a snapshot and the ticket
 * as it is now (new comments, edited comments, a changed description or status), and leaves out comments written by the
 * person themself (their names come from the account, compared without case and accents). A marker is the small "seen
 * up to" value of one reader, the app or the agent: the date of the last comment, the description hash and the status.
 * newSince() returns only what is after a marker, so an agent that resumes a task gets the new comments and a flag that
 * the description changed, and not the whole ticket again. The two readers keep separate markers; reading in one never
 * moves the other. No Node or Electron here: the hash is a small FNV-1a.
 */
import type { Task, TaskComment } from './types'

export type Reader = 'app' | 'agent'

export interface Marker {
  at: string
  descHash: string
  status: string
}

export interface CommentPrint {
  id: string
  hash: string
}

export interface TicketSnapshot extends Marker {
  updated: string
  comments: CommentPrint[]
  detailed: boolean
}

export interface TicketChange {
  newComments: TaskComment[]
  editedComments: TaskComment[]
  descriptionChanged: boolean
  statusChanged?: { from: string; to: string }
  changed: boolean
}

export interface NewSince {
  comments: TaskComment[]
  descriptionChanged: boolean
  statusChanged?: { from: string; to: string }
  any: boolean
}

export function hashText(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${(h >>> 0).toString(16)}-${text.length}`
}

const plain = (text: string): string =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/\s+/g, ' ').trim()

export const isMe = (author: string, me: string[]): boolean => {
  const a = plain(author)
  return Boolean(a) && me.some((m) => plain(m) === a)
}

const time = (iso: string): number => Date.parse(iso)

const commentId = (c: TaskComment): string => `${c.author}|${c.date}`

const hasDetail = (task: Task): boolean => task.description !== undefined || task.comments !== undefined

export function latestComment(comments: TaskComment[] = []): string {
  let best = ''
  let bestTime = Number.NEGATIVE_INFINITY
  for (const c of comments) {
    const t = time(c.date)
    if (t > bestTime) {
      bestTime = t
      best = c.date
    }
  }
  return best
}

export function snapshotOf(task: Task): TicketSnapshot {
  return {
    updated: task.updated,
    at: latestComment(task.comments),
    descHash: task.description === undefined ? '' : hashText(task.description.trim()),
    status: task.status,
    comments: (task.comments ?? []).map((c) => ({ id: commentId(c), hash: hashText(c.body.trim()) })),
    detailed: hasDetail(task)
  }
}

export const markerOf = (snapshot: Marker): Marker => ({
  at: snapshot.at,
  descHash: snapshot.descHash,
  status: snapshot.status
})

export function diffTicket(prev: TicketSnapshot | undefined, task: Task, me: string[] = []): TicketChange {
  const none: TicketChange = { newComments: [], editedComments: [], descriptionChanged: false, changed: false }
  if (!prev) return none
  const now = snapshotOf(task)
  const statusChanged = prev.status !== now.status ? { from: prev.status, to: now.status } : undefined
  if (!prev.detailed || !now.detailed) {
    const updated = Boolean(statusChanged) || (prev.updated !== now.updated && time(now.updated) > time(prev.updated))
    return { ...none, statusChanged, changed: updated }
  }
  const known = new Map(prev.comments.map((c) => [c.id, c.hash]))
  const newComments: TaskComment[] = []
  const editedComments: TaskComment[] = []
  for (const c of task.comments ?? []) {
    if (isMe(c.author, me)) continue
    const before = known.get(commentId(c))
    if (before === undefined) newComments.push(c)
    else if (before !== hashText(c.body.trim())) editedComments.push(c)
  }
  const descriptionChanged = prev.descHash !== now.descHash
  return {
    newComments,
    editedComments,
    descriptionChanged,
    statusChanged,
    changed: Boolean(newComments.length || editedComments.length || descriptionChanged || statusChanged)
  }
}

export function newSince(marker: Marker | undefined, task: Task, me: string[] = []): NewSince {
  const comments = task.comments ?? []
  if (!marker) return { comments: [], descriptionChanged: false, any: false }
  const after = time(marker.at)
  const fresh = comments.filter((c) => {
    if (isMe(c.author, me)) return false
    if (!marker.at) return true
    const t = time(c.date)
    return Number.isNaN(t) || Number.isNaN(after) || t > after
  })
  const descriptionChanged =
    task.description !== undefined && marker.descHash !== '' && marker.descHash !== hashText(task.description.trim())
  const statusChanged =
    marker.status && marker.status !== task.status ? { from: marker.status, to: task.status } : undefined
  return {
    comments: fresh,
    descriptionChanged,
    statusChanged,
    any: Boolean(fresh.length || descriptionChanged || statusChanged)
  }
}
