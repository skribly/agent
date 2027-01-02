/*
 * This module stores chat sessions, messages, and their active conversation state.
 * Agent views use it to display conversations and send or manage chat messages.
 *
 * The model picked by the user is stored with the chat; empty means the agent default. Chats live in the
 * right-hand panel, not in the Agents layout. The model the agent reports also resolves aliases and the
 * default. Only the end of each conversation is kept, so a long chat does not grow the file forever. A chat
 * that was answering when the app closed returns as stopped, with its session id for resuming. Switching the agent
 * keeps the same thread: the native session id is cleared and the next send includes a transcript of what was said
 * (src/shared/session-handoff.ts), because another agent cannot resume it. A TodoWrite tool event updates the task
 * list shown beside the subagents and the context. A rewind drops later turns, puts that prompt back in the
 * composer, and the next send starts a new agent session with the remaining history; a git checkpoint taken at
 * send time can restore the worktree when no other chat uses that folder. A fork opens a new chat with the turns
 * up to a chosen message and leaves the original session unchanged. A GitHub issue can be linked to a chat so the
 * session stays attached to that ticket. A message sent while the agent answers waits in the chat's queue and goes
 * out, in order, when the turn ends (also after an error); Stop empties the queue, and the queue is not saved, so
 * a restart never sends a message the person no longer sees. A waiting message taken out to be edited is kept in
 * queueEdits, not in the queue, so it cannot go out half changed; it returns to its place when it is sent or when the
 * edit is cancelled, and a cancelled one never goes out by itself after the answer ended, it waits for the next one. A
 * follow-up is injected into the current turn when
 * the agent accepts it; otherwise it waits on the queue, including when steer is off. A fresh context keeps the thread
 * on screen above a marker and starts a new native session on the next send; a later hand-off or replay carries only
 * the messages after the last marker (src/shared/chat-fresh.ts). A side chat is a separate docked chat that keeps a
 * small read-only context of the main thread (src/shared/side-chat.ts) and sends it with its first message; the main
 * thread sees only what the person brings from it. With a short-text model set in the settings, a chat gets a title
 * once, after its first answer (src/shared/short-text.ts). The names of the secrets attached to a chat are saved with it,
 * never a value (src/shared/chat-secrets.ts); every message tells the agent which ones it can use. An archived chat keeps
 * its messages and takes no new one, from any part of the app, until it is restored (src/shared/session-archive.ts). An
 * answer that ended in a pane nobody looks at is marked unseen, so the chat is shown as done, or as
 * failed when its turn ended with an error, until its pane is opened; waitingChats leaves out the snoozed and settled.
 */

import { parseSide, sideContext, sideNote, sidePrompt, sideTitle, type SideOf } from '@shared/side-chat'
import { isAway, type SessionParks } from '@shared/session-park'
import { wantsTitle } from '@shared/short-text'
import { create } from 'zustand'
import { allowsEdits, resolvePermissionMode, startingMode, type PermissionMode } from '@shared/permission-mode'
import type { AgentId } from '@shared/types'
import { agentLabel, handoffPrompt, hasTranscript } from '@shared/session-handoff'
import { todosFromTool, type AgentTodo } from '@shared/agent-todos'
import { endSubagent, isSubagentTool, startSubagent, stopSubagents, type SubagentRun } from '@shared/subagents'
import { parseIssueLink, type IssueLink } from '@shared/github-issues'
import { tr } from '../i18n/current'
import { api, on } from '../lib/api'
import { messageFiles, withFileLines } from '@shared/attachment-preview'
import { quoteBlock } from '@shared/chat-quote'
import { withReply } from '@shared/chat-reply'
import { shellBlock, withoutShell } from '@shared/chat-shell'
import { hideKeys } from '@shared/secret-text'
import { modelChangeText } from '@shared/model-change'
import { parseChatGoal, withGoal, type ChatGoal } from '@shared/chat-goal'
import { otherChatUsesTree, parseHead, rewindChat, withRewindHistory } from '@shared/chat-rewind'
import { forkMessages, forkTitle } from '@shared/chat-fork'
import { parseSecretNames, withSecretNote } from '@shared/chat-secrets'
import { parseArchiveMark, type ArchiveMark } from '@shared/session-archive'
import { decideSteer, steerQueueHint } from '@shared/chat-steer'
import { moveQueued, returnQueued, takeQueuedAt, withQueuedFiles } from '@shared/chat-queue'
import { toggleBookmark } from '@shared/chat-bookmarks'
import { FRESH_TEXT, isFresh, sinceFresh, startFresh } from '@shared/chat-fresh'

