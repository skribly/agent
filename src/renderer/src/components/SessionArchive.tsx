/*
 * The archive of agent sessions, shown in the Agents view in place of the panes, and the button that opens it.
 *
 * It lists the archived chats and terminal sessions, newest first, with a search by title, agent, folder, project and note.
 * Restoring a session opens it where it belongs. An archived chat can be read here; it has no message field, because an
 * archived session takes no messages. A terminal session has no text of its own to show: its conversation is in the
 * history of its agent. Escape goes from a chat back to the list and from the list back to the panes.
 */
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { archiveRows, type ArchiveRow } from '@shared/session-archive'
import { Button, IconButton } from '@skribly/ui/actions'
import { ago, dateTime as fullStamp } from '../lib/format'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { openSession, removeArchived, useArchive } from '../store/archive'
import { useChats, type Chat } from '../store/chats'
import { ChatThread } from './AgentChat'
import { ChatBookmarks } from './ChatBookmarks'
import { ChatExport } from './ChatExport'
import { Confirm } from './code/Confirm'
import { AgentAvatar, Empty, RefInput } from './ui'

const restore = (id: string): void => void attempt(() => openSession(id))

const folderOf = (cwd: string): string => cwd.split(/[\\/]/).findLast(Boolean) || cwd

export function ArchiveButton() {
  const { open, terminals, load, show, hide } = useArchive()
  const chats = useChats((s) => s.chats)
  const button = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  useEffect(() => void load().catch(() => undefined), [load])
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) button.current?.focus()
    wasOpen.current = open
  }, [open])
  const count = terminals.length + chats.filter((c) => c.archived).length
  return (
    <Button ref={button} variant="ghost" size="sm" aria-pressed={open} onPress={open ? hide : show}>
      <Archive /> Archiwum sesji
      {count > 0 && <span className="tiny muted">{count}</span>}
    </Button>
  )
}

function Reader({ chat, onBack, onRestore }: { chat: Chat; onBack: () => void; onRestore: () => void }) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <>
      <div className="row inbox-head">
        <h2 className="grow ellipsis" translate="no">
          {chat.title}
        </h2>
        <span className="muted small inbox-hint">
          Ta rozmowa jest w archiwum i nie przyjmuje wiadomości. Przywróć ją, żeby pisać dalej.
        </span>
        <ChatBookmarks chat={chat} />
        <ChatExport chat={chat} />
        <Button size="sm" onPress={onRestore}>
          <ArchiveRestore /> Przywróć
        </Button>
        <Button ref={back} variant="outline" size="sm" onPress={onBack}>
          Wróć do archiwum
        </Button>
      </div>
      <ChatThread chat={chat} />
    </>
  )
}

export function SessionArchive() {
  const { terminals, hide } = useArchive()
  const chats = useChats((s) => s.chats)
  const projects = useApp((s) => s.projects)
  const [query, setQuery] = useState('')
  const [reading, setReading] = useState<string>()
  const [removing, setRemoving] = useState<ArchiveRow>()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const lastRead = useRef<string>(undefined)
  const rows = useMemo(
    () => archiveRows(chats, terminals, query, (id) => projects.find((p) => p.id === id)?.name),
    [chats, terminals, query, projects]
  )
  const chat = chats.find((c) => c.id === reading && c.archived)
  const total = terminals.length + chats.filter((c) => c.archived).length

  useEffect(() => {
    if (chat) return
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[data-session]') ?? [])].find(
      (el) => el.dataset.session === lastRead.current
    )
    ;(row ?? field.current)?.focus()
  }, [chat])

  const back = () => ((lastRead.current = reading), setReading(undefined))

  const box = useRef<HTMLElement>(null)
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || removing || !box.current?.contains(e.target as Node)) return
    e.preventDefault()
    if (chat) back()
    else hide()
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => onEscape(e)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  return (
    <section ref={box} className="inbox" aria-label="Archiwum sesji">
      {chat ? (
        <Reader key={chat.id} chat={chat} onBack={back} onRestore={() => restore(chat.id)} />
      ) : (
        <>
          <div className="row inbox-head">
            <h2 className="grow">Archiwum sesji</h2>
            <span className="muted small inbox-hint">
              Zarchiwizowana sesja znika z listy i z wyszukiwania i nie przyjmuje wiadomości, dopóki jej nie
              przywrócisz.
            </span>
            <RefInput
              ref={field}
              value={query}
              aria-label="Szukaj w archiwum"
              placeholder="Szukaj w archiwum"
              className="archive-search"
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button variant="outline" size="sm" onPress={hide}>
              Wróć do paneli
            </Button>
          </div>
          {rows.length ? (
            <ul ref={list} className="inbox-list" aria-label="Zarchiwizowane sesje">
              {rows.map((row) => {
                const iso = new Date(row.at).toISOString()
                const about = (
                  <>
                    <AgentAvatar id={row.agent} size={20} />
                    <span className="inbox-main">
                      <span className="inbox-top">
                        <strong className="ellipsis" translate="no">
                          {row.title}
                        </strong>
                        <span className="badge">{row.type === 'chat' ? 'Czat' : 'Terminal'}</span>
                        <span className="tiny muted ellipsis" translate="no" title={row.cwd}>
                          {projects.find((p) => p.id === row.projectId)?.name || folderOf(row.cwd)}
                        </span>
                      </span>
                      {row.note && (
                        <span className="inbox-line ellipsis" translate="no" title={row.note}>
                          {row.note}
                        </span>
                      )}
                    </span>
                    <time className="tiny muted" dateTime={iso} title={fullStamp(new Date(row.at))}>
                      {ago(iso)}
                    </time>
                  </>
                )
                return (
                  <li key={row.id} className="inbox-item">
                    {row.type === 'chat' ? (
                      <button
                        type="button"
                        className="inbox-open"
                        data-session={row.id}
                        onClick={() => setReading(row.id)}
                        title="Pokaż rozmowę"
                      >
                        {about}
                      </button>
                    ) : (
                      <div className="inbox-open static">{about}</div>
                    )}
                    <span className="archive-actions">
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => restore(row.id)}
                        aria-label={`${tr('Przywróć')}: ${row.title}`}
                      >
                        <ArchiveRestore /> Przywróć
                      </Button>
                      <IconButton
                        size="sm"
                        label={`${tr('Usuń z archiwum')}: ${row.title}`}
                        onPress={() => setRemoving(row)}
                      >
                        <Trash2 />
                      </IconButton>
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Empty
              icon={<Archive />}
              title={total ? 'Żadna sesja w archiwum nie pasuje' : 'Archiwum jest puste'}
              text={
                total
                  ? 'Zmień szukany tekst.'
                  : 'Przenieś tu skończoną rozmowę z menu zegara obok sesji albo z listy rozmów w panelu agenta.'
              }
            />
          )}
        </>
      )}
      {removing && (
        <Confirm
          spec={{
            title: 'Usuń z archiwum',
            text:
              removing.type === 'chat'
                ? 'Rozmowa zniknie razem z zapisanymi wiadomościami. Tego nie można cofnąć.'
                : 'Sesja zniknie z archiwum, a jej rozmowa zostanie w historii agenta, więc wróci do historii sesji.',
            action: 'Usuń',
            danger: true,
            run: () => void attempt(() => removeArchived(removing.id)).then(() => field.current?.focus())
          }}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </section>
  )
}
