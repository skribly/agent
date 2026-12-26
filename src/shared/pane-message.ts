/*
 * A message a person wrote to a running agent session on the issue page of Skribly Tracker, as a pane shows it: who
 * wrote it, when, the text, and whether the agent already got it. `author` is null when the account of that person is
 * gone. `cut` says the text was too long to show whole; the agent always gets it whole. `held` says why a message waits for
 * the person's button: something typed in the pane was not sent (input), or the agent may act without asking (consent).
 */
export interface PaneMessage {
  id: string
  author: string | null
  text: string
  cut?: boolean
  at: string
  state: 'waiting' | 'handed'
  held?: PaneMessageHold
}

export type PaneMessageHold = 'input' | 'consent'

export type PaneMessageAction = 'now' | 'drop'