export interface ChatMessage {
  role: 'user' | 'agent' | 'tool' | 'error'
  text: string
  head?: string
  fresh?: boolean
  shell?: boolean
  change?: boolean
  bookmark?: boolean
  files?: string[]
}

export interface QueuedMessage {
  text: string
  files: string[]
  hint?: string
}

export interface QueuedEdit {
  item: QueuedMessage
  ahead: QueuedMessage[]
}

export interface Chat {
  id: string
  agent: AgentId
  cwd: string
  projectId?: string
  title: string
  sessionId?: string
  allowEdits: boolean
  permissionMode?: PermissionMode
  busy: boolean
  messages: ChatMessage[]
  model?: string
  effort?: string
  dock?: boolean
  startedAt?: number
  stats?: ChatStats
  handoffFrom?: AgentId
  goal?: ChatGoal
  rewound?: boolean
  forked?: boolean
  issue?: IssueLink
  queue?: QueuedMessage[]
  steer?: boolean
  side?: SideOf
  scratch?: boolean
  titled?: boolean
  secrets?: string[]
  archived?: ArchiveMark
  unseen?: boolean
  failed?: boolean
}

export const chatStatus = (chat: Pick<Chat, 'busy' | 'unseen' | 'failed'>): 'working' | 'failed' | 'done' | 'idle' =>
  chat.busy ? 'working' : !chat.unseen ? 'idle' : chat.failed ? 'failed' : 'done'

export const isUnseen = (chat: Chat): boolean => !chat.archived && !chat.busy && Boolean(chat.unseen)

export const waitingChats = (chats: Chat[], parks: SessionParks, now = Date.now()): Chat[] =>
  chats.filter((chat) => isUnseen(chat) && !isAway(parks[chat.id], now))

export interface ChatStats {
  model?: string
  subagents: number
  subagentList?: SubagentRun[]
  cost?: number
  tokens?: number
  contextWindow?: number
  todos?: AgentTodo[]
}

export interface ComposerInsert {
  chatId: string
  chunk: string
  at: number
  replace?: boolean
  focus?: boolean
}

interface ChatState {
  chats: Chat[]
  loaded: boolean
  load: () => Promise<void>
  open: (c: Omit<Chat, 'busy' | 'messages' | 'id'>) => string
  send: (
    id: string,
    text: string,
    files?: string[],
    extra?: { context?: string; note?: string; model?: string; reply?: boolean; ahead?: QueuedMessage[] }
  ) => Promise<void>
  switchAgent: (id: string, agent: AgentId) => boolean
  runShell: (id: string, command: string) => Promise<void>
  freshContext: (id: string) => boolean
  patch: (id: string, patch: Partial<Chat>) => void
  changeModel: (id: string, change: { model?: string; effort?: string }) => void
  stop: (id: string) => void
  unqueue: (id: string, index: number) => void
  moveQueued: (id: string, index: number, delta: -1 | 1) => void
  sendQueuedNow: (id: string, index: number) => Promise<boolean>
  queueEdits: Record<string, QueuedEdit>
  editQueued: (id: string, index: number) => void
  cancelQueueEdit: (id: string) => void
  endQueueEdit: (id: string) => QueuedEdit | undefined
  close: (id: string) => void
  archive: (id: string, mark: ArchiveMark) => void
  composerInsert?: ComposerInsert
  replies: Record<string, string>
  replyTo: (chatId: string, index: number) => void
  clearReply: (chatId: string) => void
  toggleBookmark: (chatId: string, index: number) => void
  projectQuote: { projectId: string; chunk: string } | undefined
  quoteInto: (chatId: string, span: string) => void
  quoteForProject: (projectId: string, chunk: string) => void
  deliverQuote: (chatId: string) => void
  claimInsert: (chatId: string) => ComposerInsert | undefined
  rewind: (id: string, index: number, restoreTree?: boolean) => Promise<void>
  fork: (id: string, index: number) => string | undefined
  openSide: (id: string) => string | undefined
  focusId?: string
  clearFocus: () => void
}

