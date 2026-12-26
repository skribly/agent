/*
 * Tests of the terminal tape: the output of a pane is replayed into a new view at the sizes it was printed at. The
 * recorded bytes are those of bash 3.2 with a prompt of 97 characters in a pane of 120, then 70 and again 120 columns:
 * replayed as one text in a terminal of 80 columns they lose the answer of the command, as a session brought back from
 * its own window did.
 */
import { Terminal } from '@xterm/headless'
import { describe, expect, it } from 'vitest'
import { replayTape, TAPE_LIMIT, TAPE_PARTS, TerminalTape, type TapeTarget } from '../src/shared/terminal-tape'

const HOST = 'sjc22-bm209-d9be23e8-62a6-40fd-8750-cbfb3f249ffb-02F05161EA1E:skribly-e2e-window-jVFF4F runner$ '

const lines = (term: Terminal): string[] => {
  const buffer = term.buffer.active
  const out: string[] = []
  for (let i = 0; i < buffer.length; i++) {
    const line = buffer.getLine(i)
    const text = line?.translateToString(true) ?? ''
    if (line?.isWrapped && out.length) out[out.length - 1] += text
    else out.push(text)
  }
  return out.map((text) => text.trimEnd()).filter(Boolean)
}

const terminal = (): Terminal => new Terminal({ cols: 80, rows: 24, allowProposedApi: true })

const recorded = (): TerminalTape => {
  const narrow = `${HOST.slice(0, 70)}${HOST.slice(70, 71)}\r${HOST.slice(70)}`
  const tape = new TerminalTape(120, 32)
  tape.write(HOST)
  tape.resize(70, 32)
  tape.write(`\r\u001b[K${narrow}`)
  tape.write('echo from-$((40+2))-window\r\nfrom-42-window\r\n')
  tape.write(narrow)
  return tape
}

const REDRAWN = `\r\u001b[K\u001b[A${HOST}`

const write = (term: Terminal, data: string): Promise<void> => new Promise((resolve) => term.write(data, resolve))

describe('the terminal tape', () => {
  it('cuts the output at a size change and skips a size nothing was printed at', () => {
    const tape = new TerminalTape(120, 32)
    tape.write('a')
    tape.resize(120, 32)
    tape.write('b')
    tape.resize(90, 32)
    tape.resize(70, 30)
    tape.write('c')
    expect(tape.parts()).toEqual([
      { cols: 120, rows: 32, data: 'ab' },
      { cols: 70, rows: 30, data: 'c' }
    ])
    expect(tape.length).toBe(3)
    expect(tape.tail(2)).toBe('bc')
    expect(tape.tail(0)).toBe('')
    expect(tape.tail(-4)).toBe('')
  })

  it('keeps the last characters and drops the parts that are gone', () => {
    const tape = new TerminalTape(120, 32)
    tape.write('old')
    tape.resize(70, 32)
    tape.write('x'.repeat(TAPE_LIMIT - 1))
    expect(tape.parts().map((part) => part.data.length)).toEqual([1, TAPE_LIMIT - 1])
    tape.write('yz')
    expect(tape.length).toBe(TAPE_LIMIT)
    expect(tape.parts()).toHaveLength(1)
    expect(tape.tail(3)).toBe('xyz')
  })

  it('joins the oldest parts when the size changes many times', () => {
    const tape = new TerminalTape(20, 32)
    const text = Array.from({ length: TAPE_PARTS + 50 }, (_, i) => String(i % 10)).join('')
    for (const [i, c] of [...text].entries()) {
      tape.resize(20 + i, 32)
      tape.write(c)
    }
    expect(tape.parts()).toHaveLength(TAPE_PARTS)
    expect(tape.tail(TAPE_LIMIT)).toBe(text)
    expect(tape.parts().at(-1)).toEqual({ cols: 20 + text.length - 1, rows: 32, data: text.at(-1) })
  })
})

describe('replayTape', () => {
  it('shows the screen of the view the output was printed in, also after the redraw of the next size', async () => {
    const term = terminal()
    await replayTape(term, recorded().parts(), () => true)
    expect([term.cols, term.rows]).toEqual([70, 32])
    expect(lines(term).slice(-2)).toEqual(['from-42-window', HOST.trimEnd()])
    term.resize(120, 32)
    await write(term, REDRAWN)
    expect(lines(term).slice(-2)).toEqual(['from-42-window', HOST.trimEnd()])
  })

  it('is needed: the same output as one text in a terminal of 80 columns loses the answer', async () => {
    const term = terminal()
    await write(term, recorded().tail(TAPE_LIMIT))
    term.resize(120, 32)
    await write(term, REDRAWN)
    expect(lines(term)).not.toContain('from-42-window')
  })

  it('stops when the view is gone', async () => {
    const seen: string[] = []
    const target: TapeTarget = {
      resize: () => undefined,
      write: (data, done) => {
        seen.push(data)
        done()
      }
    }
    const parts = [1, 2, 3].map((n) => ({ cols: 80, rows: 24, data: String(n) }))
    await replayTape(target, parts, () => seen.length < 2)
    expect(seen).toEqual(['1', '2'])
    await replayTape(target, [], () => true)
    expect(seen).toHaveLength(2)
  })
})
