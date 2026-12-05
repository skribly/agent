/*
 * The store of notes on a diff, one list per project folder (a session's worktree is its own project folder).
 *
 * Notes live in diff-notes.json in the app's data folder, so they survive a restart until the person sends or
 * discards them. Every note goes through the same checks as the shared module: bounded text, whole lines, no line
 * range on a binary file. The store takes its storage as arguments, so a test can run it on memory.
 */
import { randomUUID } from 'node:crypto'
import { NOTE_LIMITS, sanitizeNote, sortNotes, type DiffNote } from '@shared/diff-notes'
import { readJson, writeJson } from '../store'

export interface NoteStorage {
  load(): Record<string, unknown>
  save(all: Record<string, DiffNote[]>): void
}

export function createDiffNoteStore(
  storage: NoteStorage,
  newId: () => string = randomUUID,
  now = () => new Date().toISOString()
) {
  const read = (): Record<string, DiffNote[]> => {
    const out: Record<string, DiffNote[]> = {}
    for (const [project, list] of Object.entries(storage.load())) {
      if (!Array.isArray(list)) continue
      const clean = list.map((n) => sanitizeNote(n, newId, now)).filter((n): n is DiffNote => !!n)
      if (clean.length) out[project] = clean.slice(0, NOTE_LIMITS.notes)
    }
    return out
  }
  return {
    list: (projectId: string): DiffNote[] => sortNotes(read()[projectId] || []),
    save(projectId: string, raw: unknown): DiffNote {
      const note = sanitizeNote(raw, newId, now)
      if (!note) throw new Error('Notatka musi mieć plik, tekst i poprawny zakres linii.')
      const all = read()
      const list = all[projectId] || []
      const at = list.findIndex((n) => n.id === note.id)
      if (at >= 0) list[at] = { ...note, createdAt: list[at].createdAt }
      else if (list.length >= NOTE_LIMITS.notes) throw new Error(`Najwyżej ${NOTE_LIMITS.notes} notatek naraz.`)
      else list.push(note)
      all[projectId] = list
      storage.save(all)
      return at >= 0 ? list[at] : note
    },
    remove(projectId: string, ids: string[]): void {
      const all = read()
      const drop = new Set(ids)
      const rest = (all[projectId] || []).filter((n) => !drop.has(n.id))
      if (rest.length) all[projectId] = rest
      else delete all[projectId]
      storage.save(all)
    }
  }
}

const FILE = 'diff-notes'
export const diffNotes = createDiffNoteStore({
  load: () => readJson<Record<string, unknown>>(FILE, {}),
  save: (all) => void writeJson(FILE, all)
})
