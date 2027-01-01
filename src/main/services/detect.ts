/*
 * Detects terminal status and activity from headless terminal output.
 * It parses agent output and reports whether a session is working, waiting, or ready for input.
 * Detects the agent state from what is actually on screen (like the screen manifests of herdr). Every terminal has a hidden
 * twin xterm fed with the same pty data, so the finished screen (bottom lines, OSC title) is read instead of raw ANSI
 * sequences. Manifests are cautious: a false "blocked" is worse than a late one because it bothers the person for no
 * reason. The first matching manifest wins, so blocks come before work. Pattern sources: herdr manifests
 * (github.com/herdrdev/herdr, src/detect/manifests/*.toml), the Codex source (codex-rs/tui approval_overlay.rs,
 * status_indicator_widget.rs), Gemini CLI (ToolConfirmationMessage.tsx, LoadingIndicator.tsx), Aider (io.py confirm_ask),
 * Goose (goose-cli session) and Crush (ui/dialog/permissions.go). The transition function is pure for tests; pty.ts feeds it
 * observations. Output within ACTIVE_MS means working, silence for QUIET_MS means the turn ended, and a hysteresis window
 * keeps short output gaps from flickering the state. hookVerdict turns a state reported by the agent's own hook into a
 * verdict that holds until the person types or 30 minutes pass; withHook lets an approval prompt on screen win over it.
 */
import xtermHeadless from '@xterm/headless'
import type { Terminal as HeadlessTerminal } from '@xterm/headless'
import type { AgentId, TerminalStatus } from '@shared/types'

const { Terminal } = xtermHeadless as unknown as { Terminal: typeof HeadlessTerminal }

export interface Screen {
  lines: string[]
  cursor?: number
  title?: string
}

export type ScreenState = 'blocked' | 'working' | 'idle'

export interface Verdict {
  state: ScreenState
  rule: string
}

type Region = 'bottom' | 'screen' | 'cursor' | 'title'

interface Rule {
  id: string
  state: ScreenState
  region?: Region
  n?: number
  all?: RegExp[]
  any?: RegExp[]
  not?: RegExp[]
}

const BRAILLE = '\\u2800-\\u28FF'

const lowerAscii = (char: string): string => char.toLowerCase()

const MCP_INPUT = /MCP server .* requests your input/i

function requestsMcpInput(text: string): boolean {
  const lower = text.replace(/[A-Z]/g, lowerAscii)
  if (!lower.includes('mcp server ')) return false
  return lower.split(/[\n\r\u2028\u2029]/).some((line) => {
    const start = line.indexOf('mcp server ')
    return start >= 0 && line.indexOf(' requests your input', start + 'mcp server '.length) >= 0
  })
}

