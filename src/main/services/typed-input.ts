/*
 * What the app knows about the prompt a person typed into a pane and did not send yet, from the keys that went to the
 * terminal. A text typed by the app itself must not be glued to such a prompt (tracker-replies.ts).
 *
 * - Printable text and pastes count. Enter, Ctrl+C, Ctrl+U in a prompt of one line, or deleting every character ends it.
 * - Whatever the app cannot follow counts as a prompt: an Enter that may only add a line or take an entry of a list
 *   (after "\", "@file" or "/command"), a recalled prompt, a completion, Escape (an interrupted agent may put the last
 *   prompt back), Ctrl+C while the agent works, and a pane the app was attached to after a restart. Being wrong that
 *   way only means that a message waits for a click.
 * - What a terminal answers by itself (focus, mouse, cursor position, colours) is no key. Keys pressed while a dialog of
 *   the agent is on the screen go to the dialog and say nothing about the prompt.
 *   feed says whether there was any key at all.
 * - `at` is the time of the last key, `modeAt` that of the last Shift+Tab, which changes the permission mode of an agent.
 */
export interface TypedState {
  pending: boolean
  at: number
  modeAt: number
}

interface PaneMoment {
  dialog: boolean
  working: boolean
}

const PASTE_START = '\u001b[200~'
const PASTE_END = '\u001b[201~'
const ESC = '\u001b'
const REPORT = new RegExp(
  `^${ESC}(?:\\[(?:[IO]|<[\\d;]*[Mm]|M[\\s\\S]{3}|\\d+;\\d+R|\\??[\\d;]*n|[?>=][\\d;]*(?:c|u|\\$y)|[56]~)|\\][^\\u0007${ESC}]*(?:\\u0007|${ESC}\\\\)|P[^${ESC}]*${ESC}\\\\)`,
  'u'
)
const KEY = new RegExp(`^${ESC}(?:\\[[\\d;:?]*[ -/]*[@-~]|O[ -~]|[^\\[O])`, 'u')
const MODE_KEY = `${ESC}[Z`
const NEW_LINE = new Set([`${ESC}\r`, `${ESC}\n`])
const LEFTWARDS = new Set([`${ESC}[D`, `${ESC}OD`, `${ESC}[H`, `${ESC}OH`, `${ESC}[1~`, `${ESC}[3~`, `${ESC}b`])
const QUIET_CONTROLS = new Set(['\u000c', '\u000f', '\u0014'])
const EDIT_CONTROLS = new Set(['\u0001', '\u0002', '\u0004', '\u000b', '\u0017'])

export class TypedInput implements TypedState {
  pending: boolean
  at = 0
  modeAt = 0
  private text = ''
  private exact: boolean
  private choosing = false
  private searching = false
  private pasting = false

  constructor(unknown = false) {
    this.pending = unknown
    this.exact = !unknown
  }

  feed(data: string, moment: PaneMoment, now = Date.now()): boolean {
    let rest = data
    let keys = false
    while (rest) {
      if (this.pasting) {
        const end = rest.indexOf(PASTE_END)
        const pasted = end < 0 ? rest : rest.slice(0, end)
        if (pasted && !moment.dialog) this.add(pasted)
        keys = true
        this.at = now
        if (end < 0) return keys
        this.pasting = false
        rest = rest.slice(end + PASTE_END.length)
        continue
      }
      if (rest.startsWith(PASTE_START)) {
        this.pasting = true
        rest = rest.slice(PASTE_START.length)
        continue
      }
      const report = REPORT.exec(rest)?.[0]
      if (report) {
        rest = rest.slice(report.length)
        continue
      }
      const key = rest.startsWith(ESC) ? (KEY.exec(rest)?.[0] ?? rest) : String.fromCodePoint(rest.codePointAt(0) ?? 0)
      rest = rest.slice(key.length)
      keys = true
      if (key === MODE_KEY) this.modeAt = now
      if (moment.dialog) continue
      this.at = now
      this.press(key, moment)
    }
    return keys
  }

  private press(key: string, moment: PaneMoment): void {
    if (key === MODE_KEY || QUIET_CONTROLS.has(key)) return
    if (key === '\r') return this.enter()
    if (key === '\n' || NEW_LINE.has(key)) return this.add('\n')
    if (key === '\u0003') {
      if (moment.working) return
      if (this.choosing) this.choosing = this.searching = false
      else this.clear()
      return
    }
    if (key === '\u0015') {
      if (this.exact && !this.text.includes('\n')) this.clear()
      return
    }
    if (key === '\u007f' || key === '\b') return this.erase()
    if (LEFTWARDS.has(key) || EDIT_CONTROLS.has(key)) {
      this.exact = false
      return
    }
    if (key < ' ' || key.startsWith(ESC)) {
      this.pending = true
      this.exact = false
      this.choosing = true
      if (key === '\u0012') this.searching = true
      return
    }
    this.add(key)
  }

  private add(text: string): void {
    if (!this.pending) {
      this.text = ''
      this.exact = true
    }
    this.text += text
    this.pending = true
    if (!this.searching) this.choosing = false
  }

  private erase(): void {
    if (!this.pending || !this.exact) return
    this.text = [...this.text].slice(0, -1).join('')
    if (!this.text) this.clear()
  }

  private enter(): void {
    const only = this.exact ? /\\$|(?:^|\s)@\S*$|^\/\S*$/u.test(this.text) : /[\\@]|^\//u.test(this.text)
    if (this.pending && (this.choosing || only)) {
      this.choosing = this.searching = false
      this.text = this.exact ? `${this.text}\n` : '\n'
      return
    }
    this.clear()
  }

  private clear(): void {
    this.pending = this.choosing = this.searching = false
    this.text = ''
    this.exact = true
  }
}
