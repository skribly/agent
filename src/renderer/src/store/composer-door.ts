/*
 * The one door for text that enters a chat composer without being typed: a paste, a quote, a prompt put back by a
 * rewind, a saved prompt, a suggestion or a restored draft. A key in such a text is taken out and leaves a reference
 * (src/shared/chat-secrets.ts); its value waits here, in memory, until the person stores it. Every composer has its own
 * door, which lives as long as its text. deliver hands over what another view left for the chat. It asks for the stored
 * names first, so a new reference never takes the name of a stored secret, and it leaves the text where it is when the
 * composer is gone by then.
 */
import { createStore } from 'zustand'
import { takeKeys, type DraftSecret } from '@shared/chat-secrets'
import { api } from '../lib/api'
import { useApp } from './app'
import { useChats, type ComposerInsert } from './chats'

export interface ComposerDoor {
  stored: string[]
  drafts: DraftSecret[]
  load: () => Promise<void>
  take: (text: string) => string
  deliver: (chatId: string, wanted: () => boolean, put: (text: string, insert: ComposerInsert) => void) => Promise<void>
}

export const createComposerDoor = () =>
  createStore<ComposerDoor>((set, get) => ({
    stored: [],
    drafts: [],
    load: async () => {
      const stored = await api.chatSecrets().catch(() => undefined)
      if (stored) set({ stored })
    },
    take: (text) => {
      const { stored, drafts } = get()
      const found = takeKeys(text, [...stored, ...drafts.map((d) => d.name)])
      if (!found.secrets.length) return text
      set({ drafts: [...drafts, ...found.secrets] })
      useApp.getState().toast('info', 'Klucz nie trafił do tekstu. Sprawdź go i zapisz pod polem wiadomości.')
      return found.text
    },
    deliver: async (chatId, wanted, put) => {
      await get().load()
      const insert = wanted() ? useChats.getState().claimInsert(chatId) : undefined
      if (insert) put(get().take(insert.chunk), insert)
    }
  }))
