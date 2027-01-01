/*
 * This test file verifies agent recognition, terminal screen tracking, activity windows, and status classification.
 * It protects the state detection used to monitor interactive agent sessions.
 *
 * Screens are built like a terminal: lines (with empty ones at the bottom) and the cursor on the last non-empty line, unless given otherwise.
 * A bare question in the model answer, with no options, does not block; the same question higher in the history (already answered) does not block either.
 */

import { describe, expect, it } from 'vitest'
import {
  agentFromArgs,
  agentFromBinary,
  agentFromScreen,
  ActivityWindow,
  classify,
  INTERPRETERS,
  previewLines,
  ScreenTracker,
  SHELLS,
  step,
  type Screen
} from '../src/main/services/detect'

const screen = (text: string, extra: Partial<Screen> = {}): Screen => {
  const lines = text.split('\n')
  const padded = [...lines, ...Array(Math.max(0, 30 - lines.length)).fill('')]
  let cursor = lines.length - 1
  while (cursor > 0 && !lines[cursor].trim()) cursor--
  return { lines: padded, cursor, ...extra }
}

describe('classify — Claude Code', () => {
  it('okno zgody na polecenie to blocked', () => {
    const s = screen(`
⏺ Bash(npm test)
╭──────────────────────────────────────────────╮
│ Bash command                                 │
│   npm test                                   │
│ Do you want to proceed?                      │
│ ❯ 1. Yes                                     │
│   2. Yes, and don't ask again for npm test   │
│   3. No, and tell Claude what to do (esc)    │
╰──────────────────────────────────────────────╯`)
    expect(classify(s, 'claude')).toEqual({ state: 'blocked', rule: 'claude.permission' })
  })

  it('pytanie o edycję pliku to blocked', () => {
    const s = screen(
      ` Do you want to make this edit to App.tsx?\n ❯ 1. Yes\n   2. Yes, allow all edits during this session (shift+tab)\n   3. No, and tell Claude what to do differently (esc)`
    )
    expect(classify(s, 'claude')?.state).toBe('blocked')
  })

  it('spinner z „esc to interrupt” to working', () => {
    const s = screen(
      `⏺ Czytam pliki…\n\n✻ Thinking… (12s · ↑ 1.2k tokens · esc to interrupt)\n\n╭────╮\n│ >  │\n╰────╯\n  ? for shortcuts`
    )
    expect(classify(s, 'claude')).toEqual({ state: 'working', rule: 'claude.interrupt' })
  })

  it('pusty prompt nie jest ani blocked, ani working', () => {
    const s = screen(
      `⏺ Gotowe — testy przechodzą.\n\n╭──────────────╮\n│ >            │\n╰──────────────╯\n  ? for shortcuts`
    )
    expect(classify(s, 'claude')).toBeUndefined()
  })

  it('tekst odpowiedzi z pytaniem bez menu nie blokuje', () => {
    const s = screen(`⏺ Do you want to proceed? Napisz, którą wersję wybierasz:\n  1) szybka\n  2) pełna\n\n│ > │`)
    expect(classify(s, 'claude')).toBeUndefined()
  })

  it('tytuł okna ze spinnerem to working, ✳ to idle', () => {
    expect(classify(screen('x', { title: '⠂ Refaktoryzacja' }), 'claude')?.state).toBe('working')
    expect(classify(screen('x', { title: '✳ Refaktoryzacja' }), 'claude')?.state).toBe('idle')
  })
})

