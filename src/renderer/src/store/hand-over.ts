/*
 * The check before a text goes to an agent without passing a chat composer: code and review notes sent from the Code
 * view, a plan item or a document, audit findings, a guest's proposal, a tracker message, the first prompt of a new
 * session, the broadcast field and the message field of an ACP pane. mayHandOver answers at once when it finds no key.
 * With a key it opens one dialog (components/HandOverNotice.tsx) that names what was found, and answers what the person
 * chose; the choice holds for that one text and is not remembered. A terminal is left alone: what a person types there
 * goes to a program of their own.
 */
import { create } from 'zustand'
import { keysIn, type FoundKey } from '@shared/secret-text'

export const useHandOver = create<{ ask?: { keys: FoundKey[]; answer: (send: boolean) => void } }>(() => ({}))

export function mayHandOver(text: string, keys: FoundKey[] = keysIn(text)): Promise<boolean> {
  if (!keys.length) return Promise.resolve(true)
  useHandOver.getState().ask?.answer(false)
  return new Promise((resolve) => {
    const answer = (send: boolean): void => {
      useHandOver.setState({ ask: undefined })
      resolve(send)
    }
    useHandOver.setState({ ask: { keys, answer } })
  })
}
