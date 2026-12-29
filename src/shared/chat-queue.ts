/*
 * Pure helpers for the queue of a chat: moving a waiting message up or down, taking one out to send it now, and putting
 * back one that was taken out to be edited, right after the messages that waited before it and still wait.
 */

export function moveQueued<T>(queue: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta
  if (index < 0 || index >= queue.length || to < 0 || to >= queue.length) return queue
  const next = queue.slice()
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

export function takeQueuedAt<T>(queue: T[], index: number): { item: T | undefined; rest: T[] } {
  if (index < 0 || index >= queue.length) return { item: undefined, rest: queue }
  return { item: queue[index], rest: queue.filter((_, i) => i !== index) }
}

export function returnQueued<T>(queue: T[], item: T, ahead: readonly T[]): T[] {
  const at = queue.findLastIndex((waiting) => ahead.includes(waiting)) + 1
  return [...queue.slice(0, at), item, ...queue.slice(at)]
}

export function withQueuedFiles(text: string, files: string[]): string {
  return files.length ? `${text}\n\nAttached files:\n${files.map((f) => `- ${f}`).join('\n')}`.trim() : text
}