export const MANIFESTS: Partial<Record<AgentId, Rule[]>> = {
  claude: [
    {
      id: 'claude.permission',
      state: 'blocked',
      n: 30,
      all: [/\b(do you want to|would you like to)\b[^\n]*\?/i, /^[\s│]*(❯\s*)?1\.\s*yes\b/im]
    },
    { id: 'claude.menu', state: 'blocked', n: 12, all: [/esc to cancel/i, /enter to confirm/i] },
    {
      id: 'claude.select',
      state: 'blocked',
      n: 12,
      all: [/enter to select/i, /(tab\/arrow keys|arrow keys|arrows|↑\/↓|↑↓) to navigate/i, /esc to cancel/i],
      not: [/select model/i]
    },
    {
      id: 'claude.onboarding',
      state: 'blocked',
      n: 30,
      all: [/^\s*❯\s+\S/m],
      any: [
        /choose the text style/i,
        /select login method/i,
        /do you trust the files in this folder/i,
        /press enter to continue/i,
        /security notes/i,
        /yes, proceed/i
      ]
    },
    { id: 'claude.mcp-input', state: 'blocked', n: 20, all: [MCP_INPUT] },
    {
      id: 'claude.connection',
      state: 'blocked',
      n: 20,
      any: [/do you want to allow this connection\?/i, /waiting for permission/i]
    },
    { id: 'claude.interrupt', state: 'working', n: 12, any: [/esc to interrupt/i] },
    { id: 'claude.spinner', state: 'working', n: 12, any: [/^\s*[*·✢✳✶✻✽]\s+\S.*…\s*\(\d+[smh]/m] },
    { id: 'claude.background', state: 'working', n: 8, any: [/Waiting for \d+ background agents? to finish/i] },
    { id: 'claude.title-busy', state: 'working', region: 'title', any: [new RegExp(`^[${BRAILLE}◐◑◒◓]\\s`)] },
    { id: 'claude.title-idle', state: 'idle', region: 'title', any: [/^✳\s/] }
  ],
  codex: [
    {
      id: 'codex.approval',
      state: 'blocked',
      n: 30,
      any: [
        /Would you like to (run the following command|make the following edits|grant these permissions|send input to the existing terminal)\?/i,
        /Do you want to approve network access/i,
        /Allow command\?/i,
        /press enter to confirm or esc to cancel/i,
        /enter to submit (answer|all)/i
      ]
    },
    {
      id: 'codex.trust',
      state: 'blocked',
      n: 25,
      any: [/Do you trust the contents of this directory\?/i, /Trust this folder\?/i]
    },
    { id: 'codex.update', state: 'blocked', n: 25, all: [/Update available!/i, /Press enter to continue/i] },
    { id: 'codex.title-action', state: 'blocked', region: 'title', any: [/Action Required/i] },
    {
      id: 'codex.status',
      state: 'working',
      n: 12,
      any: [/esc to interrupt/i, /\((?:\d+h )?(?:\d+m )?\d+s • [^)]*to interrupt\)/i]
    },
    { id: 'codex.title-busy', state: 'working', region: 'title', any: [new RegExp(`^[${BRAILLE}]`)] }
  ],
  cursor: [
    {
      id: 'cursor.command',
      state: 'blocked',
      n: 25,
      all: [/run this command\?/i],
      any: [/\(y\)/i, /skip \(esc or n\)/i]
    },
    { id: 'cursor.write', state: 'blocked', n: 25, all: [/write to this file\?/i, /proceed \(y\)/i] },
    { id: 'cursor.approval', state: 'blocked', n: 25, any: [/waiting for approval/i] },
    { id: 'cursor.stop', state: 'working', n: 6, any: [/ctrl\+c to stop/i] },
    {
      id: 'cursor.spinner',
      state: 'working',
      n: 8,
      any: [new RegExp(`^\\s*(?:⬡|⬢|[${BRAILLE}]+)\\s+\\p{L}+ing\\b`, 'mu')]
    }
  ],
  gemini: [
    {
      id: 'gemini.confirm',
      state: 'blocked',
      n: 30,
      all: [/(Apply this change\?|Allow execution of\b[^\n]*\?|Do you want to proceed\?)/],
      any: [/Allow once/i, /No, suggest changes/i, /Allow for this session/i]
    },
    { id: 'gemini.waiting', state: 'blocked', n: 10, any: [/Waiting for user confirmation/i] },
    { id: 'gemini.loading', state: 'working', n: 10, any: [/\(esc to cancel, \d/i] }
  ],
  qwen: [
    { id: 'qwen.confirm', state: 'blocked', n: 15, any: [/Waiting for user confirmation/i] },
    {
      id: 'qwen.allow',
      state: 'blocked',
      n: 30,
      all: [/yes, allow once/i],
      any: [/apply this change\?/i, /allow execution of/i, /do you want to proceed\?/i, /shell command execution/i]
    },
    { id: 'qwen.trust', state: 'blocked', n: 20, all: [/do you trust this folder\?/i] },
    { id: 'qwen.loading', state: 'working', n: 10, any: [/·\s*esc to cancel\)/i, /\(esc to cancel, \d/i] },
    { id: 'qwen.title-busy', state: 'working', region: 'title', any: [/^◐/] }
  ],
  opencode: [
    { id: 'opencode.permission', state: 'blocked', n: 25, any: [/△\s*Permission required/i] },
    { id: 'opencode.dialog', state: 'blocked', n: 10, all: [/esc dismiss/i, /enter (confirm|submit|toggle)/i] },
    {
      id: 'opencode.interrupt',
      state: 'working',
      n: 10,
      any: [/esc (again )?to interrupt/i, /ctrl\+c to interrupt/i, /(■|⬝){4,}/]
    }
  ],
  copilot: [
    {
      id: 'copilot.select',
      state: 'blocked',
      n: 15,
      all: [/esc( to)? cancel/i, /enter (to )?(select|confirm|submit|accept)/i]
    },
    {
      id: 'copilot.question',
      state: 'blocked',
      n: 25,
      all: [/\b(do you want to|allow)\b[^\n]*\?/i, /^[\s│]*(❯\s*)?1\.\s*yes\b/im]
    },
    {
      id: 'copilot.busy',
      state: 'working',
      n: 8,
      any: [/esc (again )?(to )?cancel/i, /esc interrupt/i, /Waiting for background agents/i]
    }
  ],
  aider: [
    { id: 'aider.confirm', state: 'blocked', region: 'cursor', any: [/\(Y\)es\/\(N\)o.*\[(Yes|No)\]:\s*$/] },
    { id: 'aider.waiting', state: 'working', n: 3, any: [/Waiting for \S+/] }
  ],
  amp: [
    {
      id: 'amp.approval',
      state: 'blocked',
      n: 25,
      any: [/waiting for approval/i, /run this command\?/i, /allow (editing|creating) file:/i, /confirm tool call/i]
    },
    {
      id: 'amp.approve',
      state: 'blocked',
      n: 25,
      all: [/approve/i],
      any: [/allow all for (this|every) session/i, /deny with feedback/i]
    },
    {
      id: 'amp.status',
      state: 'working',
      n: 8,
      any: [/^\s*╰\s+\S+\s+(thinking|streaming|running tools|waiting)\s+─/im, /esc to cancel/i]
    }
  ],
  droid: [
    {
      id: 'droid.approval',
      state: 'blocked',
      n: 25,
      all: [/enter (to )?select/i, /esc (to )?cancel/i],
      any: [/yes, allow/i, /no, cancel/i]
    },
    { id: 'droid.stop', state: 'working', n: 8, any: [/esc to stop/i] }
  ],
  goose: [
    {
      id: 'goose.tool',
      state: 'blocked',
      n: 25,
      any: [/Goose would like to call the above tool/i, /Do you allow this tool call\?/i]
    },
    { id: 'goose.thinking', state: 'working', n: 6, any: [/\(Ctrl\+C to interrupt\)/i] }
  ],
  crush: [
    {
      id: 'crush.permission',
      state: 'blocked',
      region: 'screen',
      all: [/Permission Required/i],
      any: [/Allow for Session/i, /\bDeny\b/]
    },
    { id: 'crush.busy', state: 'working', n: 6, any: [/press again to cancel/i, /\besc\s+cancel\b/i] }
  ],
  kimi: [
    {
      id: 'kimi.confirm',
      state: 'blocked',
      n: 25,
      all: [/↵ confirm/],
      any: [/run this command\?/i, /write this file\?/i, /apply these edits\?/i]
    },
    {
      id: 'kimi.approval',
      state: 'blocked',
      n: 25,
      all: [/requesting approval/i],
      any: [/approve once/i, /approve for this session/i]
    },
    { id: 'kimi.question', state: 'blocked', n: 12, all: [/↑↓ select/, /esc cancel/i, /↵ (choose|toggle|save)/] },
    {
      id: 'kimi.spinner',
      state: 'working',
      n: 8,
      any: [/^\s*[🌕🌖🌗🌘🌑🌒🌓🌔]/mu, new RegExp(`^\\s*[${BRAILLE}]\\s+(thinking|working|using )`, 'im')]
    }
  ],
  antigravity: [
    {
      id: 'antigravity.approval',
      state: 'blocked',
      n: 30,
      any: [
        /accept this file edit\?/i,
        /allow creation of this file\?/i,
        /yes, accept this change/i,
        /yes, allow creation/i,
        /yes, and always allow\b/i
      ]
    }
  ]
}

export const GENERIC: Rule[] = [
  {
    id: 'generic.yes-no',
    state: 'blocked',
    region: 'cursor',
    any: [/(\((y\/n|yes\/no)\)|\[(y\/n|Y\/n|y\/N|yes\/no)\]|\(yes\/no\/\[fingerprint\]\))\s*[:?]?\s*$/i]
  },
  {
    id: 'generic.continue',
    state: 'blocked',
    region: 'cursor',
    any: [/press (enter|return|any key) to continue\W*$/i]
  },
  { id: 'generic.password', state: 'blocked', region: 'cursor', any: [/\b(password|passphrase)( for [^:]+)?:\s*$/i] }
]

function regionText(screen: Screen, rule: Rule): string {
  const region = rule.region || 'bottom'
  if (region === 'title') return screen.title || ''
  if (region === 'cursor') {
    if (screen.cursor !== undefined && screen.lines[screen.cursor]?.trim()) return screen.lines[screen.cursor]
    const upTo = screen.cursor !== undefined ? screen.lines.slice(0, screen.cursor + 1) : screen.lines
    return [...upTo].toReversed().find((l) => l.trim()) || ''
  }
  const nonEmpty = screen.lines.filter((l) => l.trim())
  return (region === 'screen' ? nonEmpty : nonEmpty.slice(-(rule.n || 15))).join('\n')
}

function matches(rule: Rule, text: string): boolean {
  if (!text) return false
  if (rule.all && !rule.all.every((r) => (r === MCP_INPUT ? requestsMcpInput(text) : r.test(text)))) return false
  if (rule.any && !rule.any.some((r) => r.test(text))) return false
  if (rule.not && rule.not.some((r) => r.test(text))) return false
  return Boolean(rule.all?.length || rule.any?.length)
}

export function classify(screen: Screen, agent?: AgentId): Verdict | undefined {
  const rules = [...((agent && MANIFESTS[agent]) || []), ...GENERIC]
  for (const rule of rules) if (matches(rule, regionText(screen, rule))) return { state: rule.state, rule: rule.id }
  return undefined
}

const BINARIES: Array<[RegExp, AgentId]> = [
  [/^(claude|claude-code)$/, 'claude'],
  [/^codex(-[\w-]+)?$/, 'codex'],
  [/^(cursor-agent|cursor)$/, 'cursor'],
  [/^gemini$/, 'gemini'],
  [/^(opencode|open-code)$/, 'opencode'],
  [/^(copilot|github-copilot)$/, 'copilot'],
  [/^aider$/, 'aider'],
  [/^(amp|amp-local)$/, 'amp'],
  [/^droid$/, 'droid'],
  [/^(qwen|qwen-code)$/, 'qwen'],
  [/^goose$/, 'goose'],
  [/^crush$/, 'crush'],
  [/^(kimi|kimi-code)$/, 'kimi'],
  [/^grok$/, 'grok'],
  [/^agy$/, 'antigravity']
]

export const INTERPRETERS = /^(node|nodejs|bun|deno|python[\d.]*|Python|uv|npx|pnpm|ruby|\d+\.\d+\.\d+.*)$/

export const SHELLS =
  /^(?:-|.*[\\/])?(zsh|bash|sh|fish|dash|ksh|tcsh|csh|nu|pwsh|powershell|powershell\.exe|pwsh\.exe|cmd\.exe|login)$/

export function agentFromBinary(name: string | undefined): AgentId | undefined {
  if (!name) return undefined
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\.(exe|cmd|js|mjs|cjs)$/i, '').toLowerCase()
  return BINARIES.find(([re]) => re.test(base))?.[1]
}

