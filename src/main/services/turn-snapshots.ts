/*
 * The starts of the agents' turns, per working folder, for the "last turn" and "between two points" scopes of the review
 * page. When an agent pane starts working, or a chat sends a message, a snapshot tree of its folder is written (git.ts
 * snapshotTree); the review page diffs it with the folder now or with another point. Going back to work after an answered
 * question (blocked, then working) is the same turn. The newest 30 turns of a folder are kept, in memory, so after a
 * restart nothing is shown until an agent works again. A snapshot that is still being written is waited for, and a failed
 * one leaves the earlier turns in place.
 */
import path from 'node:path'
import type { AgentId, TerminalInfo } from '@shared/types'
import { snapshotTree } from './git'
import { terminalEvents } from './pty'

export interface TurnStart {
  tree: string
  at: string
  agent?: AgentId
  title?: string
}

export const KEPT_TURNS = 30

const turns = new Map<string, Promise<TurnStart[]>>()
const last = new Map<string, TerminalInfo['status']>()

const keyOf = (cwd: string): string => path.resolve(cwd)

export const turnsOf = (cwd: string): Promise<TurnStart[]> => turns.get(keyOf(cwd)) ?? Promise.resolve([])

export const lastTurn = async (cwd: string): Promise<TurnStart | undefined> => (await turnsOf(cwd)).at(-1)

export function startTurn(
  cwd: string,
  now = new Date(),
  who: Pick<TurnStart, 'agent' | 'title'> = {}
): Promise<TurnStart | undefined> {
  const earlier = turnsOf(cwd)
  const next = snapshotTree(cwd)
    .catch(() => undefined)
    .then(async (tree) => {
      const kept = await earlier
      return tree ? [...kept, { tree, at: now.toISOString(), ...who }].slice(-KEPT_TURNS) : kept
    })
  turns.set(keyOf(cwd), next)
  return next.then((list) => list.at(-1))
}

export function onTerminalStatus(info: TerminalInfo): void {
  const previous = last.get(info.id)
  last.set(info.id, info.status)
  if (info.status === 'exited') last.delete(info.id)
  if (info.status !== 'working' || previous === 'working' || previous === 'blocked') return
  if (!info.agent || info.hidden) return
  void startTurn(info.cwd, new Date(), { agent: info.agent, title: info.name || info.title })
}

export function watchTurns(): () => void {
  terminalEvents.on('status', onTerminalStatus)
  return () => terminalEvents.off('status', onTerminalStatus)
}
