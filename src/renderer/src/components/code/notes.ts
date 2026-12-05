/*
 * The notes of the review that is open in the code view, for the active project.
 *
 * The list is read from the main process when the project changes and every change goes through it first, so what
 * the screen shows is what is stored. A note can be saved again with its id to edit it; the notes that were sent
 * are removed by id.
 */

import { create } from 'zustand'
import { sortNotes, type DiffNote } from '@shared/diff-notes'
import { api } from '../../lib/api'

export type NoteInput = Omit<DiffNote, 'id' | 'createdAt'> & { id?: string }

interface NotesState {
  projectId?: string
  notes: DiffNote[]
  load: (projectId: string) => Promise<void>
  save: (note: NoteInput) => Promise<DiffNote | undefined>
  remove: (ids: string[]) => Promise<void>
}

export const useNotes = create<NotesState>((set, get) => ({
  notes: [],
  load: async (projectId) => {
    set({ projectId, notes: [] })
    const notes = await api.diffNotesList(projectId)
    if (get().projectId === projectId) set({ notes: sortNotes(notes) })
  },
  save: async (note) => {
    const projectId = get().projectId
    if (!projectId) return undefined
    const saved = await api.diffNoteSave(projectId, note)
    if (get().projectId !== projectId) return saved
    set({ notes: sortNotes([...get().notes.filter((n) => n.id !== saved.id), saved]) })
    return saved
  },
  remove: async (ids) => {
    const projectId = get().projectId
    if (!projectId || !ids.length) return
    await api.diffNotesRemove(projectId, ids)
    if (get().projectId === projectId) set({ notes: get().notes.filter((n) => !ids.includes(n.id)) })
  }
}))