function newChatId(chats: Chat[]): string {
  let at = Date.now()
  while (chats.some((c) => c.id === `chat-${at.toString(36)}`)) at++
  return `chat-${at.toString(36)}`
}

export const useChats = create<ChatState>((set, get) => ({
  chats: [],
  loaded: false,
  projectQuote: undefined,
  replies: {},
  replyTo: (chatId, index) => {
    const chat = get().chats.find((c) => c.id === chatId)
    const message = chat?.messages[index]
    if (!message || message.role !== 'agent' || !message.text.trim()) return
    set({ replies: { ...get().replies, [chatId]: message.text } })
  },
  clearReply: (chatId) => {
    if (!(chatId in get().replies)) return
    const replies = { ...get().replies }
    delete replies[chatId]
    set({ replies })
  },
  toggleBookmark: (chatId, index) => update(chatId, (c) => ({ ...c, messages: toggleBookmark(c.messages, index) })),
  load: async () => {
    if (get().loaded) return
    const saved = await api.chatsGet().catch(() => [])
    if (get().loaded) return
    set({ chats: restoreChats(saved as Chat[]), loaded: true })
  },
  open: (c) => {
    const id = newChatId(get().chats)
    const permissionMode = c.permissionMode ?? (c.allowEdits ? startingMode(c.agent) : 'supervised')
    set({
      chats: [
        ...get().chats,
        { ...c, id, busy: false, messages: [], permissionMode, allowEdits: allowsEdits(permissionMode) }
      ]
    })
    return id
  },
  send: async (id, plain, files = [], extra) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat || chat.archived || (!plain.trim() && !files.length)) return
    let text = plain
    if (extra?.reply) {
      text = withReply(plain, get().replies[id])
      get().clearReply(id)
    }
    if (chat.busy && extra?.context) text = `${text}${extra.context}`
    if (chat.busy) {
      const state = await api.chatSteerState(id).catch(() => ({ busy: true, injectable: false }))
      const decision = decideSteer({ busy: true, steer: chat.steer, injectable: state.injectable })
      if (decision.action === 'inject') {
        const result = await api.chatSteer(id, text)
        if (result.ok) return
      }
      const hint = steerQueueHint(decision.reason === 'send' ? 'queued-unsupported' : decision.reason)
      const item: QueuedMessage = { text, files, ...(hint ? { hint } : {}) }
      return update(id, (c) => ({ ...c, queue: returnQueued(c.queue || [], item, extra?.ahead ?? c.queue ?? []) }))
    }
    const label = extra?.note ? `${text}\n${extra.note}`.trim() : text
    const shown = withFileLines(label, files)
    const head = parseHead(await api.gitHead(chat.cwd).catch(() => undefined))
    const talk = withoutShell(sinceFresh(chat.messages))
    const replay = chat.rewound === true || chat.forked === true
    const body = `${text.trim() || 'Przeczytaj załączone pliki.'}${extra?.context || ''}`
    const prompt = withGoal(withSecretNote(body, chat.secrets), chat.goal)
    const outgoing = chat.handoffFrom
      ? handoffPrompt({
          from: agentLabel(chat.handoffFrom),
          to: agentLabel(chat.agent),
          messages: talk,
          next: prompt,
          context: { goal: chat.goal, todos: chat.stats?.todos }
        })
      : chat.side && !chat.sessionId
        ? sidePrompt(chat.side, withRewindHistory(prompt, talk, replay))
        : withRewindHistory(prompt, talk, replay)
    update(id, (c) => ({
      ...c,
      busy: true,
      rewound: false,
      forked: false,
      startedAt: c.startedAt ?? Date.now(),
      handoffFrom: undefined,
      messages: [
        ...c.messages,
        { role: 'user', text: shown, ...(head ? { head } : {}), ...(files.length ? { files } : {}) },
        { role: 'agent', text: '' }
      ]
    }))
    await api.chatSend({
      chatId: id,
      agent: chat.agent,
      cwd: chat.cwd,
      text: outgoing,
      sessionId: replay || chat.handoffFrom ? undefined : chat.sessionId,
      allowEdits: allowsEdits(resolvePermissionMode(chat)),
      permissionMode: resolvePermissionMode(chat),
      model: extra?.model || chat.model,
      effort: chat.effort,
      files,
      ...(chat.secrets?.length ? { secrets: chat.secrets } : {})
    })
  },
  runShell: async (id, command) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat || chat.archived || !command.trim()) return
    const shown = hideKeys(command)
    update(id, (c) => ({ ...c, messages: [...c.messages, { role: 'user', text: `!${shown}`, shell: true }] }))
    let block: string
    try {
      block = shellBlock(shown, await api.chatShell(id, chat.cwd, command, chat.projectId), {
        timedOut: tr('przerwane po limicie czasu'),
        exitCode: (code) => tr('kod wyjścia {0}').replace('{0}', String(code))
      })
    } catch (error) {
      block = `$ ${shown}\n${tr((error as Error).message)}`
    }
    update(id, (c) => ({ ...c, messages: [...c.messages, { role: 'tool', text: block, shell: true }] }))
  },
  switchAgent: (id, agent) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat || chat.agent === agent || chat.busy) return false
    const passing = hasTranscript(withoutShell(sinceFresh(chat.messages)))
    update(id, (c) => ({
      ...c,
      agent,
      sessionId: passing ? undefined : c.sessionId,
      model: undefined,
      effort: undefined,
      stats: c.stats ? { ...c.stats, model: undefined } : undefined,
      handoffFrom: passing ? (c.handoffFrom ?? c.agent) : undefined,
      messages: passing
        ? [
            ...c.messages,
            {
              role: 'tool',
              text: `Kontynuacja z ${agentLabel(agent)} (wcześniej ${agentLabel(c.agent)})`
            }
          ]
        : c.messages
    }))
    return true
  },
  freshContext: (id) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat || chat.busy || !chat.messages.length || isFresh(chat.messages.at(-1))) return false
    update(id, (c) => ({
      ...c,
      sessionId: undefined,
      stats: undefined,
      startedAt: undefined,
      rewound: false,
      forked: false,
      handoffFrom: undefined,
      messages: startFresh(c.messages, { role: 'tool', text: FRESH_TEXT, fresh: true })
    }))
    return true
  },
  patch: (id, patch) => update(id, (c) => ({ ...c, ...patch })),
  changeModel: (id, change) =>
    update(id, (c) => {
      const text = modelChangeText(c, change, {
        model: 'Model',
        effort: tr('Wysiłek'),
        fallback: tr('domyślny')
      })
      return {
        ...c,
        ...change,
        messages: text && c.messages.length ? [...c.messages, { role: 'tool', text, change: true }] : c.messages
      }
    }),
  stop: (id) => {
    void api.chatStop(id)
    update(id, (c) => ({
      ...c,
      busy: false,
      queue: undefined,
      stats: withStoppedSubagents(c.stats),
      messages: c.messages.filter((m) => m.role !== 'agent' || m.text.trim())
    }))
  },
  unqueue: (id, index) => update(id, (c) => ({ ...c, queue: c.queue?.filter((_, i) => i !== index) })),
  moveQueued: (id, index, delta) =>
    update(id, (c) => {
      if (!c.queue) return c
      const queue = moveQueued(c.queue, index, delta)
      return queue === c.queue ? c : { ...c, queue }
    }),
  sendQueuedNow: async (id, index) => {
    const chat = get().chats.find((c) => c.id === id)
    const item = chat?.queue?.[index]
    if (!chat || !item) return false
    if (!chat.busy) {
      update(id, (c) => {
        const rest = takeQueuedAt(c.queue || [], index).rest
        return { ...c, queue: rest.length ? rest : undefined }
      })
      await get().send(id, item.text, item.files)
      return true
    }
    const result = await api.chatSteer(id, withQueuedFiles(item.text, item.files)).catch(() => ({ ok: false }))
    if (!result.ok) return false
    update(id, (c) => {
      const at = c.queue?.indexOf(item) ?? -1
      if (at < 0) return c
      const rest = takeQueuedAt(c.queue || [], at).rest
      return { ...c, queue: rest.length ? rest : undefined }
    })
    return true
  },
  queueEdits: {},
  editQueued: (id, index) => {
    const queue = get().chats.find((c) => c.id === id)?.queue || []
    const { item, rest } = takeQueuedAt(queue, index)
    if (!item || id in get().queueEdits) return
    set({ queueEdits: { ...get().queueEdits, [id]: { item, ahead: queue.slice(0, index) } } })
    update(id, (c) => ({ ...c, queue: rest.length ? rest : undefined }))
  },
  endQueueEdit: (id) => {
    const edit = get().queueEdits[id]
    if (!edit) return undefined
    const queueEdits = { ...get().queueEdits }
    delete queueEdits[id]
    set({ queueEdits })
    return edit
  },
  cancelQueueEdit: (id) => {
    const edit = get().endQueueEdit(id)
    if (!edit) return
    update(id, (c) => {
      const item = c.busy ? edit.item : { ...edit.item, hint: 'Czeka na koniec następnej odpowiedzi' }
      return { ...c, queue: returnQueued(c.queue || [], item, edit.ahead) }
    })
  },
  close: (id) => {
    void api.chatStop(id)
    void api.chatShellStop(id).catch(() => undefined)
    get().clearReply(id)
    get().endQueueEdit(id)
    set({ chats: get().chats.filter((c) => c.id !== id) })
  },
  archive: (id, mark) => {
    if (get().chats.find((c) => c.id === id)?.busy) get().stop(id)
    void api.chatShellStop(id).catch(() => undefined)
    get().clearReply(id)
    update(id, (c) => ({ ...c, archived: mark }))
  },
  quoteInto: (chatId, span) => {
    const chunk = quoteBlock(span)
    if (!chunk) return
    set({ composerInsert: { chatId, chunk, at: Date.now() } })
  },
  quoteForProject: (projectId, chunk) => {
    if (chunk) set({ projectQuote: { projectId, chunk } })
  },
  deliverQuote: (chatId) => {
    const quote = get().projectQuote
    if (!quote) return
    set({
      projectQuote: undefined,
      focusId: chatId,
      composerInsert: { chatId, chunk: quote.chunk, at: Date.now(), focus: true }
    })
  },
  claimInsert: (chatId) => {
    const insert = get().composerInsert
    if (insert?.chatId !== chatId) return undefined
    set({ composerInsert: undefined })
    return insert
  },
  rewind: async (id, index, restoreTree = false) => {
    const chats = get().chats
    const chat = chats.find((c) => c.id === id)
    if (!chat || chat.archived) return
    const result = rewindChat(chat.messages, index)
    if (!result) return
    if (restoreTree) {
      if (!result.head || otherChatUsesTree(chats, id, chat.cwd)) return
      await api.gitRestoreTo(chat.cwd, result.head)
    }
    if (chat.busy) void api.chatStop(id)
    get().cancelQueueEdit(id)
    set({
      chats: get().chats.map((c) => {
        if (c.id !== id) return c
        const next: Chat = Object.assign({}, c)
        next.messages = result.messages
        next.sessionId = undefined
        next.rewound = true
        next.busy = false
        return next
      }),
      composerInsert: { chatId: id, chunk: result.prompt, at: Date.now(), replace: true }
    })
  },
  fork: (id, index) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat) return undefined
    const messages = forkMessages(chat.messages, index)
    if (!messages) return undefined
    const forkId = `chat-${Date.now().toString(36)}`
    const next: Chat = Object.assign({}, chat)
    next.id = forkId
    next.title = forkTitle(chat.title, { copy: tr('kopia'), fallback: chat.title.trim() ? undefined : tr('Kopia') })
    next.messages = messages
    next.sessionId = undefined
    next.busy = false
    next.forked = true
    next.rewound = false
    next.startedAt = Date.now()
    next.stats = undefined
    delete next.archived
    set({ chats: [...get().chats, next], focusId: forkId })
    return forkId
  },
  openSide: (id) => {
    const main = get().chats.find((c) => c.id === id)
    if (!main || main.side) return undefined
    const sideId = `chat-${Date.now().toString(36)}`
    const permissionMode = 'supervised' as const
    const next: Chat = {
      id: sideId,
      agent: main.agent,
      cwd: main.cwd,
      projectId: main.projectId,
      title: sideTitle(main.title),
      busy: false,
      dock: true,
      permissionMode,
      allowEdits: allowsEdits(permissionMode),
      startedAt: Date.now(),
      side: { of: main.id, title: main.title, context: sideContext(withoutShell(main.messages)) },
      messages: [{ role: 'tool', text: sideNote(main.title) }]
    }
    set({ chats: [...get().chats, next], focusId: sideId })
    return sideId
  },
  clearFocus: () => set({ focusId: undefined })
}))

