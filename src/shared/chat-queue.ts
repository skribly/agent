/*
 * Pure helpers for the queue of a chat: moving a waiting message up or down, and taking one out to send it now.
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

export function withQueuedFiles(text: string, files: string[]): string {
  return files.length ? `${text}\n\nAttached files:\n${files.map((f) => `- ${f}`).join('\n')}`.trim() : text
}
