/*
 * Maintains chat messages and command state for agent sessions.
 * It emits chat events to the renderer and records commands through the agent tools service.
 * A chat is a series of headless agent calls that pass the session id of the previous answer, so the agent remembers the
 * conversation and no process is kept alive between messages. A follow-up can be steered into a running turn only when
 * that process accepts it; otherwise the chat queue waits until the turn ends. A stopped or replaced call says nothing more: the error
 * and the end its killed process reports would otherwise close the next turn of the same chat and send its queue early.
 * The secrets of the chat go into the environment of the call, and a value the agent repeats is replaced with its name
 * before anything is shortened (headless.ts), so it does not land in the saved conversation. A file over the attachment
 * limit is only named in the text; when the person picked it for a draft, its folder is added like the folder of an
 * attached file (attach-folder.ts).
 * Every turn that ends on its own is reported once to onChatTurn with whether it failed: the call threw, or the agent
 * left with an error code and no answer. A stopped or replaced turn is not reported.
 */
import { hideSecrets } from '@shared/chat-secrets'
import type { PermissionMode } from '@shared/permission-mode'
import type { AgentId } from '@shared/types'
import { emit } from '../bus'
import path from 'node:path'
import { statSync } from 'node:fs'
import { rememberCommands } from './agent-tools'
import { namedLargeFiles } from './attach-folder'
import { chatSecretEnv } from './chat-secrets'
import { runHeadless } from './headless'
import type { SteerReason } from '@shared/chat-steer'

interface RunningChat {
  controller: AbortController
  agent: AgentId
  cwd: string
}

const running = new Map<string, RunningChat>()
const runningListeners = new Set<() => void>()
const runningChanged = (): void => runningListeners.forEach((listener) => listener())

export function onChatRunningChange(listener: () => void): () => void {
  runningListeners.add(listener)
  return () => runningListeners.delete(listener)
}

export const runningChats = (): number => running.size
export const runningChatIds = (): string[] => [...running.keys()]
export const listRunningChats = (): Array<{ id: string; agent: AgentId; cwd: string }> =>
  [...running.entries()].map(([id, entry]) => ({ id, agent: entry.agent, cwd: entry.cwd }))

type TurnListener = (chatId: string, failed: boolean) => void
const turnListeners = new Set<TurnListener>()

export function onChatTurn(listener: TurnListener): () => void {
  turnListeners.add(listener)
  return () => turnListeners.delete(listener)
}

const live = new Map<string, { write?: (text: string) => boolean }>()

export function chatSteerState(chatId: string): { busy: boolean; injectable: boolean } {
  const current = live.get(chatId)
  return { busy: running.has(chatId), injectable: typeof current?.write === 'function' }
}

export function chatSteer(chatId: string, text: string): { ok: boolean; reason: SteerReason } {
  const current = live.get(chatId)
  const body = text.trim()
  if (!body) return { ok: false, reason: 'queued-unsupported' }
  if (current?.write && current.write(body)) return { ok: true, reason: 'injected' }
  return { ok: false, reason: 'queued-unsupported' }
}

const isFolder = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function attachmentDirs(files: string[] = []): string[] {
  return [...new Set(files.map((f) => (isFolder(f) ? f : path.dirname(f))))]
}

export function withAttachments(text: string, files: string[] = []): string {
  return files.length ? `${text}\n\nAttached files:\n${files.map((f) => `- ${f}`).join('\n')}` : text
}

export async function chatSend(opts: {
  chatId: string
  agent: AgentId
  cwd: string
  text: string
  sessionId?: string
  allowEdits: boolean
  permissionMode?: PermissionMode
  model?: string
  effort?: string
  files?: string[]
  secrets?: string[]
}): Promise<void> {
  running.get(opts.chatId)?.controller.abort()
  const controller = new AbortController()
  running.set(opts.chatId, { controller, agent: opts.agent, cwd: opts.cwd })
  runningChanged()
  live.set(opts.chatId, {})
  let env: Record<string, string> | undefined
  let failed = false
  const hide = (text: string): string => (env ? hideSecrets(text, env) : text)
  try {
    env = opts.secrets?.length ? await chatSecretEnv(opts.secrets) : undefined
    if (controller.signal.aborted) return
    const { code, text } = await runHeadless({
      agent: opts.agent,
      cwd: opts.cwd,
      prompt: withAttachments(opts.text, opts.files),
      allowEdits: opts.allowEdits,
      permissionMode: opts.permissionMode,
      sessionId: opts.sessionId,
      model: opts.model,
      effort: opts.effort,
      addDirs: attachmentDirs([...(opts.files ?? []), ...namedLargeFiles(opts.text)]),
      signal: controller.signal,
      env,
      hide,
      watchId: opts.chatId,
      onEvent: (event) => {
        if (controller.signal.aborted) return
        if (event.t === 'init' && event.commands) rememberCommands(opts.agent, opts.cwd, event.commands)
        emit('chat:event', { chatId: opts.chatId, event })
      }
    })
    failed = code !== 0 && !text.trim()
  } catch (error) {
    if (controller.signal.aborted) return
    failed = true
    emit('chat:event', { chatId: opts.chatId, event: { t: 'error', message: hide((error as Error).message) } })
    emit('chat:event', { chatId: opts.chatId, event: { t: 'done', failed: true } })
  } finally {
    if (running.get(opts.chatId)?.controller === controller) {
      running.delete(opts.chatId)
      live.delete(opts.chatId)
      runningChanged()
      if (!controller.signal.aborted) turnListeners.forEach((listener) => listener(opts.chatId, failed))
    }
  }
}

export function chatStop(chatId: string): void {
  running.get(chatId)?.controller.abort()
  running.delete(chatId)
  live.delete(chatId)
  runningChanged()
}
