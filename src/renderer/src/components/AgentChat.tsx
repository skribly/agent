/*
 * This component renders agent chat messages and the message composer. When a pane of the same agent session is waiting for a decision, the approval bar also shows here, with the subagent name when the screen names one.
 * It sends prompts, files, commands, and remote session actions through the application API.
 *
 * The composer is shared by the right-hand panel and the chat panes. A chat runs the agent once per message,
 * so /clear and /model act on the chat here, and every other command goes to the agent as typed. While the agent
 * answers, a new message is injected into the current turn when the agent accepts it, or joins the chat's queue and shows under the conversation until the turn ends, with buttons to
 * edit it in the composer (QueueEdit.tsx) and to take it back; /clear and /model are not taken during an answer and stay in the field. While prompt
 * suggestions are on (Settings → Agenci), their list (PromptSuggest.tsx) takes the place of the plain slash menu, and
 * the toolbar saves the current prompt to the library or opens it. A Compact button shows on a large idle chat,
 * and with autoCompact on the composer sends /compact once when a turn ends above the threshold or at 80% of a
 * known context window (src/shared/compact.ts). Under an answer with Markdown tables, each table can be copied as
 * text, HTML or an image (lib/table-copy.ts). The stats row also shows the agent's own task list (Claude Code's
 * TodoWrite) when the last tool payload has one. A whole folder can be attached; its files are added as
 * attachments, with dependency and build folders skipped. HTML an agent writes in an answer can be opened as a
 * sandboxed preview under the message, with scripts off until they are allowed. A half-written prompt and its
 * attachments can be stashed in the app data folder and restored later; Ctrl or Cmd+S stashes when the composer
 * has content, or restores the latest stash when it is empty. A file over the size limit is not attached; its path goes
 * into the draft, however it was added (lib/pasted-files.ts). A large paste becomes a text file unless you hold
 * Shift, so the prompt stays short. A selected span of an agent answer can be quoted into the next prompt, with the button or with Ctrl/Cmd+Shift+Q; a selection made with the keyboard (Shift and the arrow keys) also shows the button. A
 * message can rewind later turns and put that prompt back in the composer; the worktree can be restored to the
 * checkpoint from before that message when no other chat uses the same folder. A message can also open a new
 * session that keeps the turns up to that point and leaves the original chat unchanged. A linked GitHub issue is
 * shown above the composer. A session can watch a pull request and stops on merge, close, or a quiet streak, only
 * while the app is open. The quiet switch above the thread folds each run of tool lines into one counted row, so only
 * the conversation and the errors stay on screen, and the tool log lists every tool call of the chat with the prompt it
 * answered (src/shared/chat-activity.ts); the switch is remembered on this computer. **Nowy kontekst** in the composer
 * toolbar keeps the thread on screen above a divider and starts a new agent session on the next send. On request, the
 * lightbulb asks a read-only one-shot agent for the next message; the suggestion shows above the empty composer with
 * Wstaw and is never sent by itself. A side chat opens in the agent panel with the last turns as read-only context, for
 * a question that should not mix into the main history. The divider of a new context and the opening note of a side
 * chat are the app's own words, not a message, so their text sits in a span the interface translation still reaches
 * (the direct text of a tool line is left as written, i18n/dom.ts). A scratch chat (no project) shows a picker that attaches it to
 * a project; the next message then carries the earlier turns into the project folder. Typing `@` lists the other chat
 * sessions and `#` the open pull requests; a pick becomes a chip, and on send the chips add a short context block to
 * the prompt (src/shared/chat-mentions.ts). The arrow keys move through the list, Enter or Tab picks, and Escape drops
 * the trigger. An API key in a text that is not typed here (a paste, a quote, a suggestion, a restored draft) becomes a
 * chip and only its name stays in the text (ChatSecrets.tsx, store/composer-door.ts). The up arrow shows prompts already
 * sent in this chat as they were sent. The thread follows its end only while the person is there (lib/chat-scroll.ts).
 */
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookMarked,
  BookmarkPlus,
  Clock,
  Ellipsis,
  GitPullRequest,
  Lightbulb,
  MessagesSquare,
  Pencil,
  Reply,
  RotateCcw,
  Send,
  Slash,
  Square,
  SquareTerminal,
  Trash2,
  X
} from 'lucide-react'
import { withoutFileLines } from '@shared/attachment-preview'
import { replyLabel } from '@shared/chat-reply'
import { shellCommand, typedText, withoutShell } from '@shared/chat-shell'
import { modeWithinPolicy } from '@shared/agent-policy'
import { quietRows, toolLog, type ActivityRow } from '@shared/chat-activity'
import { allowsEdits, fitPermissionMode, nextPermissionMode, resolvePermissionMode } from '@shared/permission-mode'
import { latestChatStash, type ChatStash } from '@shared/chat-stash'
import { pasteFileName, shouldPasteAsFile, textToBase64 } from '@shared/chat-paste'
import { Fragment, memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { AgentCommand, AgentId, TerminalInfo } from '@shared/types'
import { autoCompactDue, offerCompact, overCompactThreshold } from '@shared/compact'
import { todosFromMessages } from '@shared/agent-todos'
import { canSuggest } from '@shared/next-prompt'
import { promptHistory, stepPromptHistory } from '@shared/prompt-history'
import { draftWithPath, splitLarge } from '@shared/large-attachment'
import { attachPatch } from '@shared/scratch-chat'
import { activeProjects } from '@shared/project-archive'
import { Select } from '@skribly/ui/forms'
import {
  addMention,
  dropTrigger,
  mentionContext,
  mentionKey,
  mentionLabel,
  mentionModel,
  mentionTrigger,
  type Mention
} from '@shared/chat-mentions'
import type { PullRequestSummary } from '@shared/pull-request'
import type { PrWatch } from '@shared/pr-watch'
import { ChatFind } from './ChatFind'
import { ChatFolderRepair } from './FolderRepair'
import { GuestProposals, GuestShareButton } from './GuestShare'
import { api, on } from '../lib/api'
import { tr } from '../i18n'
import { entry as translated } from '../i18n/current'
import { useFollowEnd } from '../lib/chat-scroll'
import { fitAbove } from '../lib/fit'
import { formatShortcut } from '../lib/shortcuts'
import { useTurnJump } from '../lib/chat-turns'
import { useWaitingFiles } from '../store/composer-files'
import { matchCommands } from '../lib/session'
import { attempt, useApp } from '../store/app'
import { otherChatUsesTree, userTurns } from '@shared/chat-rewind'
import { isSideNote } from '@shared/side-chat'
import { useLayout } from '../store/layout'
import { followPane } from '../store/session-folder'
import { useChats, type Chat, type ChatMessage } from '../store/chats'
import { plural } from '../lib/format'
import {
  AttachButton,
  CommandList,
  ContextStat,
  droppedPaths,
  expandPicked,
  FileChips,
  ModelMenu,
  PluginsMenu,
  Popover,
  RemoteButton,
  SessionClock,
  SubagentStat,
  TaskListStat,
  useToolbox
} from './AgentToolbar'
import { AGENT_NAMES, Modal, RefInput, focusOnMount } from './ui'
import { PromptLibrary, usePromptSuggest } from './PromptSuggest'
import { HtmlMessagePreview } from './HtmlPreview'
import { PermissionModePicker } from './PermissionModePicker'
import { useCost } from '../lib/cost'
import { PromptCostNotice } from './CostNotice'
import { pastedFiles } from '../lib/pasted-files'
import { copyTable, type TableFormat } from '../lib/table-copy'
import { markdownTables, type MarkdownTable } from '@shared/markdown-table'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { ApprovalBar } from './ApprovalBar'
import { SessionWarningBar } from './SessionWarnings'
import { SentFiles } from './AttachmentPreview'
import { AnswerText } from './Formula'
import { ShipSession } from './ShipSession'
import { AddToMain } from './SideResult'
import { useChatSecrets } from './ChatSecrets'
import { QueueEditBar, useQueueEdit } from './QueueEdit'

const parseSlash = (text: string): string | undefined => /^\/([^\s]*)$/.exec(text)?.[1]

function useChatAutoCompact(chat: Chat) {
  const compactAt = useApp((s) => s.settings?.compactAt ?? 0)
  const enabled = useApp((s) => s.settings?.autoCompact ?? false)
  const sent = useRef(false)
  const previous = useRef(chat.busy)
  const tokens = chat.stats?.tokens
  const window = chat.stats?.contextWindow
  useEffect(() => {
    if (!overCompactThreshold(tokens, compactAt, window)) sent.current = false
    const wasBusy = previous.current
    previous.current = chat.busy
    if (
      !autoCompactDue({
        enabled,
        threshold: compactAt,
        tokens,
        window,
        previous: wasBusy ? 'working' : 'idle',
        status: chat.busy ? 'working' : 'idle',
        agent: chat.agent,
        sent: sent.current
      })
    )
      return
    sent.current = true
    void useChats.getState().send(chat.id, '/compact')
  }, [chat.busy, chat.id, chat.agent, compactAt, enabled, tokens, window])
}

const FORMATS: Array<{ format: TableFormat; label: string; done: string }> = [
  { format: 'text', label: 'Tekst', done: 'Skopiowano tabelę jako tekst.' },
  { format: 'html', label: 'HTML', done: 'Skopiowano tabelę jako HTML.' },
  { format: 'image', label: 'Obraz', done: 'Skopiowano tabelę jako obraz.' }
]

const copy = (table: MarkdownTable, format: TableFormat, done: string) =>
  void attempt(() => copyTable(table, format), done)

function AnswerTables({ text }: { text: string }) {
  const tables = useMemo(() => markdownTables(text), [text])
  if (!tables.length) return null
  return (
    <div className="answer-tables">
      {tables.map((table, n) => (
        <div key={n} className="row" style={{ gap: 4 }}>
          <span className="tiny muted">Kopiuj tabelę</span>
          {FORMATS.map((f) => (
            <Button key={f.format} variant="ghost" size="sm" onPress={() => copy(table, f.format, f.done)}>
              {f.label}
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}

interface MessageRowProps {
  chatId: string
  dock: boolean
  message: ChatMessage
  index: number
  streaming: boolean
  turn: number | undefined
  restoreHead: string | undefined
  note: boolean
  replyable: boolean
}

const forkFrom = (chatId: string, index: number, dock: boolean): void => {
  const id = useChats.getState().fork(chatId, index)
  if (!id) return
  if (dock) return
  const tab = useLayout.getState().locate(chatId)
  if (!tab) return
  useLayout.getState().place({ type: 'chat', id }, tab.workspace, {
    tabId: tab.id,
    target: chatId,
    dir: 'row'
  })
  useLayout.getState().focus(tab.id, id)
  useChats.getState().clearFocus()
}

const MessageRow = memo(function MessageRow({
  chatId,
  dock,
  message: m,
  index: i,
  streaming,
  turn,
  restoreHead,
  note,
  replyable
}: MessageRowProps) {
  const rewind = (files?: boolean) => void useChats.getState().rewind(chatId, i, files)
  return m.fresh ? (
    <div className="tool-line chat-fresh">
      <span>{m.text}</span>
    </div>
  ) : m.role === 'tool' ? (
    <div className={`tool-line${m.shell ? ' chat-shell' : ''}`}>▸ {note ? <span>{m.text}</span> : m.text}</div>
  ) : m.role === 'error' ? (
    <div className="tool-line" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
      {translated(m.text) ?? m.text}
    </div>
  ) : (
    <div className={`bubble ${m.role}${m.bookmark ? ' marked' : ''}`} data-message={i}>
      {m.role === 'agent' && m.text ? (
        <AnswerText text={m.text} />
      ) : (
        (m.files ? withoutFileLines(m.text, m.files) : m.text) || (streaming ? '…' : '')
      )}
      {m.files && <SentFiles files={m.files} />}
      {m.role === 'agent' && !streaming && <AnswerTables text={m.text} />}
      {m.role === 'agent' && m.text ? <HtmlMessagePreview text={m.text} /> : null}
      {turn !== undefined && (m.role === 'user' || m.text.trim()) ? (
        <div className="toolbar-row" style={{ marginTop: 8 }}>
          {replyable ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() => {
                useChats.getState().replyTo(chatId, i)
                const boxes = Array.from(document.querySelectorAll<HTMLElement>('.composer-box'))
                const box = boxes.find((b) => b.dataset.chat === chatId) ?? (boxes.length === 1 ? boxes[0] : undefined)
                box?.querySelector('textarea')?.focus()
              }}
            >
              <Reply size={13} aria-hidden />
              Odpowiedz
            </Button>
          ) : null}
          {replyable ? (
            <ToggleButton
              size="sm"
              isSelected={m.bookmark === true}
              onChange={() => useChats.getState().toggleBookmark(chatId, i)}
            >
              <Bookmark size={13} aria-hidden />
              Zakładka
            </ToggleButton>
          ) : null}
          {replyable ? <AddToMain chatId={chatId} text={m.text} /> : null}
          <Popover label="Więcej działań na wiadomości" width={300} button={<Ellipsis size={14} aria-hidden />}>
            {(close) => (
              <div className="col message-actions">
                <Button variant="ghost" size="sm" onPress={() => (close(), rewind())}>
                  Cofnij do tego miejsca
                </Button>
                <p>Usuwa późniejsze wiadomości z tej rozmowy, a Twoja wraca do pola.</p>
                {restoreHead ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        close()
                        if (
                          window.confirm(
                            'Przywrócić pliki w tym folderze do stanu sprzed tej wiadomości? Niezapisane zmiany po tym punkcie zostaną utracone.'
                          )
                        )
                          rewind(true)
                      }}
                    >
                      Cofnij i przywróć pliki
                    </Button>
                    <p>Cofa też pliki w folderze do stanu sprzed tej wiadomości.</p>
                  </>
                ) : null}
                <Button variant="ghost" size="sm" onPress={() => (close(), forkFrom(chatId, i, dock))}>
                  Otwórz kopię czatu
                </Button>
                <p>Otwiera drugi czat z rozmową do tego miejsca. Ten zostaje bez zmian.</p>
              </div>
            )}
          </Popover>
        </div>
      ) : null}
    </div>
  )
})

function selectedAnswerSpan(root: HTMLElement | null | undefined): string | undefined {
  const sel = window.getSelection()
  const raw = sel?.toString() ?? ''
  if (!root || !sel || sel.isCollapsed || !raw.trim()) return undefined
  const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement
  const focus = sel.focusNode instanceof Element ? sel.focusNode : sel.focusNode?.parentElement
  const bubble = anchor?.closest('.bubble.agent')
  if (!bubble || !root.contains(bubble) || !focus || !bubble.contains(focus)) return undefined
  return raw
}

const QUIET_KEY = 'skribly.chat.quiet'
const loadQuiet = (): boolean => {
  try {
    return localStorage.getItem(QUIET_KEY) === '1'
  } catch {
    return false
  }
}

export function ChatThread({ chat }: { chat: Chat }) {
  const unqueue = useChats((s) => s.unqueue)
  const moveQueued = useChats((s) => s.moveQueued)
  const sendQueuedNow = useChats((s) => s.sendQueuedNow)
  const editQueued = useChats((s) => s.editQueued)
  const editing = useChats((s) => chat.id in s.queueEdits)
  const end = useRef<HTMLDivElement>(null)
  const quoteInto = useChats((s) => s.quoteInto)
  const chats = useChats((s) => s.chats)
  const [span, setSpan] = useState<string>()
  const [quiet, setQuiet] = useState(loadQuiet)
  const [showLog, setShowLog] = useState(false)
  const log = useMemo(() => toolLog(chat.messages), [chat.messages])
  const rows = useMemo<ActivityRow[]>(
    () => (quiet ? quietRows(chat.messages) : chat.messages.map((_, index) => ({ kind: 'message', index }))),
    [quiet, chat.messages]
  )
  const toggleQuiet = () =>
    setQuiet((was) => {
      try {
        localStorage.setItem(QUIET_KEY, was ? '0' : '1')
      } catch {
        return !was
      }
      return !was
    })
  const atLastMessage = useApp((s) => s.settings?.chatOpensAt === 'last-message')
  useFollowEnd(end, chat, atLastMessage)
  const place = useTurnJump(end)
  const archived = Boolean(chat.archived)
  useEffect(() => {
    if (archived) return undefined
    const onUp = () => {
      const root = end.current?.parentElement
      const sel = window.getSelection()
      const raw = sel?.toString() ?? ''
      if (!root || !sel || sel.isCollapsed || !raw.trim()) return setSpan(undefined)
      const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement
      const focus = sel.focusNode instanceof Element ? sel.focusNode : sel.focusNode?.parentElement
      const bubble = anchor?.closest('.bubble.agent')
      if (!bubble || !root.contains(bubble) || !focus || !bubble.contains(focus)) return setSpan(undefined)
      setSpan(raw)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) return onUp()
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'q') return
      const root = end.current?.parentElement
      const selected = selectedAnswerSpan(root)
      if (!selected) return
      e.preventDefault()
      quoteInto(chat.id, selected)
      setSpan(undefined)
      window.getSelection()?.removeAllRanges()
    }
    document.addEventListener('mouseup', onUp)
    document.addEventListener('keyup', onKey)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('keyup', onKey)
      document.removeEventListener('keydown', onKey)
    }
  }, [chat.id, quoteInto, archived])

  const turns = useMemo(() => userTurns(chat.messages), [chat.messages])
  const sharedTree = otherChatUsesTree(chats, chat.id, chat.cwd)
  const last = chat.messages.length - 1
  const renderMessage = (m: ChatMessage, i: number) => {
    const turn = archived ? undefined : turns[i]
    return (
      <MessageRow
        chatId={chat.id}
        dock={chat.dock === true}
        message={m}
        index={i}
        streaming={chat.busy && i === last}
        turn={turn}
        restoreHead={turn === undefined || sharedTree ? undefined : chat.messages[turn]?.head}
        note={i === 0 && m.role === 'tool' && !!chat.side && isSideNote(m.text, chat.side.title)}
        replyable={!archived && m.role === 'agent' && !!m.text.trim() && !(chat.busy && i === last)}
      />
    )
  }

  return (
    <section className="chat" data-chat={chat.id} aria-label="Rozmowa" tabIndex={0}>
      <ChatFind end={end} />
      {log.length ? (
        <div className="toolbar-row chat-activity">
          <Button size="sm" variant="ghost" onPress={() => toggleQuiet()}>
            {quiet ? 'Pokaż pracę agenta' : 'Ukryj pracę agenta'}
          </Button>
          <Button size="sm" variant="ghost" onPress={() => setShowLog((v) => !v)}>
            {showLog ? 'Zamknij dziennik narzędzi' : 'Dziennik narzędzi'}
          </Button>
        </div>
      ) : null}
      {showLog && log.length ? (
        <ol className="tool-log" aria-label="Dziennik narzędzi">
          {log.map((entry) => (
            <li key={entry.index} className="tool-line">
              <span className="tiny muted">#{entry.turn}</span> {entry.text}
            </li>
          ))}
        </ol>
      ) : null}
      {rows.map((row) =>
        row.kind === 'tools' ? (
          <div key={`t${row.from}`} className="tool-line muted">
            ▸ {plural(row.count, 'ukryty krok narzędzia', 'ukryte kroki narzędzi', 'ukrytych kroków narzędzi')}
          </div>
        ) : (
          <Fragment key={row.index}>{renderMessage(chat.messages[row.index], row.index)}</Fragment>
        )
      )}
      {span ? (
        <div className="toolbar-row">
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              quoteInto(chat.id, span)
              setSpan(undefined)
              window.getSelection()?.removeAllRanges()
            }}
          >
            Cytuj zaznaczenie
            <kbd className="tiny muted" aria-hidden="true">
              {formatShortcut('mod+shift+q')}
            </kbd>
          </Button>
        </div>
      ) : null}
      {chat.queue?.map((q, i) => (
        <div key={`queued-${i}`} className="bubble queued">
          <div className="row tiny muted" style={{ gap: 4 }}>
            <Clock size={12} aria-hidden /> <span className="grow">{q.hint || 'Czeka na koniec odpowiedzi'}</span>
            <IconButton
              label="Przesuń wyżej w kolejce"
              size="sm"
              isDisabled={i === 0}
              onPress={() => moveQueued(chat.id, i, -1)}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              label="Przesuń niżej w kolejce"
              size="sm"
              isDisabled={i === (chat.queue?.length ?? 0) - 1}
              onPress={() => moveQueued(chat.id, i, 1)}
            >
              <ArrowDown />
            </IconButton>
            <IconButton label="Edytuj wiadomość" size="sm" isDisabled={editing} onPress={() => editQueued(chat.id, i)}>
              <Pencil />
            </IconButton>
            <IconButton
              label="Wyślij teraz"
              size="sm"
              onPress={() =>
                void sendQueuedNow(chat.id, i).then((ok) => {
                  if (!ok)
                    useApp
                      .getState()
                      .toast(
                        'info',
                        'Ten agent nie przyjmuje wiadomości w trakcie odpowiedzi. Wiadomość zostaje w kolejce.'
                      )
                  return ok
                })
              }
            >
              <Send />
            </IconButton>
            <IconButton label="Usuń z kolejki" size="sm" onPress={() => unqueue(chat.id, i)}>
              <X />
            </IconButton>
          </div>
          {q.text}
          {q.files.length > 0 && `\n${q.files.map((f) => `📎 ${f.split(/[\\/]/).pop()}`).join('\n')}`}
        </div>
      ))}
      {!chat.messages.length && (
        <p className="muted small">
          Napisz pierwszą wiadomość. Rozmowa jest wznawiana z sesji agenta, więc pamięta poprzednie odpowiedzi. Znak /
          pokazuje polecenia.
        </p>
      )}
      <output className="sr-only" data-no-i18n>
        {place}
      </output>
      <div ref={end} />
    </section>
  )
}