export function agentFromArgs(args: string | undefined): AgentId | undefined {
  if (!args) return undefined
  if (/@anthropic-ai\/claude-code|claude[\\/]versions[\\/]|[\\/]claude(\.exe)?(\s|$)/.test(args)) return 'claude'
  if (/@openai\/codex|[\\/]codex(\.js)?(\s|$)/.test(args)) return 'codex'
  if (/@google\/gemini-cli|[\\/]gemini(\.js)?(\s|$)/.test(args)) return 'gemini'
  if (/@qwen-code\/|[\\/]qwen(\.js)?(\s|$)/.test(args)) return 'qwen'
  if (/opencode-ai|[\\/]opencode(\.js)?(\s|$)/.test(args)) return 'opencode'
  if (/@github\/copilot|[\\/]copilot(\.js)?(\s|$)/.test(args)) return 'copilot'
  if (/@sourcegraph\/amp|@ampcode\/cli|[\\/]amp(\.js)?(\s|$)/.test(args)) return 'amp'
  if (/@charmland\/crush|[\\/]crush(\s|$)/.test(args)) return 'crush'
  if (/@moonshot-ai\/kimi|kimi[-_]cli|[\\/]kimi(\s|$)/.test(args)) return 'kimi'
  if (/[\\/]aider(\s|$)|-m aider\b/.test(args)) return 'aider'
  if (/[\\/]droid(\s|$)/.test(args)) return 'droid'
  if (/[\\/]goose(\s|$)/.test(args)) return 'goose'
  if (/[\\/]cursor-agent(\s|$)/.test(args)) return 'cursor'
  if (/[\\/]grok(\.exe)?(\s|$)/.test(args)) return 'grok'
  if (/[\\/]agy(\.exe)?(\s|$)/.test(args)) return 'antigravity'
  return undefined
}