const KEEP_MESSAGES = 200

const withStoppedSubagents = (stats?: ChatStats): ChatStats | undefined =>
  stats?.subagentList ? { ...stats, subagentList: stopSubagents(stats.subagentList) } : stats

function restoreMessage(m: ChatMessage): ChatMessage | undefined {
  if (!m || !m.text) return undefined
  const head = parseHead(m.head)
  const files = messageFiles(m.files)
  return {
    role: m.role,
    text: m.text,
    ...(head ? { head } : {}),
    ...(m.fresh === true ? { fresh: true } : {}),
    ...(m.shell === true ? { shell: true } : {}),
    ...(m.change === true ? { change: true } : {}),
    ...(m.bookmark === true ? { bookmark: true } : {}),
    ...(files.length ? { files } : {})
  }
}

export const chatsToSave = (chats: Chat[]): Chat[] =>
  chats.map((c) => {
    const next: Chat = Object.assign({}, c)
    next.busy = false
    delete next.queue
    next.messages = c.messages
      .slice(-KEEP_MESSAGES)
      .map((m) => restoreMessage(m))
      .filter((m): m is ChatMessage => !!m)
    next.goal = parseChatGoal(c.goal)
    if (c.rewound) next.rewound = true
    else delete next.rewound
    if (c.forked) next.forked = true
    else delete next.forked
    const issue = parseIssueLink(c.issue)
    if (issue) next.issue = issue
    else delete next.issue
    return next
  })

