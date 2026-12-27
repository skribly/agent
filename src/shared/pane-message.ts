/*
 * A message a person wrote to a running agent session on the issue page of Skribly Tracker, as a pane shows it: who
 * wrote it, when, the text, and whether the agent already got it. `author` is null when the account of that person is
 * gone. `cut` says the text was too long to show whole; the agent always gets it whole, so `keys` names the keys of the
 * whole text, masked.
 */
import type { FoundKey } from './secret-text'

export interface PaneMessage {
  id: string
  author: string | null
  text: string
  cut?: boolean
  keys?: FoundKey[]
  at: string
  state: 'waiting' | 'handed'
}

export type PaneMessageAction = 'now' | 'drop'
