/*
 * The start of an agent's last turn, per working folder, for the "last turn" scope of the review page. When an agent pane
 * starts working, a snapshot tree of its folder is written (git.ts snapshotTree); the review page diffs it with the folder
 * now. Going back to work after an answered question (blocked, then working) is the same turn. Only the latest turn of a
 * folder is kept, in memory, so after a restart nothing is shown until an agent works
 * again. A snapshot that is still being written is waited for, and a failed one leaves the previous turn in place.
 */
import path from 'node:path'
import type { TerminalInfo } from '@shared/types'
import { snapshotTree } from './git'
import { terminalEvents } from './pty'

export interface TurnStart {
  tree: string
  at: string
}

const turns = new Map<string, Promise<TurnStart | undefined>>()
const last = new Map<string, TerminalInfo['status']>()

const keyOf = (cwd: string): string => path.resolve(cwd)

export function startTurn(cwd: string, now = new Date()): Promise<TurnStart | undefined> {
  const key = keyOf(cwd)
  const previous = turns.get(key) ?? Promise.resolve(undefined)
  const next = snapshotTree(cwd)
    .then((tree) => (tree ? { tree, at: now.toISOString() } : previous))
    .catch(() => previous)
  turns.set(key, next)
  return next
}

export const lastTurn = (cwd: string): Promise<TurnStart | undefined> =>
  turns.get(keyOf(cwd)) ?? Promise.resolve(undefined)

export function onTerminalStatus(info: TerminalInfo): void {
  const previous = last.get(info.id)
  last.set(info.id, info.status)
  if (info.status === 'exited') last.delete(info.id)
  if (info.status !== 'working' || previous === 'working' || previous === 'blocked') return
  if (!info.agent || info.hidden) return
  void startTurn(info.cwd)
}

export function watchTurns(): () => void {
  terminalEvents.on('status', onTerminalStatus)
  return () => terminalEvents.off('status', onTerminalStatus)
}