export const restoreChats = (saved: Chat[]): Chat[] =>
  Array.isArray(saved)
    ? saved.map((c) => {
        const permissionMode = resolvePermissionMode(c)
        const next: Chat = Object.assign({}, c)
        next.busy = false
        delete next.queue
        if (c.stats) next.stats = withStoppedSubagents(c.stats)
        next.permissionMode = permissionMode
        next.allowEdits = allowsEdits(permissionMode)
        next.messages = c.messages.map((m) => restoreMessage(m)).filter((m): m is ChatMessage => !!m)
        next.goal = parseChatGoal(c.goal)
        next.rewound = c.rewound === true
        next.forked = c.forked === true
        if (c.scratch === true) next.scratch = true
        else delete next.scratch
        const issue = parseIssueLink(c.issue)
        if (issue) next.issue = issue
        else delete next.issue
        next.secrets = parseSecretNames(c.secrets)
        const side = parseSide(c.side)
        if (side) next.side = side
        else delete next.side
        const archived = parseArchiveMark(c.archived)
        if (archived) next.archived = archived
        else delete next.archived
        return next
      })
    : []

export const takeQueued = (chat: Chat): [QueuedMessage | undefined, QueuedMessage[] | undefined] => {
  const [next, ...rest] = chat.queue || []
  return [next, rest.length ? rest : undefined]
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
useChats.subscribe((state, previous) => {
  if (!state.loaded || state.chats === previous.chats) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void api.chatsSet(chatsToSave(useChats.getState().chats)).catch(() => undefined), 800)
})