describe('classify — inni agenci', () => {
  it('Codex: zgoda na polecenie i status pracy', () => {
    const blocked = screen(
      `  Would you like to run the following command?\n\n  $ npm install\n\n› 1. Yes, proceed (y)\n  2. Yes, and don't ask again for commands that start with \`npm\` (p)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel`
    )
    expect(classify(blocked, 'codex')?.state).toBe('blocked')
    const working = screen(`• Working (12s • esc to interrupt)\n\n› Ask Codex to do anything`)
    expect(classify(working, 'codex')?.state).toBe('working')
    expect(classify(screen('› Ask Codex to do anything\n\n  100% context left'), 'codex')).toBeUndefined()
  })

  it('Gemini: potwierdzenie narzędzia i ładowanie', () => {
    const blocked = screen(
      `│ ?  Shell npm test\n│ Allow execution of [npm]?\n│ ● 1. Allow once\n│   2. Allow for this session\n│   3. No, suggest changes (esc)`
    )
    expect(classify(blocked, 'gemini')?.state).toBe('blocked')
    expect(classify(screen('⠼ Analyzing the code (esc to cancel, 4s)\n\n> Type your message'), 'gemini')?.state).toBe(
      'working'
    )
    expect(
      classify(screen('✦ Do you want to proceed? I can also refactor.\n\n> Type your message'), 'gemini')
    ).toBeUndefined()
  })

  it('Aider: pytanie (Y)es/(N)o przy kursorze', () => {
    expect(classify(screen("Add file to the chat? (Y)es/(N)o/(D)on't ask again [Yes]: "), 'aider')?.state).toBe(
      'blocked'
    )
    expect(
      classify(screen('Add file to the chat? (Y)es/(N)o [Yes]: y\nApplied edit to app.py\n> '), 'aider')
    ).toBeUndefined()
  })

  it('Goose, Crush, OpenCode, Droid, Cursor', () => {
    expect(
      classify(
        screen('◇ Goose would like to call the above tool, do you allow?\n│ ● Allow\n│ ○ Always Allow\n│ ○ Deny'),
        'goose'
      )?.state
    ).toBe('blocked')
    expect(classify(screen('Searching the codebase...  (Ctrl+C to interrupt)'), 'goose')?.state).toBe('working')
    expect(
      classify(screen('  Permission Required\n  Tool: bash\n  Allow   Allow for Session   Deny'), 'crush')?.state
    ).toBe('blocked')
    expect(classify(screen('△ Permission required\n  Edit src/app.ts'), 'opencode')?.state).toBe('blocked')
    expect(
      classify(screen('> yes, allow\n  no, cancel\nenter to select · ↑↓ to navigate · esc to cancel'), 'droid')?.state
    ).toBe('blocked')
    expect(
      classify(screen('Run this command?\n  npm test\n → Run (once) (y)\n   Skip (esc or n)'), 'cursor')?.state
    ).toBe('blocked')
    expect(
      classify(screen('Allow creation of this file?\n> 1. Yes, allow creation\n  2. No, deny creation'), 'antigravity')
        ?.state
    ).toBe('blocked')
    expect(classify(screen('The rule looks for "Yes, and always allow" on the screen.'), 'antigravity')).toBeUndefined()
    expect(classify(screen('⬢ Generating\n\n ctrl+c to stop'), 'cursor')?.state).toBe('working')
  })
})

describe('classify — wzorce ogólne', () => {
  it('pytanie y/n, hasło i „Press Enter” przy kursorze', () => {
    expect(classify(screen('Proceed with installation? [Y/n] '))?.rule).toBe('generic.yes-no')
    expect(classify(screen('Are you sure you want to continue connecting (yes/no/[fingerprint])? '))?.state).toBe(
      'blocked'
    )
    expect(classify(screen('[sudo] password for jan: '))?.rule).toBe('generic.password')
    expect(classify(screen('Press Enter to continue...'))?.state).toBe('blocked')
  })

  it('stare pytanie nad nowym promptem nie blokuje', () => {
    expect(classify(screen('Proceed? [y/N] y\ninstalled 3 packages\n~/app $ '))).toBeUndefined()
  })
})

describe('step — maszyna stanów', () => {
  const base = { prev: 'working' as const, exited: false, sinceOutput: 0, recentBytes: 500, seen: false, turn: true }

  it('wyjście w ostatnich 1,5 s → working; cisza ≥ 2,5 s → done (niewidziany) albo idle (widziany)', () => {
    expect(step({ ...base, sinceOutput: 200 }).status).toBe('working')
    expect(step({ ...base, sinceOutput: 3000 }).status).toBe('done')
    expect(step({ ...base, sinceOutput: 3000, seen: true }).status).toBe('idle')
  })

  it('okno histerezy trzyma poprzedni stan', () => {
    expect(step({ ...base, sinceOutput: 2000 }).status).toBe('working')
    expect(step({ ...base, prev: 'idle', sinceOutput: 2000 }).status).toBe('idle')
  })

  it('manifest blocked wygrywa z ruchem, exited wygrywa ze wszystkim', () => {
    expect(step({ ...base, verdict: { state: 'blocked', rule: 'x' } })).toEqual({
      status: 'blocked',
      source: 'manifest'
    })
    expect(step({ ...base, exited: true, verdict: { state: 'blocked', rule: 'x' } }).status).toBe('exited')
  })

  it('bez dowodu tury cisza daje idle (np. start powłoki)', () => {
    expect(step({ ...base, prev: 'starting', sinceOutput: 3000, turn: false }).status).toBe('idle')
    expect(step({ ...base, sinceOutput: 3000, turn: false }).status).toBe('idle')
  })

  it('done zostaje done, dopóki użytkownik nie zobaczy', () => {
    expect(step({ ...base, prev: 'done', sinceOutput: 60_000, turn: false }).status).toBe('done')
    expect(step({ ...base, prev: 'done', sinceOutput: 60_000, seen: true }).status).toBe('idle')
  })

  it('drobne odświeżanie przy ekranie „gotowy” nie jest pracą', () => {
    expect(
      step({
        ...base,
        prev: 'idle',
        sinceOutput: 100,
        recentBytes: 300,
        verdict: { state: 'idle', rule: 'claude.title-idle' }
      }).status
    ).toBe('idle')
    expect(
      step({
        ...base,
        prev: 'idle',
        sinceOutput: 100,
        recentBytes: 50_000,
        verdict: { state: 'idle', rule: 'claude.title-idle' }
      }).status
    ).toBe('working')
  })
})

