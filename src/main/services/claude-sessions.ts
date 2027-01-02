/*
 * What the claude command itself offers other programs about its sessions, used by the agent panel. Only documented
 * commands run here (code.claude.com/docs: agent-view, claude-code-on-the-web); no sign-in token is read and no address
 * of Anthropic is called by the app.
 *
 * - claudeLive: `claude agents --json`, the sessions with a running process, so the list can say that a chat is open in
 *   Claude Code right now. It needs the person's consent for the history of Claude Code. An older claude without the
 *   command, or any other failure, gives no marks.
 * - cloudSend: `claude -p --cloud <id> --output-format json` queues one message into an existing cloud chat. The text goes
 *   through standard input, so it is in no process list. The command does not wait for an answer.
 * - chatPicker: a terminal with the agent's own list of chats, for what the app cannot list: `claude --teleport` for the
 *   cloud chats (it makes a local copy) and `cursor-agent ls` for Cursor.
 */
import { CLOUD_TEXT_MAX, isCloudId } from '@shared/cloud-chats'
import { isSessionId } from '@shared/history'
import type { ClaudeLive, ClaudeLiveStatus, CloudSendResult, TerminalInfo } from '@shared/types'
import { run } from '../env'
import { resolveAgent } from './agents'
import { getHistoryConsent } from './history-consent'
import { guard } from './network'
import { getProject } from './projects'
import { createTerminal } from './pty'

const claudeBin = (): string | undefined => resolveAgent('claude')

const STATUSES: readonly ClaudeLiveStatus[] = ['busy', 'waiting', 'idle']

export function parseLive(stdout: string): ClaudeLive {
  const live: ClaudeLive = {}
  try {
    const list: unknown = JSON.parse(stdout)
    if (!Array.isArray(list)) return live
    for (const item of list as Array<{ sessionId?: unknown; status?: unknown; pid?: unknown } | null>) {
      const status = STATUSES.find((s) => s === item?.status)
      if (item && status && isSessionId(item.sessionId)) live[item.sessionId] = status
    }
  } catch {}
  return live
}

export async function claudeLive(): Promise<ClaudeLive> {
  const bin = getHistoryConsent().claude === true ? claudeBin() : undefined
  if (!bin) return {}
  const result = await run(bin, ['agents', '--json'], { timeout: 15_000 })
  return result.code === 0 ? parseLive(result.stdout) : {}
}

const firstLine = (text: string): string =>
  text
    .split('\n')
    .find((l) => l.trim())
    ?.trim()
    .slice(0, 300) || ''

export function parseCloudSend(code: number, stdout: string, stderr: string): CloudSendResult {
  try {
    const answer = JSON.parse(stdout) as { ok?: unknown; error?: unknown } | null
    if (answer?.ok === true) return { ok: true }
    if (answer && typeof answer.error === 'string') return { ok: false, error: firstLine(answer.error) }
  } catch {}
  return { ok: false, error: firstLine(stderr) || firstLine(stdout) || `claude: ${code}` }
}

export async function cloudSend(id: unknown, text: unknown): Promise<CloudSendResult> {
  if (!isCloudId(id)) throw new Error('To nie jest link ani identyfikator czatu Claude Code.')
  if (typeof text !== 'string' || !text.trim()) throw new Error('Wpisz wiadomość.')
  if (text.length > CLOUD_TEXT_MAX) throw new Error('Ta wiadomość jest za długa.')
  guard('cloud-chats')
  const bin = claudeBin()
  if (!bin) throw new Error('Nie znaleziono polecenia claude. Zainstaluj Claude Code w widoku Agenci.')
  const args = ['-p', '--cloud', id, '--output-format', 'json']
  const result = await run(bin, args, { input: text, timeout: 90_000 })
  return parseCloudSend(result.code, result.stdout, result.stderr)
}

export async function chatPicker(agent: unknown, projectId: unknown, id?: unknown): Promise<TerminalInfo> {
  if (typeof projectId !== 'string') throw new Error('Wybierz najpierw projekt.')
  const project = getProject(projectId)
  const where = { cwd: project.path, projectId: project.id }
  if (agent === 'cursor') return createTerminal({ kind: 'cursor', ...where }, { args: ['ls'] })
  if (agent !== 'claude') throw new Error('Ten agent nie ma listy czatów w terminalu.')
  if (id !== undefined && !isCloudId(id)) throw new Error('To nie jest link ani identyfikator czatu Claude Code.')
  return createTerminal({ kind: 'claude', ...where }, { args: ['--teleport', ...(id ? [id as string] : [])] })
}