export const markChatSeen = (id: string): void => update(id, (c) => ({ ...c, unseen: false }))

function update(id: string, fn: (c: Chat) => Chat) {
  useChats.setState({ chats: useChats.getState().chats.map((c) => (c.id === id ? fn(c) : c)) })
}

on('remote:send', ({ requestId, chatId, text }) => {
  const chats = useChats.getState()
  const chat = chats.chats.find((c) => c.id === chatId)
  if (!chat || chat.busy || chat.archived) return void api.remoteSendDone(requestId, false).catch(() => undefined)
  void chats
    .send(chatId, text)
    .then(() => api.remoteSendDone(requestId, true))
    .catch(() => api.remoteSendDone(requestId, false))
})

on('chat:event', ({ chatId, event }) => {
  let next: QueuedMessage | undefined
  update(chatId, (c) => {
    const messages = [...c.messages]
    const last = messages[messages.length - 1]
    if (event.t === 'text') {
      if (last?.role === 'agent') messages[messages.length - 1] = { ...last, text: last.text + event.text }
      else messages.push({ role: 'agent', text: event.text })
    } else if (event.t === 'tool') {
      messages.push({ role: 'tool', text: `${event.name}: ${event.detail}` })
      messages.push({ role: 'agent', text: '' })
      const todos = todosFromTool(event.name, event.detail)
      const stats = todos !== undefined ? { subagents: 0, ...c.stats, todos } : c.stats
      if (isSubagentTool(event.name)) {
        const subagentList =
          event.id && event.subagent
            ? startSubagent(stats?.subagentList ?? [], { id: event.id, ...event.subagent, at: Date.now() })
            : stats?.subagentList
        return { ...c, messages, stats: { ...stats, subagents: (stats?.subagents || 0) + 1, subagentList } }
      }
      if (todos !== undefined) return { ...c, messages, stats }
    } else if (event.t === 'tool-end') {
      if (!c.stats?.subagentList?.some((s) => s.id === event.id)) return c
      const subagentList = endSubagent(c.stats.subagentList, event.id, { failed: event.failed, at: Date.now() })
      return { ...c, stats: { ...c.stats, subagentList } }
    } else if (event.t === 'error') messages.push({ role: 'error', text: event.message })
    else if (event.t === 'init')
      return {
        ...c,
        sessionId: event.sessionId || c.sessionId,
        stats: { subagents: 0, ...c.stats, model: event.model }
      }
    else if (event.t === 'done') {
      const stats = {
        subagents: 0,
        ...withStoppedSubagents(c.stats),
        cost: event.cost === undefined ? c.stats?.cost : (c.stats?.cost || 0) + event.cost,
        tokens: event.tokens ?? c.stats?.tokens,
        contextWindow: event.contextWindow ?? c.stats?.contextWindow
      }
      const [queued, queue] = takeQueued(c)
      next = queued
      return {
        ...c,
        busy: false,
        unseen: !c.dock && !queued,
        failed: event.failed === true,
        queue,
        sessionId: event.sessionId || c.sessionId,
        stats,
        messages: messages.filter((m) => m.role !== 'agent' || m.text.trim())
      }
    }
    return { ...c, messages }
  })
  if (next) void useChats.getState().send(chatId, next.text, next.files)
  if (event.t === 'done') autoTitle(chatId)
})

export async function regenerateTitle(chatId: string): Promise<boolean> {
  const chat = useChats.getState().chats.find((c) => c.id === chatId)
  if (!chat) return false
  const talk = withoutShell(chat.messages)
  const question = talk.find((m) => m.role === 'user')?.text || ''
  const answer = talk.find((m) => m.role === 'agent' && m.text.trim())?.text || ''
  if (!question && !answer) return false
  const title = await api.chatTitle(question, answer)
  if (!title) return false
  useChats.getState().patch(chatId, { title, titled: true })
  return true
}

function autoTitle(chatId: string): void {
  const chat = useChats.getState().chats.find((c) => c.id === chatId)
  if (!chat || !wantsTitle(withoutShell(chat.messages), chat.titled)) return
  useChats.getState().patch(chatId, { titled: true })
  const talk = withoutShell(chat.messages)
  const question = talk.find((m) => m.role === 'user')?.text || ''
  const answer = talk.find((m) => m.role === 'agent' && m.text.trim())?.text || ''
  void api
    .chatTitle(question, answer)
    .then((title) => {
      if (title) useChats.getState().patch(chatId, { title })
      return undefined
    })
    .catch(() => undefined)
}