export function agentFromScreen(screen: Screen): AgentId | undefined {
  const text = screen.lines.join('\n')
  const title = screen.title || ''
  if (/OpenAI Codex/.test(text)) return 'codex'
  if (/Claude Code v\d|Welcome to Claude Code/.test(text)) return 'claude'
  if (/Qwen Code|\bqwen3?-[\w.-]+\b.*context/i.test(text)) return 'qwen'
  if (/\bgemini-\d[\w.-]*\b/.test(text) && /context left|Tips for getting started/i.test(text)) return 'gemini'
  if (/^Aider v\d/m.test(text)) return 'aider'
  if (/goose is ready/.test(text) || title.startsWith('🪿')) return 'goose'
  if (/Charm™/.test(text) && /CRUSH/.test(text)) return 'crush'
  if (/GitHub Copilot CLI|Welcome to GitHub Copilot/i.test(text)) return 'copilot'
  if (/Cursor Agent/.test(text)) return 'cursor'
  if (/ - amp - /.test(title)) return 'amp'
  if (/Welcome to Kimi/i.test(text)) return 'kimi'
  return undefined
}

export const ACTIVE_MS = 1500
export const QUIET_MS = 2500
const REDRAW_NOISE = 2000

export interface StepInput {
  prev: TerminalStatus
  exited: boolean
  verdict?: Verdict
  sinceOutput: number
  recentBytes: number
  seen: boolean
  turn: boolean
}