export function ChatApproval({ chat }: { chat: Chat }) {
  const terminals = useApp((s) => s.terminals)
  const pane = terminals.find(
    (t: TerminalInfo) =>
      Boolean(chat.sessionId) &&
      t.status === 'blocked' &&
      Boolean(t.approval) &&
      !t.hidden &&
      t.agentSession === chat.sessionId
  )
  return (
    <>
      <SessionWarningBar id={chat.id} />
      {pane && <ApprovalBar t={pane} />}
    </>
  )
}

function ScratchAttach({ chat }: { chat: Chat }) {
  const projects = activeProjects(useApp((s) => s.projects))
  const patch = useChats((s) => s.patch)
  if (!projects.length) return null
  return (
    <div className="toolbar-row" style={{ padding: '0 2px', gap: 8 }}>
      <span className="small muted grow">Czat bez projektu.</span>
      <Select
        label="Przypnij do projektu"
        placeholder="Przypnij do projektu…"
        items={projects.map((p) => ({ id: p.id, label: p.name }))}
        selectedKey={null}
        isDisabled={chat.busy}
        onSelectionChange={(key) => {
          const project = projects.find((p) => p.id === key)
          if (!project) return
          patch(chat.id, attachPatch(project))
          if (!chat.dock) followPane(chat.id)
          useApp.getState().setProject(project.id)
          useApp.getState().toast('ok', tr('Przypięto czat do projektu {0}.').replace('{0}', project.name))
        }}
      />
    </div>
  )
}

