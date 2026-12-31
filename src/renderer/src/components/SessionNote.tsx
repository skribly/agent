/*
 * The note on an agent session in the sidebar of the Agents view: why something was done or what the session waits for.
 * It is kept in the session's park record beside the label (src/shared/session-park.ts), so it goes with the session to
 * the archive, where it is shown and searched. SessionNoteForm sits in the menu of the session (SessionLabels.tsx);
 * SessionNoteMark is the sign on the row of a session with a note and shows the note on hover.
 */
import { StickyNote } from 'lucide-react'
import { useState } from 'react'
import { replyLabel } from '@shared/chat-reply'
import { SESSION_NOTE_MAX, sessionNote } from '@shared/session-park'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { useApp } from '../store/app'

export function SessionNoteForm({ note, onSave }: { note: string; onSave: (note: string | null) => void }) {
  const [draft, setDraft] = useState(note)
  const next = sessionNote(draft) ?? ''
  return (
    <div className="col" style={{ gap: 6, marginTop: 8 }}>
      <textarea
        className="sk-textarea"
        rows={3}
        value={draft}
        maxLength={SESSION_NOTE_MAX}
        aria-label="Notatka sesji"
        placeholder="Dlaczego coś zostało zrobione, na co sesja czeka…"
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="row" style={{ gap: 6 }}>
        <Button size="sm" isDisabled={next === note} onPress={() => onSave(next || null)}>
          Zapisz notatkę
        </Button>
        {note && (
          <Button size="sm" variant="outline" onPress={() => onSave(null)}>
            Usuń notatkę
          </Button>
        )}
      </div>
    </div>
  )
}

export function SessionNoteMark({ id }: { id: string }) {
  const note = useApp((s) => s.parks[id]?.note)
  if (!note) return null
  return (
    <span className="session-note" translate="no" title={note}>
      <StickyNote size={12} aria-hidden />
      <span className="sr-only">{`${tr('Notatka sesji')}: ${replyLabel(note)}`}</span>
    </span>
  )
}