export interface HookMark {
  state: 'working' | 'blocked' | 'done'
  at: number
}

export const HOOK_TTL_MS = 30 * 60_000

export function hookVerdict(hook: HookMark | undefined, lastInput: number, now: number): Verdict | undefined {
  if (!hook || lastInput > hook.at || now - hook.at > HOOK_TTL_MS) return undefined
  return { state: hook.state === 'done' ? 'idle' : hook.state, rule: 'hook' }
}

export function withHook(screen: Verdict | undefined, hook: Verdict | undefined): Verdict | undefined {
  return screen?.state === 'blocked' ? screen : (hook ?? screen)
}

export function step(input: StepInput): { status: TerminalStatus; source: 'manifest' | 'activity' | 'exit' | 'none' } {
  if (input.exited) return { status: 'exited', source: 'exit' }
  const v = input.verdict
  if (v?.state === 'blocked') return { status: 'blocked', source: 'manifest' }
  if (v?.state === 'working') return { status: 'working', source: 'manifest' }
  const active = input.sinceOutput < ACTIVE_MS && !(v?.state === 'idle' && input.recentBytes < REDRAW_NOISE)
  if (active) return { status: 'working', source: 'activity' }
  if (input.sinceOutput < QUIET_MS) {
    return { status: input.prev === 'blocked' ? 'working' : input.prev, source: v ? 'manifest' : 'activity' }
  }
  const source = v ? 'manifest' : 'activity'
  if (input.seen) return { status: 'idle', source }
  if (input.prev === 'done') return { status: 'done', source }
  if ((input.prev === 'working' || input.prev === 'blocked') && input.turn) return { status: 'done', source }
  return { status: 'idle', source }
}