function ChatPrWatch({ chat }: { chat: Chat }) {
  const [watches, setWatches] = useState<PrWatch[]>([])
  const appProjectId = useApp((s) => s.projectId)
  const projectId = chat.projectId || appProjectId
  useEffect(() => {
    void api
      .prWatchList(chat.id)
      .then(setWatches)
      .catch(() => undefined)
  }, [chat.id])
  useEffect(
    () =>
      on('pr-watch:update', ({ watch }) => {
        if (watch.chatId !== chat.id) return
        void api
          .prWatchList(chat.id)
          .then(setWatches)
          .catch(() => undefined)
      }),
    [chat.id]
  )
  const [ref, setRef] = useState<string>()
  const start = () =>
    attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      if (!ref?.trim()) return
      const watch = await api.prWatchStart({ projectId, ref: ref.trim(), chatId: chat.id })
      setRef(undefined)
      setWatches(await api.prWatchList(chat.id))
      useApp.getState().toast('ok', `Śledzę PR #${watch.number}.`)
    })
  return (
    <>
      <Tooltip content="Śledź pull request">
        <IconButton label="Śledź PR" tooltip={false} size="sm" onPress={() => setRef('')}>
          <GitPullRequest size={13} />
        </IconButton>
      </Tooltip>
      {ref !== undefined && (
        <Modal
          title="Śledź pull request"
          onClose={() => setRef(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setRef(undefined)}>
                Anuluj
              </Button>
              <Button isDisabled={!ref.trim()} onPress={() => void start()}>
                Śledź PR
              </Button>
            </>
          }
        >
          <label className="field">
            <span>Numer albo odnośnik pull requesta</span>
            <RefInput
              ref={focusOnMount}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void start()}
            />
          </label>
        </Modal>
      )}
      {watches.map((watch) => (
        <Button
          key={watch.id}
          size="sm"
          variant="outline"
          onPress={() =>
            void attempt(async () => {
              await api.prWatchStop(watch.id)
              setWatches(await api.prWatchList(chat.id))
            })
          }
        >
          {`Śledzenie ${watch.number} (${watch.state}) · Zatrzymaj`}
        </Button>
      ))}
    </>
  )
}