describe('rozpoznanie agenta', () => {
  it('po nazwie procesu', () => {
    expect(agentFromBinary('claude')).toBe('claude')
    expect(agentFromBinary('cursor-agent')).toBe('cursor')
    expect(agentFromBinary('/usr/local/bin/qwen')).toBe('qwen')
    expect(agentFromBinary('codex-aarch64-apple-darwin')).toBe('codex')
    expect(agentFromBinary('C:\\Tools\\Claude.exe')).toBe('claude')
    expect(agentFromBinary('zsh')).toBeUndefined()
    expect(SHELLS.test('-zsh')).toBe(true)
    expect(['/bin/bash', '/usr/bin/zsh', 'bash'].every((name) => SHELLS.test(name))).toBe(true)
    expect(['/bin/bash/claude', '/usr/bin/crash'].some((name) => SHELLS.test(name))).toBe(false)
    expect(INTERPRETERS.test('node')).toBe(true)
    expect(INTERPRETERS.test('2.0.30')).toBe(true)
  })

  it('po linii poleceń interpretera', () => {
    expect(agentFromArgs('node /Users/you/.nvm/versions/node/v22/bin/codex')).toBe('codex')
    expect(agentFromArgs('node /opt/homebrew/lib/node_modules/@google/gemini-cli/dist/index.js')).toBe('gemini')
    expect(agentFromArgs('/Users/you/.local/share/claude/versions/2.0.30')).toBe('claude')
    expect(agentFromArgs('python3 /Users/you/.local/bin/aider --model x')).toBe('aider')
    expect(agentFromArgs('/Users/you/.grok/bin/grok --resume x')).toBe('grok')
    expect(agentFromArgs('C:\\Users\\you\\AppData\\Local\\agy\\bin\\agy.exe')).toBe('antigravity')
    expect(agentFromArgs('node /srv/app/server.js')).toBeUndefined()
  })

  it('po banerze na ekranie', () => {
    expect(agentFromScreen(screen('>_ OpenAI Codex (v0.78.0)\n\n model: gpt-5'))).toBe('codex')
    expect(agentFromScreen(screen('Aider v0.86.1\nMain model: sonnet'))).toBe('aider')
    expect(agentFromScreen(screen('npm run dev'))).toBeUndefined()
  })
})

const written = (t: ScreenTracker, data: string) => new Promise<void>((resolve) => t.term.write(data, resolve))

describe('ScreenTracker — ekran z surowego strumienia', () => {
  it('czyta widoczne linie bez ANSI, tytuł i kursor', async () => {
    const t = new ScreenTracker(60, 10)
    await written(
      t,
      '\x1b]0;✳ Zadanie\x07\x1b[1;32mgotowe\x1b[0m\r\nDo you want to proceed?\r\n\x1b[36m❯ 1. Yes\x1b[0m\r\n  2. No'
    )
    const s = t.screen()
    expect(s.lines.slice(0, 4)).toEqual(['gotowe', 'Do you want to proceed?', '❯ 1. Yes', '  2. No'])
    expect(s.title).toBe('✳ Zadanie')
    expect(s.cursor).toBe(3)
    expect(classify(s, 'claude')?.state).toBe('blocked')
    t.dispose()
  })

  it('tekst skleja zawinięte linie i uwzględnia przewijanie', async () => {
    const t = new ScreenTracker(10, 3)
    await written(t, 'abcdefghijKLM\r\nl2\r\nl3\r\nl4\r\n')
    expect(t.text(10)).toBe('abcdefghijKLM\nl2\nl3\nl4')
    expect(t.text(2)).toBe('l3\nl4')
    t.dispose()
  })

  it('ekran alternatywny (TUI) zastępuje widok', async () => {
    const t = new ScreenTracker(40, 5)
    await written(t, 'shell$ codex\r\n\x1b[?1049h\x1b[H• Working (3s • esc to interrupt)')
    expect(classify(t.screen(), 'codex')?.state).toBe('working')
    await written(t, '\x1b[?1049l')
    expect(t.screen().lines[0]).toBe('shell$ codex')
    t.dispose()
  })
})

describe('ActivityWindow', () => {
  it('sumuje bajty w oknie czasu', () => {
    const w = new ActivityWindow()
    w.add(100, 9_000)
    w.add(50, 11_000)
    expect(w.sum(1500, 11_200)).toBe(50)
    expect(w.sum(3000, 11_200)).toBe(150)
  })
})

describe('pierwsze uruchomienie Claude Code', () => {
  it('wybór motywu czeka na decyzję (blocked)', () => {
    const s = screen(
      ` Let's get started.\n\n Choose the text style that looks best with your terminal\n To change this later, run /theme\n\n     Auto (match terminal)\n ❯ ✔ Dark mode\n     Light mode`
    )
    expect(classify(s, 'claude')).toEqual({ state: 'blocked', rule: 'claude.onboarding' })
  })
})

describe('previewLines', () => {
  it('drops trailing blanks and keeps the end of the screen', () => {
    expect(previewLines(['a', 'b', 'c', '', '  '], 2)).toEqual(['b', 'c'])
  })

  it('cuts long lines and handles an empty screen', () => {
    expect(previewLines(['x'.repeat(10)], 5, 4)).toEqual(['xxxx'])
    expect(previewLines(['', ''])).toEqual([])
  })
})
