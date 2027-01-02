/*
 * The remote part of the agent panel's chat list: chats of Claude Code on the web.
 *
 * Claude Code gives other programs no list of these chats and no way to read one, and the app does not go around that. So
 * the person adds a chat by its link, and the documented ways are offered for it: open it on claude.ai, send it a message
 * (`claude -p --cloud`, no answer comes back here), or take a copy to this computer (`claude --teleport` in a terminal of
 * the open project). Claude Code's own list of cloud chats opens in the same terminal without a link.
 * A chat under Remote Control runs on a computer; one started on this computer is in the local list.
 * The added chats stay in localStorage on this computer: the id and the name the person typed, no messages.
 */
import { ArrowUpRight, Download, Plus, Send, SquareTerminal, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '@skribly/ui/actions'
import {
  CLOUD_LIST_URL,
  CLOUD_TEXT_MAX,
  addCloudChat,
  cloudName,
  cloudUrl,
  markSent,
  parseCloudRef,
  readCloudChats,
  type CloudChat
} from '@shared/cloud-chats'
import type { AgentId } from '@shared/types'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'

const KEY = 'skribly.cloudChats'

const load = (): CloudChat[] => {
  try {
    return readCloudChats(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

export const openPicker = (agent: AgentId, projectId: string | undefined, id?: string): void =>
  void attempt(async () => {
    if (!projectId) throw new Error('Wybierz najpierw projekt.')
    const terminal = await api.chatPicker(agent, projectId, id)
    await useApp.getState().refreshTerminals()
    useApp.getState().set({ view: 'agents', focusTerminal: terminal.id })
  })

const openUrl = (url: string): void => void attempt(() => api.openExternal(url))

function CloudRow({
  chat,
  projectId,
  onSent,
  onRemove
}: {
  chat: CloudChat
  projectId?: string
  onSent: () => void
  onRemove: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const name = cloudName(chat)
  const send = () => {
    if (busy || !text.trim()) return
    setBusy(true)
    void attempt(async () => {
      try {
        const result = await api.cloudSend(chat.id, text)
        if (!result.ok) throw new Error(result.error || tr('Nie udało się wysłać wiadomości.'))
        setText('')
        onSent()
        useApp.getState().toast('ok', tr('Wysłano. Odpowiedź zobaczysz na claude.ai.'))
      } finally {
        setBusy(false)
      }
    })
  }
  return (
    <li className="cloud-chat">
      <div className="row">
        <strong className="grow ellipsis" translate="no">
          {name}
        </strong>
        {chat.sentAt && <span className="muted tiny">{ago(new Date(chat.sentAt).toISOString())}</span>}
        <IconButton
          label={tr('Otwórz na claude.ai: {0}').replace('{0}', name)}
          size="sm"
          onPress={() => openUrl(cloudUrl(chat.id))}
        >
          <ArrowUpRight size={14} />
        </IconButton>
        <IconButton
          label={tr('Pobierz kopię na komputer: {0}').replace('{0}', name)}
          size="sm"
          isDisabled={!projectId}
          onPress={() => openPicker('claude', projectId, chat.id)}
        >
          <Download size={14} />
        </IconButton>
        <IconButton label={tr('Usuń z listy: {0}').replace('{0}', name)} size="sm" onPress={onRemove}>
          <Trash2 size={14} />
        </IconButton>
      </div>
      <div className="row">
        <input
          className="sk-input grow"
          value={text}
          maxLength={CLOUD_TEXT_MAX}
          placeholder="Wiadomość do tego czatu…"
          aria-label={tr('Wiadomość do czatu {0}').replace('{0}', name)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
        />
        <IconButton
          label={tr('Wyślij do czatu {0}').replace('{0}', name)}
          size="sm"
          isDisabled={busy || !text.trim()}
          onPress={send}
        >
          <Send size={14} />
        </IconButton>
      </div>
    </li>
  )
}

export function CloudChats() {
  const projectId = useApp((s) => s.projectId)
  const [chats, setChats] = useState<CloudChat[]>(load)
  const [link, setLink] = useState('')
  const [name, setName] = useState('')
  const [wrong, setWrong] = useState(false)
  const save = (next: CloudChat[]) => {
    setChats(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {}
  }
  const add = () => {
    const id = parseCloudRef(link)
    setWrong(!id)
    if (!id) return
    save(addCloudChat(chats, id, name))
    setLink('')
    setName('')
  }
  return (
    <div className="agent-chats-list">
      <p className="muted">
        Claude Code nie udostępnia innym programom listy czatów zdalnych ani ich treści. Możesz tu dodać czat z linku,
        napisać do niego i otworzyć go na claude.ai.
      </p>
      <div className="row wrap">
        <Button size="sm" variant="outline" onPress={() => openUrl(CLOUD_LIST_URL)}>
          <ArrowUpRight /> Wszystkie czaty na claude.ai
        </Button>
        <Button
          size="sm"
          variant="outline"
          isDisabled={!projectId}
          onPress={() => openPicker('claude', projectId ?? undefined)}
        >
          <SquareTerminal /> Lista w terminalu
        </Button>
      </div>
      <p className="muted">
        Lista w terminalu pobiera kopię wybranego czatu. Projekt musi być tym samym repozytorium, a dalsza praca w kopii
        nie trafia do czatu zdalnego.
      </p>
      <form
        className="cloud-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          className="sk-input"
          value={link}
          placeholder="https://claude.ai/code/session_…"
          aria-label="Link albo identyfikator czatu"
          aria-invalid={wrong}
          aria-describedby={wrong ? 'cloud-add-error' : undefined}
          onChange={(e) => {
            setLink(e.target.value)
            setWrong(false)
          }}
        />
        <div className="row">
          <input
            className="sk-input grow"
            value={name}
            maxLength={80}
            placeholder="Nazwa (opcjonalnie)"
            aria-label="Nazwa czatu"
            onChange={(e) => setName(e.target.value)}
          />
          <Button size="sm" type="submit" isDisabled={!link.trim()}>
            <Plus /> Dodaj czat
          </Button>
        </div>
        {wrong && (
          <p id="cloud-add-error" role="alert">
            To nie jest link ani identyfikator czatu Claude Code.
          </p>
        )}
      </form>
      <ul>
        {chats.map((c) => (
          <CloudRow
            key={c.id}
            chat={c}
            projectId={projectId ?? undefined}
            onSent={() => save(markSent(load(), c.id, Date.now()))}
            onRemove={() => save(chats.filter((x) => x.id !== c.id))}
          />
        ))}
      </ul>
      <p className="muted">Czaty Remote Control uruchomione na tym komputerze są na liście „Na komputerze”.</p>
    </div>
  )
}