function ReplyBar({ chatId }: { chatId: string }) {
  const answer = useChats((s) => s.replies[chatId])
  const clearReply = useChats((s) => s.clearReply)
  if (answer === undefined) return null
  const label = replyLabel(answer)
  return (
    <div className="toolbar-row chat-reply" style={{ padding: '0 2px' }} role="status">
      <Reply size={13} aria-hidden />
      <span className="small muted">Odpowiadasz na:</span>
      <span className="small grow ellipsis" title={label} data-no-i18n>
        {label}
      </span>
      <IconButton label="Anuluj odpowiedź" size="sm" onPress={() => clearReply(chatId)}>
        <X size={12} />
      </IconButton>
    </div>
  )
}

export function ChatComposer({ chat }: { chat: Chat }) {
  const { send, stop, patch, composerInsert, freshContext, runShell } = useChats()
  const { toolbox, loading, refresh } = useToolbox(chat.agent, chat.cwd)
  useChatAutoCompact(chat)
  const compactAt = useApp((s) => s.settings?.compactAt ?? 0)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [historyAt, setHistoryAt] = useState<number | null>(null)
  const historyDraft = useRef('')
  const typed = useRef<string | undefined>('')
  const [active, setActive] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [remote, setRemote] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const shiftHeld = useRef(false)
  const sending = useRef(false)
  const query = parseSlash(text)
  const commands = useMemo(() => toolbox?.commands || [], [toolbox])
  const matches = useMemo(
    () => (query === undefined ? [] : matchCommands(commands, query).slice(0, 60)),
    [commands, query]
  )
  const stats = chat.stats
  const compact = offerCompact({
    tokens: stats?.tokens,
    window: stats?.contextWindow,
    status: chat.busy ? 'working' : 'idle',
    threshold: compactAt,
    agent: chat.agent,
    commands: toolbox?.commands
  })
  const cost = useCost('toolbar')
  const [library, setLibrary] = useState<'save' | 'pick'>()
  const [stashes, setStashes] = useState<ChatStash[]>([])
  const [stashOpen, setStashOpen] = useState(false)
  const [goalEdit, setGoalEdit] = useState(false)
  const [goalDraft, setGoalDraft] = useState(chat.goal?.text || '')
  const secrets = useChatSecrets(chat, setText)
  const hasDraft = Boolean(text.trim() || files.length)
  const agents = useApp((s) => s.agents)
  const defaultAgent = useApp((s) => s.settings?.defaultAgent)
  const [idea, setIdea] = useState<{ chatId: string; text: string }>()
  const [thinking, setThinking] = useState(false)
  const shownIdea = idea?.chatId === chat.id && !hasDraft && !chat.busy ? idea.text : undefined
  const suggestNext = () =>
    attempt(async () => {
      const agent = (
        agents.find((a) => a.installed && a.headless && a.id === chat.agent) ||
        agents.find((a) => a.installed && a.headless && a.id === defaultAgent) ||
        agents.find((a) => a.installed && a.headless)
      )?.id as AgentId | undefined
      if (!agent) throw new Error('Brak agenta z trybem bez interfejsu (Claude Code, Codex, Cursor, Gemini…).')
      setThinking(true)
      try {
        const next = await api.chatNextPrompt({
          cwd: chat.cwd,
          agent,
          messages: withoutShell(chat.messages).map((m) => ({ role: m.role, text: m.text })),
          ...(chat.goal?.text ? { goal: chat.goal.text } : {})
        })
        setIdea({ chatId: chat.id, text: next })
      } finally {
        setThinking(false)
      }
    })
  const allChats = useChats((s) => s.chats)
  const [mentions, setMentions] = useState<Mention[]>([])
  const [prs, setPrs] = useState<PullRequestSummary[]>()
  const trigger = mentionTrigger(text)
  useEffect(() => {
    if (trigger !== '#' || prs || !chat.projectId) return
    let alive = true
    void api
      .ghPrList(chat.projectId)
      .then((rows) => alive && setPrs(rows))
      .catch(() => alive && setPrs([]))
    return () => {
      alive = false
    }
  }, [trigger, prs, chat.projectId])
  const mentionItems: Mention[] =
    trigger === '@'
      ? [
          ...allChats
            .filter((c) => c.id !== chat.id && c.messages.length && !c.archived)
            .slice(-8)
            .map((c): Mention => ({ kind: 'session', id: c.id, title: c.title })),
          ...(toolbox?.canPickModel ? toolbox.models : [])
            .slice(0, 8)
            .map((m): Mention => ({ kind: 'model', id: m.id, title: m.label }))
        ]
      : trigger === '#'
        ? (prs || []).slice(0, 8).map((p) => ({ kind: 'pr', number: p.number, title: p.title, url: p.url }))
        : []
  const [mentionActive, setMentionActive] = useState(0)
  const [seenTrigger, setSeenTrigger] = useState(trigger)
  if (seenTrigger !== trigger) {
    setSeenTrigger(trigger)
    setMentionActive(0)
  }
  const takeMention = (m: Mention) => {
    setMentions((list) => addMention(list, m))
    setText((t) => dropTrigger(t))
    input.current?.focus()
  }
  const mentionKeyDown = (e: ReactKeyboardEvent): boolean => {
    const count = mentionItems.length
    if (!count) return false
    const at = Math.min(mentionActive, count - 1)
    if (e.key === 'ArrowDown') setMentionActive((at + 1) % count)
    else if (e.key === 'ArrowUp') setMentionActive((at - 1 + count) % count)
    else if (e.key === 'Enter' || e.key === 'Tab') takeMention(mentionItems[at])
    else if (e.key === 'Escape') setText((t) => dropTrigger(t))
    else return false
    e.preventDefault()
    return true
  }
  const suggest = usePromptSuggest({
    text,
    started: chat.messages.length > 0,
    setText: (next) => setText(secrets.take(next)),
    agent: chat.agent,
    projectId: chat.projectId,
    cwd: chat.cwd,
    commands,
    input,
    onTake: (s) => {
      if (s.kind !== 'command' || (s.insert !== '/clear ' && s.insert !== '/new ')) return false
      newConversation()
      setText('')
      return true
    }
  })
  const oldMenu = !suggest.enabled && query !== undefined

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.key.toLowerCase() !== 'm') return
      const target = e.target as Node | null
      if (input.current && target && !input.current.closest('.composer-box')?.contains(target)) return
      e.preventDefault()
      let next = fitPermissionMode(resolvePermissionMode(chat), chat.agent)
      const maxMode = useApp.getState().policy?.effective.maxPermissionMode
      for (let i = 0; i < 4; i++) {
        next = nextPermissionMode(next, chat.agent)
        if (modeWithinPolicy(next, maxMode)) break
      }
      if (!modeWithinPolicy(next, maxMode)) return
      patch(chat.id, { permissionMode: next, allowEdits: allowsEdits(next) })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chat, patch])

  const [seenQuery, setSeenQuery] = useState(query)
  if (seenQuery !== query) {
    setSeenQuery(query)
    setActive(0)
  }

  useEffect(() => {
    void api
      .chatStashList()
      .then(setStashes)
      .catch(() => setStashes([]))
  }, [])

  const [focusInsert, setFocusInsert] = useState(0)
  useQueueEdit(chat.id, { text, files, mentions }, (draft, editing) => {
    setText(editing ? secrets.take(draft.text) : draft.text)
    setFiles(draft.files)
    setMentions(draft.mentions)
    setHistoryAt(null)
    if (editing) setFocusInsert(Date.now())
  })
  const { deliver } = secrets
  useEffect(() => {
    if (composerInsert?.chatId !== chat.id) return
    let alive = true
    void deliver(
      chat.id,
      () => alive,
      (chunk, { at, replace, focus }) => {
        if (focus) setFocusInsert(at)
        setText((current) => (replace || !current.trim() ? chunk : `${current.trimEnd()}\n\n${chunk}`))
      }
    )
    return () => {
      alive = false
    }
  }, [composerInsert, chat.id, deliver])
  useEffect(() => {
    const field = input.current
    if (!focusInsert || !field) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    field.scrollTop = field.scrollHeight
  }, [focusInsert])

  const addFiles = (paths: string[]) =>
    void attempt(async () => {
      const expanded = await expandPicked(paths)
      const { attach, draft } = splitLarge(expanded.files, expanded.large)
      if (attach.length) setFiles((list) => [...new Set([...list, ...attach])])
      if (!draft.length) return
      setText((current) => draft.reduce(draftWithPath, current))
      useApp
        .getState()
        .toast(
          'info',
          draft.length > 1
            ? 'Pliki są za duże, żeby je dołączyć (limit 25 MB). Do szkicu trafiły ich ścieżki.'
            : 'Plik jest za duży, żeby go dołączyć (limit 25 MB). Do szkicu trafiła jego ścieżka.'
        )
    })
  useWaitingFiles(chat.id, addFiles)
  const refreshStashes = () =>
    void api
      .chatStashList()
      .then(setStashes)
      .catch(() => setStashes([]))
  const applyStash = (stash: ChatStash) => {
    setText(secrets.take(stash.text))
    setFiles(stash.files)
    setStashOpen(false)
    requestAnimationFrame(() => input.current?.focus())
  }
  const stashDraft = () => {
    if (!hasDraft) return
    void attempt(async () => {
      await secrets.keep()
      await api.chatStashSave({ text, files, chatId: chat.id })
      setText('')
      setFiles([])
      refreshStashes()
      input.current?.focus()
    }, 'Szkic schowany. Przywrócisz go z kompozytora albo skrótem Ctrl/⌘S.')
  }
  const restoreStash = () => {
    const latest = latestChatStash(stashes, chat.id)
    if (!latest) return setStashOpen(false)
    if (stashes.length === 1) return applyStash(latest)
    setStashOpen(true)
  }
  const newConversation = () =>
    patch(chat.id, { sessionId: undefined, messages: [], stats: undefined, startedAt: undefined, goal: undefined })

  const submit = (thenNext: unknown = false) => {
    const value = text.trim()
    if (sending.current || (!value && !files.length)) return
    if (chat.busy && (value === '/clear' || value === '/new' || /^\/model\s/.test(value))) return
    if (value === '/clear' || value === '/new') return (newConversation(), setText(''))
    const command = shellCommand(value)
    if (command) {
      if (
        typed.current !== text &&
        !window.confirm(
          `${tr('Tego tekstu nie wpisano w całości z klawiatury. Uruchomić go jako polecenie powłoki w folderze {0}?').replace('{0}', () => chat.cwd)}\n\n${command}`
        )
      )
        return
      typed.current = ''
      setText('')
      setHistoryAt(null)
      void attempt(() => runShell(chat.id, command))
      return
    }
    const model = /^\/model\s+(\S+)$/.exec(value)?.[1]
    if (model) return (useChats.getState().changeModel(chat.id, { model }), setText(''))
    if (thenNext === true) window.dispatchEvent(new CustomEvent('skribly:next-waiting', { detail: { from: chat.id } }))
    const sessions = Object.fromEntries(
      allChats
        .filter((c) => mentions.some((m) => m.kind === 'session' && m.id === c.id))
        .map((c) => [c.id, withoutShell(c.messages)])
    )
    sending.current = true
    void attempt(async () => {
      try {
        await secrets.keep()
      } finally {
        sending.current = false
      }
      setText('')
      setHistoryAt(null)
      setFiles([])
      setMentions([])
      const edit = useChats.getState().endQueueEdit(chat.id)
      await send(chat.id, value, files, {
        reply: !value.startsWith('/'),
        ...(edit ? { ahead: edit.ahead } : {}),
        ...(mentions.length
          ? {
              context: mentionContext(mentions, sessions),
              note: mentions.map(mentionLabel).join(' '),
              model: mentionModel(mentions)
            }
          : {})
      })
    })
  }

  const pick = (c: AgentCommand) => {
    if (c.name === 'clear' || c.name === 'new') return (newConversation(), setText(''))
    setText(`/${c.name} `)
    input.current?.focus()
  }

  const paste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboard = Array.from(e.clipboardData.files)
    if (clipboard.length) {
      e.preventDefault()
      void attempt(async () => {
        const { paths, refused } = await pastedFiles(
          clipboard,
          (file) => window.skribly?.pathForFile(file) || '',
          (name, base64) => api.attachmentSave(name, base64)
        )
        if (paths.length) addFiles(paths)
        if (refused) useApp.getState().toast('error', 'Plik jest za duży (limit 25 MB).')
      })
      return
    }
    const raw = e.clipboardData.getData('text/plain')
    const pasted = secrets.take(raw)
    const asFile = shouldPasteAsFile(pasted, shiftHeld.current)
    if (!asFile && pasted === raw) return
    e.preventDefault()
    if (!asFile) {
      const field = e.currentTarget
      field.setRangeText(pasted, field.selectionStart, field.selectionEnd, 'end')
      setText(field.value)
      return
    }
    void attempt(async () => {
      addFiles([await api.attachmentSave(pasteFileName(), textToBase64(pasted))])
    }, 'Duży wklejony tekst trafił do pliku. Żeby wkleić go w pole, użyj Shift+wklej.')
  }

  const openRemote = () =>
    attempt(async () => {
      setRemote(true)
      try {
        await api.termCreate({
          kind: chat.agent,
          cwd: chat.cwd,
          projectId: chat.projectId,
          resume: chat.sessionId,
          model: chat.model,
          remoteControl: true,
          title: `${chat.title} · Remote`
        })
        await useApp.getState().refreshTerminals()
        useApp.getState().setView('agents')
      } finally {
        setRemote(false)
      }
    }, 'Sesja Remote Control działa w widoku Agenci.')

  const openTerminal = () =>
    attempt(async () => {
      await api.termCreate({
        kind: chat.agent,
        cwd: chat.cwd,
        projectId: chat.projectId,
        resume: chat.sessionId,
        model: chat.model,
        title: chat.title
      })
      await useApp.getState().refreshTerminals()
      useApp.getState().setView('agents')
    })

  return (
    <div
      className={`composer-box ${dragging ? 'dragging' : ''}`}
      data-chat={chat.id}
      onDragOver={(e) => (e.preventDefault(), setDragging(true))}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => (e.preventDefault(), setDragging(false), addFiles(droppedPaths(e)))}
    >
      {suggest.list}
      {suggest.live}
      {oldMenu && (
        <div className="card slash-menu" ref={fitAbove}>
          <CommandList commands={commands} query={query} active={active} onPick={pick} onHover={setActive} />
        </div>
      )}
      <FileChips
        files={files}
        onRemove={(f) => setFiles((list) => list.filter((x) => x !== f))}
        onReplace={(from, to) => setFiles((list) => list.map((x) => (x === from ? to : x)))}
      />
      {stashOpen && stashes.length > 0 && (
        <div className="card slash-menu" ref={fitAbove} aria-label="Schowane szkice">
          {stashes.map((stash) => {
            const preview = stash.text.trim() || stash.files.map((f) => f.split(/[\\/]/).pop()).join(', ')
            return (
              <div key={stash.id} className="toolbar-row">
                <button type="button" className="grow" onClick={() => applyStash(stash)}>
                  <span className="truncate">{preview}</span>
                </button>
                <IconButton
                  label="Usuń szkic"
                  size="sm"
                  onPress={() =>
                    void api
                      .chatStashRemove(stash.id)
                      .then(setStashes)
                      .catch(() => refreshStashes())
                  }
                >
                  <Trash2 size={13} />
                </IconButton>
              </div>
            )
          })}
        </div>
      )}
      <ChatFolderRepair chat={chat} />
      {chat.scratch && <ScratchAttach chat={chat} />}
      {mentionItems.length > 0 && (
        <div className="col chat-mention-list" role="listbox" aria-label={tr('Wspomnij')}>
          {mentionItems.map((m, i) => (
            <button
              type="button"
              role="option"
              aria-selected={i === Math.min(mentionActive, mentionItems.length - 1)}
              key={mentionKey(m)}
              className={`toolbar-row ${i === Math.min(mentionActive, mentionItems.length - 1) ? 'on' : ''}`}
              onMouseEnter={() => setMentionActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => takeMention(m)}
            >
              <span className="truncate small">{mentionLabel(m)}</span>
            </button>
          ))}
        </div>
      )}
      {mentions.length > 0 && (
        <div className="row wrap" style={{ gap: 4, padding: '0 2px' }}>
          {mentions.map((m) => (
            <span key={mentionKey(m)} className="chat-mention" title={mentionLabel(m)}>
              <span className="ellipsis">{mentionLabel(m)}</span>
              <IconButton
                label="Usuń odniesienie"
                size="sm"
                onPress={() => setMentions((list) => list.filter((x) => mentionKey(x) !== mentionKey(m)))}
              >
                <X size={11} />
              </IconButton>
            </span>
          ))}
        </div>
      )}
      {(() => {
        const issue = chat.issue
        if (!issue) return null
        return (
          <div className="toolbar-row" style={{ padding: '0 2px' }}>
            <span className="small muted">
              Zgłoszenie{' '}
              <a href={issue.url} onClick={(e) => (e.preventDefault(), void api.openExternal(issue.url))}>
                #{issue.number} {issue.title}
              </a>
            </span>
          </div>
        )
      })()}
      {secrets.chips}
      <GuestProposals chatId={chat.id} />
      <ReplyBar chatId={chat.id} />
      <QueueEditBar chatId={chat.id} busy={chat.busy} onCancelled={() => input.current?.focus()} />
      <div role="status">
        {shellCommand(text) && (
          <span className="small muted" style={{ padding: '0 2px' }}>
            Polecenie powłoki: uruchomi się w folderze czatu, a agent go nie dostanie.
          </span>
        )}
      </div>
      <PromptCostNotice chat={chat} text={shellCommand(text) ? '' : text} files={files} />
      {shownIdea && (
        <div className="toolbar-row chat-idea" style={{ padding: '0 2px' }}>
          <span className="small muted">Propozycja:</span>
          <span className="small grow ellipsis" title={shownIdea}>
            {shownIdea}
          </span>
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              setText(secrets.take(shownIdea))
              setIdea(undefined)
              input.current?.focus()
            }}
          >
            Wstaw
          </Button>
          <IconButton label="Odrzuć propozycję" size="sm" onPress={() => setIdea(undefined)}>
            <X size={12} />
          </IconButton>
        </div>
      )}
      <textarea
        ref={input}
        className="sk-textarea"
        value={text}
        rows={2}
        placeholder={`Wiadomość do ${AGENT_NAMES[chat.agent]}… (/ polecenia, : treść skilla, Shift+Enter nowa linia)`}
        {...suggest.inputProps}
        onChange={(e) => {
          const { inputType } = e.nativeEvent as InputEvent
          typed.current = typedText(text ? (typed.current ?? '') : '', text, e.target.value, inputType)
          setText(e.target.value)
          suggest.track(e.target)
          setHistoryAt(null)
        }}
        onPaste={paste}
        onKeyDown={(e) => {
          shiftHeld.current = e.shiftKey
          if (historyAt === null && suggest.onKeyDown(e)) return
          if (historyAt === null && mentionKeyDown(e)) return
          if (
            (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
            !e.shiftKey &&
            !e.altKey &&
            !e.metaKey &&
            !e.ctrlKey &&
            (historyAt !== null || !text)
          ) {
            const history = promptHistory(chat.messages, chat.queue)
            if (historyAt === null) historyDraft.current = text
            const step = stepPromptHistory(
              history,
              historyAt,
              e.key === 'ArrowUp' ? 'up' : 'down',
              historyDraft.current
            )
            if (step) {
              e.preventDefault()
              setHistoryAt(step.at)
              setText(step.text)
              requestAnimationFrame(() => input.current?.setSelectionRange(step.text.length, step.text.length))
              return
            }
          }
          if (e.key === 'Escape' && historyAt !== null) {
            e.preventDefault()
            setHistoryAt(null)
            setText(historyDraft.current)
            return
          }
          if (oldMenu && matches.length) {
            if (e.key === 'ArrowDown') return (e.preventDefault(), setActive((i) => (i + 1) % matches.length))
            if (e.key === 'ArrowUp')
              return (e.preventDefault(), setActive((i) => (i - 1 + matches.length) % matches.length))
            if (e.key === 'Tab' || e.key === 'Enter') return (e.preventDefault(), pick(matches[active]))
            if (e.key === 'Escape') return (e.preventDefault(), setText(''))
          }
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
            e.preventDefault()
            if (hasDraft) stashDraft()
            else restoreStash()
            return
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit((e.metaKey || e.ctrlKey) && !e.altKey)
          }
        }}
        onKeyUp={(e) => {
          shiftHeld.current = e.shiftKey
        }}
        onBlur={() => {
          shiftHeld.current = false
        }}
      />
      <div className="toolbar-row">
        <AttachButton
          onFiles={addFiles}
          projectId={chat.projectId}
          onProject={(folder) => setFiles((list) => [...new Set([...list, folder])])}
        />
        {secrets.button}
        <Tooltip content="Nowy kontekst agenta w tym samym wątku">
          <IconButton
            label="Nowy kontekst"
            tooltip={false}
            size="sm"
            isDisabled={chat.busy || !chat.messages.length || chat.messages.at(-1)?.fresh === true}
            onPress={() => void freshContext(chat.id)}
          >
            <RotateCcw size={13} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Schowaj szkic (Ctrl/⌘S)">
          <IconButton label="Schowaj szkic" tooltip={false} size="sm" isDisabled={!hasDraft} onPress={stashDraft}>
            <Archive size={13} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Przywróć schowany szkic (Ctrl/⌘S)">
          <IconButton
            label="Przywróć szkic"
            tooltip={false}
            size="sm"
            isDisabled={!stashes.length}
            onPress={restoreStash}
          >
            <ArchiveRestore size={13} />
          </IconButton>
        </Tooltip>
        <ChatPrWatch chat={chat} />
        <ShipSession projectId={chat.projectId} disabled={chat.busy} />
        <Tooltip content="Zaproponuj następną wiadomość — tylko propozycja, nic nie zostanie wysłane samo">
          <IconButton
            label="Podpowiedz następną wiadomość"
            tooltip={false}
            size="sm"
            isDisabled={chat.busy || thinking || hasDraft || !canSuggest(withoutShell(chat.messages))}
            onPress={() => void suggestNext()}
          >
            <Lightbulb size={13} />
          </IconButton>
        </Tooltip>
        {!chat.side && (
          <Tooltip content="Krótka rozmowa obok tej sesji; nic z niej nie trafia samo do głównej historii">
            <IconButton
              label="Czat poboczny"
              tooltip={false}
              size="sm"
              isDisabled={!chat.projectId}
              onPress={() => {
                if (!useChats.getState().openSide(chat.id)) return
                try {
                  localStorage.setItem('skribly.dock.open', '1')
                } catch {}
                useApp.getState().set({ dockOpen: true })
              }}
            >
              <MessagesSquare size={13} />
            </IconButton>
          </Tooltip>
        )}
        <GuestShareButton chatId={chat.id} />
        <Tooltip content="Wstrzykuj wiadomość w trwającą turę, gdy agent to obsługuje; w przeciwnym razie czeka w kolejce">
          <ToggleButton
            size="sm"
            isSelected={chat.steer !== false}
            onChange={(enabled) => patch(chat.id, { steer: enabled })}
            aria-label="Steruj w trakcie tury"
          >
            Steruj w trakcie tury
          </ToggleButton>
        </Tooltip>
        <Tooltip content="Polecenia /">
          <IconButton
            label="Polecenia"
            tooltip={false}
            size="sm"
            onPress={() => (setText('/'), input.current?.focus())}
          >
            <Slash size={13} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Zapisz ten prompt">
          <IconButton
            label="Zapisz ten prompt"
            tooltip={false}
            size="sm"
            isDisabled={!text.trim()}
            onPress={() => setLibrary('save')}
          >
            <BookmarkPlus size={13} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Zapisane prompty">
          <IconButton label="Zapisane prompty" tooltip={false} size="sm" onPress={() => setLibrary('pick')}>
            <BookMarked size={13} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Otwórz tę rozmowę w terminalu">
          <IconButton label="Otwórz w terminalu" tooltip={false} size="sm" onPress={() => void openTerminal()}>
            <SquareTerminal size={13} />
          </IconButton>
        </Tooltip>
      </div>
      <div className="composer-send-row">
        <div className="toolbar-row composer-session">
          <ModelMenu
            toolbox={toolbox}
            model={chat.model}
            reported={stats?.model}
            effort={chat.effort}
            loading={loading}
            onRefresh={() => void refresh()}
            onModel={(model) => useChats.getState().changeModel(chat.id, { model })}
            onEffort={(effort) => useChats.getState().changeModel(chat.id, { effort })}
          />
          {toolbox?.plugins && <PluginsMenu projectId={chat.projectId} afterChange={() => void refresh()} />}
          <PermissionModePicker
            value={resolvePermissionMode(chat)}
            agent={chat.agent}
            onChange={(permissionMode) => patch(chat.id, { permissionMode, allowEdits: allowsEdits(permissionMode) })}
          />
          {toolbox?.remoteControl && <RemoteButton busy={remote} onClick={() => void openRemote()} />}
        </div>
        <div className="composer-send">
          {compact && (
            <Tooltip content="Kontekst tej sesji jest duży. Kompaktowanie streszcza rozmowę i zwalnia miejsce (/compact).">
              <Button variant="outline" size="sm" onPress={() => void send(chat.id, '/compact')} isDisabled={chat.busy}>
                Kompaktuj
              </Button>
            </Tooltip>
          )}
          {chat.busy ? (
            <>
              <Button variant="outline" size="sm" onPress={() => stop(chat.id)}>
                <Square /> Stop
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label="Dodaj do kolejki"
                isDisabled={!text.trim() && !files.length}
                onPress={submit}
              >
                <Clock />
              </Button>
            </>
          ) : (
            <Button size="sm" aria-label="Wyślij" isDisabled={!text.trim() && !files.length} onPress={submit}>
              <Send />
            </Button>
          )}
        </div>
      </div>
      {goalEdit ? (
        <div className="toolbar-row">
          <input
            className="sk-textarea grow"
            value={goalDraft}
            placeholder="Cel tej sesji"
            aria-label="Cel tej sesji"
            onChange={(e) => setGoalDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const value = goalDraft.trim()
                if (value) patch(chat.id, { goal: { text: value, status: 'active' } })
                setGoalEdit(false)
              }
              if (e.key === 'Escape') setGoalEdit(false)
            }}
          />
          <Button
            size="sm"
            isDisabled={!goalDraft.trim()}
            onPress={() => {
              const value = goalDraft.trim()
              if (!value) return
              patch(chat.id, { goal: { text: value, status: 'active' } })
              setGoalEdit(false)
            }}
          >
            Zapisz cel
          </Button>
          <Button variant="outline" size="sm" onPress={() => setGoalEdit(false)}>
            Anuluj
          </Button>
        </div>
      ) : chat.goal ? (
        <div className="toolbar-row">
          <span className="ellipsis grow" title={chat.goal.text}>
            {(chat.goal.status === 'met'
              ? 'Cel osiągnięty'
              : chat.goal.status === 'paused'
                ? 'Cel wstrzymany'
                : 'Cel') +
              ': ' +
              chat.goal.text}
          </span>
          {chat.goal.status === 'active' ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                const goal = chat.goal
                if (!goal) return
                patch(chat.id, { goal: { text: goal.text, status: 'paused' } })
              }}
            >
              Wstrzymaj cel
            </Button>
          ) : chat.goal.status === 'paused' ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                const goal = chat.goal
                if (!goal) return
                patch(chat.id, { goal: { text: goal.text, status: 'active' } })
              }}
            >
              Wznów cel
            </Button>
          ) : null}
          {chat.goal.status !== 'met' ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                const goal = chat.goal
                if (!goal) return
                patch(chat.id, { goal: { text: goal.text, status: 'met' } })
              }}
            >
              Oznacz cel jako osiągnięty
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              setGoalDraft(chat.goal?.text || '')
              setGoalEdit(true)
            }}
          >
            Zmień cel
          </Button>
          <Button variant="ghost" size="sm" onPress={() => patch(chat.id, { goal: undefined })}>
            Wyczyść cel
          </Button>
        </div>
      ) : (
        <div className="toolbar-row">
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              setGoalDraft('')
              setGoalEdit(true)
            }}
          >
            Ustaw cel
          </Button>
        </div>
      )}
      <div className="stats-row">
        <SessionClock since={chat.startedAt} />
        <SubagentStat
          count={stats?.subagents || 0}
          running={stats?.subagentList?.filter((s) => s.state === 'working').length}
          list={stats?.subagentList}
        />
        <TaskListStat todos={stats?.todos ?? todosFromMessages(chat.messages)} />
        <ContextStat tokens={stats?.tokens} window={stats?.contextWindow} />
        {stats?.cost !== undefined && cost.shown && (
          <span className="tb-stat num" title="Koszt sesji podany przez Claude Code (jego własny szacunek, w USD)">
            {cost.money(stats.cost)}
          </span>
        )}
      </div>
      {library && (
        <PromptLibrary
          projectId={chat.projectId}
          initial={library === 'save' ? text : undefined}
          onInsert={(value) => (setText(secrets.take(value)), requestAnimationFrame(() => input.current?.focus()))}
          onClose={() => setLibrary(undefined)}
        />
      )}
    </div>
  )
}
