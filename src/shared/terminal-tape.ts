/*
 * The recent output of a terminal together with the sizes it was printed at, and the replay of it into a new view.
 *
 * Programs move the cursor by the width they know, so output replayed into a terminal of another width lands on the
 * wrong rows: a shell that redraws its prompt after a resize then paints over the lines above it. The tape cuts the
 * output at every size change, and replayTape gives the new view the same sizes in the same order. Only the last
 * TAPE_LIMIT characters are kept, in at most TAPE_PARTS parts: beyond that the two oldest parts become one, so a
 * window dragged for a long time does not make the replay slow.
 */

export interface TapePart {
  cols: number
  rows: number
  data: string
}

export interface TapeTarget {
  resize(cols: number, rows: number): void
  write(data: string, done: () => void): void
}

export const TAPE_LIMIT = 400_000
export const TAPE_PARTS = 200

export class TerminalTape {
  private list: TapePart[]

  constructor(cols: number, rows: number) {
    this.list = [{ cols, rows, data: '' }]
  }

  write(data: string): void {
    this.list[this.list.length - 1].data += data
    let over = this.length - TAPE_LIMIT
    while (over > 0) {
      const first = this.list[0]
      const cut = Math.min(over, first.data.length)
      first.data = first.data.slice(cut)
      over -= cut
      if (!first.data && this.list.length > 1) this.list.shift()
    }
  }

  resize(cols: number, rows: number): void {
    const last = this.list[this.list.length - 1]
    if (last.cols === cols && last.rows === rows) return
    if (last.data) this.list.push({ cols, rows, data: '' })
    else Object.assign(last, { cols, rows })
    if (this.list.length > TAPE_PARTS) {
      const [oldest] = this.list.splice(0, 1)
      this.list[0].data = oldest.data + this.list[0].data
    }
  }

  get length(): number {
    return this.list.reduce((sum, part) => sum + part.data.length, 0)
  }

  tail(count: number): string {
    return count > 0
      ? this.list
          .map((part) => part.data)
          .join('')
          .slice(-count)
      : ''
  }

  parts(): TapePart[] {
    return this.list.map((part) => ({ ...part }))
  }
}

export async function replayTape(target: TapeTarget, parts: TapePart[], live: () => boolean): Promise<void> {
  const [part, ...rest] = parts
  if (!part || !live()) return
  target.resize(part.cols, part.rows)
  await new Promise<void>((resolve) => target.write(part.data, resolve))
  await replayTape(target, rest, live)
}
