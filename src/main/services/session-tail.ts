/*
 * Reads what was added to a session file of an agent since the last read. Only whole lines are given; a line that is
 * still being written waits for the next read. A read takes at most MAX_BYTES from the end of the file, so the first
 * look at a long session, and a burst of output, stay cheap; a file that became shorter is read from its start.
 */
import fs from 'node:fs/promises'

export const MAX_BYTES = 1024 * 1024

export interface SessionTail {
  file: string
  offset: number
}

export async function readTail(tail: SessionTail, limit = MAX_BYTES): Promise<string[]> {
  const handle = await fs.open(tail.file, 'r')
  try {
    const { size } = await handle.stat()
    if (size < tail.offset) tail.offset = 0
    const from = Math.max(tail.offset, size - limit)
    const buffer = Buffer.alloc(size - from)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, from)
    const read = buffer.subarray(0, bytesRead)
    const end = read.lastIndexOf(10)
    if (end < 0) return []
    const start = from > tail.offset ? read.indexOf(10) + 1 : 0
    tail.offset = from + end + 1
    return start > end ? [] : read.toString('utf8', start, end).split('\n')
  } finally {
    await handle.close()
  }
}
