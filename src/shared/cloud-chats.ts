/*
 * The chats of Claude Code on the web that the person added to the agent panel: how a link or an id is read, the address
 * of a chat, and the saved list. Pure, so it is tested without Electron.
 *
 * Claude Code gives other programs no list of cloud chats and no way to read one, so the list holds only what the person
 * added: the id, a name of their own and the time of the last message sent from here. Only an id of the documented form
 * (session_… or cse_…) is accepted, so it can never carry an option or a shell character to a command line.
 */
export interface CloudChat {
  id: string
  name: string
  sentAt?: number
}

export const CLOUD_LIST_URL = 'https://claude.ai/code'
export const CLOUD_CHATS_MAX = 50
export const CLOUD_TEXT_MAX = 20_000
const NAME_MAX = 80

const CLOUD_ID = /^(?:session|cse)_[A-Za-z0-9]{8,64}$/

export const isCloudId = (value: unknown): value is string => typeof value === 'string' && CLOUD_ID.test(value)

export function parseCloudRef(input: string): string | undefined {
  const text = input.trim()
  if (isCloudId(text)) return text
  const found = /^(?:https:\/\/)?claude\.ai\/code\/([^/?#]+)\/?(?:[?#].*)?$/.exec(text)?.[1]
  return isCloudId(found) ? found : undefined
}

export const cloudUrl = (id: string): string => `${CLOUD_LIST_URL}/${id}`

export const cloudName = (chat: CloudChat): string => chat.name || `Claude Code · ${chat.id.slice(-6)}`

export function readCloudChats(raw: string | null): CloudChat[] {
  let list: unknown
  try {
    list = JSON.parse(raw || '[]')
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const out: CloudChat[] = []
  for (const item of list as Partial<CloudChat>[]) {
    if (!isCloudId(item?.id) || out.some((c) => c.id === item.id)) continue
    out.push({
      id: item.id,
      name: typeof item.name === 'string' ? item.name.slice(0, NAME_MAX) : '',
      ...(typeof item.sentAt === 'number' ? { sentAt: item.sentAt } : {})
    })
  }
  return out.slice(0, CLOUD_CHATS_MAX)
}

export function addCloudChat(list: readonly CloudChat[], id: string, name: string): CloudChat[] {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
  const old = list.find((c) => c.id === id)
  return [{ ...old, id, name: clean || old?.name || '' }, ...list.filter((c) => c.id !== id)].slice(0, CLOUD_CHATS_MAX)
}

export const markSent = (list: readonly CloudChat[], id: string, sentAt: number): CloudChat[] =>
  list.map((c) => (c.id === id ? Object.assign({}, c, { sentAt }) : c))
