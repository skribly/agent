/*
 * Supports editing queued chat messages (with their attachments) inside the
 * composer while preserving original queue position and allowing clean cancel.
 */

export interface QueuedAttachment {
  id: string
  name: string
  path: string
}

export interface QueuedMessage {
  id: string
  text: string
  attachments: readonly QueuedAttachment[]
  createdAt: number
  updatedAt?: number
}

export interface QueuedEditDraft {
  messageId: string
  text: string
  attachments: QueuedAttachment[]
}

function cloneAttachments(attachments: readonly QueuedAttachment[]): QueuedAttachment[] {
  const out: QueuedAttachment[] = []
  for (const att of attachments) {
    out.push({ id: att.id, name: att.name, path: att.path })
  }
  return out
}

export function beginQueuedMessageEdit(
  queue: readonly QueuedMessage[],
  messageId: string
): QueuedEditDraft | undefined {
  const target = queue.find((item) => item.id === messageId)
  if (!target) return undefined
  return {
    messageId: target.id,
    text: target.text,
    attachments: cloneAttachments(target.attachments)
  }
}

export function applyQueuedMessageEdit(
  queue: readonly QueuedMessage[],
  draft: QueuedEditDraft,
  now = Date.now()
): QueuedMessage[] {
  const cleanText = draft.text.trim()
  if (!cleanText && draft.attachments.length === 0) {
    return queue.filter((item) => item.id !== draft.messageId)
  }

  const next: QueuedMessage[] = []
  for (const item of queue) {
    if (item.id === draft.messageId) {
      next.push({
        ...item,
        text: cleanText,
        attachments: cloneAttachments(draft.attachments),
        updatedAt: now
      })
    } else {
      next.push(item)
    }
  }
  return next
}