export function previewLines(lines: string[], count = 14, width = 96): string[] {
  let end = lines.length
  while (end > 0 && !lines[end - 1].trim()) end--
  return lines.slice(Math.max(0, end - count), end).map((line) => line.trimEnd().slice(0, width))
}

export class ScreenTracker {
  readonly term: HeadlessTerminal
  title = ''

  constructor(cols: number, rows: number, scrollback = 3000) {
    this.term = new Terminal({ cols, rows, scrollback, allowProposedApi: true })
    this.term.onTitleChange((t) => (this.title = t))
  }

  write(data: string): void {
    this.term.write(data)
  }

  flush(): Promise<void> {
    return new Promise((resolve) => this.term.write('', resolve))
  }

  resize(cols: number, rows: number): void {
    if (cols > 0 && rows > 0 && (cols !== this.term.cols || rows !== this.term.rows)) this.term.resize(cols, rows)
  }

  screen(): Screen {
    const b = this.term.buffer.active
    const lines: string[] = []
    for (let i = 0; i < this.term.rows; i++) lines.push(b.getLine(b.baseY + i)?.translateToString(true) ?? '')
    return { lines, cursor: b.cursorY, title: this.title }
  }

  text(count = 80): string {
    const b = this.term.buffer.active
    const out: string[] = []
    const start = Math.max(0, b.length - Math.max(count * 2, count + this.term.rows))
    for (let i = start; i < b.length; i++) {
      const line = b.getLine(i)
      if (!line) continue
      const text = line.translateToString(true)
      if (line.isWrapped && out.length) out[out.length - 1] += text
      else out.push(text)
    }
    while (out.length && !out[out.length - 1].trim()) out.pop()
    return out.slice(-count).join('\n')
  }

  dispose(): void {
    this.term.dispose()
  }
}

export class ActivityWindow {
  private buckets = new Map<number, number>()
  add(bytes: number, now = Date.now()): void {
    const key = Math.floor(now / 250)
    this.buckets.set(key, (this.buckets.get(key) || 0) + bytes)
    if (this.buckets.size > 16) for (const k of this.buckets.keys()) if (k < key - 12) this.buckets.delete(k)
  }
  sum(windowMs: number, now = Date.now()): number {
    const from = Math.floor((now - windowMs) / 250)
    let total = 0
    for (const [k, v] of this.buckets) if (k >= from) total += v
    return total
  }
}
