/*
 * Tests of reading the screen of a hidden installer or sign-in. The screens of Claude Code, Codex and Gemini CLI are
 * the ones their programs printed on 2027-01-02, with shortened addresses; the one of Antigravity CLI follows a report
 * of its users, GitHub CLI, Homebrew and PowerShell follow their documented texts.
 */
import { describe, expect, it } from 'vitest'
import { installKeys, readInstallScreen, signInUrl } from '../src/shared/install-screen'

const DOWN = '\x1b[B'
const read = (lines: string[], login = false) => readInstallScreen(lines.join('\n'), login)
const box = (lines: string[]) => ['╭────────╮', ...lines.map((l) => `│ ${l.padEnd(90)}│`), '╰────────╯']

const CLAUDE = [
  'Opening browser to sign in…',
  "If the browser didn't open, visit:",
  'https://claude.ai/oauth/authorize?z-abc',
  'Paste code here if prompted >'
]
const TRUST = [
  'Gemini CLI v0.74.1',
  '1. Create GEMINI.md files to customize your interactions',
  '2. /help for more information',
  ...box([
    'Do you trust the files in this folder?',
    '',
    'Trusting a folder allows Gemini CLI to load its local configurations.',
    '',
    '● 1. Trust folder (home)',
    '  2. Trust parent folder (probe)',
    "  3. Don't trust",
    ''
  ])
]
const AUTH = box([
  '? Get started',
  '',
  '  How would you like to authenticate for this project?',
  '',
  '  ● 1. Sign in with Google',
  '    2. Use Gemini API Key',
  '    3. Vertex AI',
  '',
  '  (Use Enter to select)',
  '',
  '  Terms of Services and Privacy Notice for Gemini CLI',
  '',
  '  https://geminicli.com/docs/resources/tos-privacy/'
])

describe('the sign-in on the screen', () => {
  it('finds the link and the code field of Claude Code', () => {
    const step = read(CLAUDE, true)
    expect(step.url).toBe('https://claude.ai/oauth/authorize?z-abc')
    expect(step.ask).toMatchObject({ kind: 'text', question: 'Paste code here if prompted' })
    expect(installKeys(CLAUDE.join('\n'), step.ask?.key ?? '', { text: ' ab#1\n' })).toEqual(['ab#1', '\r'])
    expect(installKeys(CLAUDE.join('\n'), step.ask?.key ?? '', { text: ' ' })).toBeUndefined()
  })

  it('takes the sign-in page of Codex and not its local server', () => {
    const step = read(
      [
        'Starting local login server on http://localhost:1455.',
        'If your browser did not open, navigate to this URL to authenticate:',
        'https://auth.openai.com/oauth/authorize?response_type=code&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455',
        'On a remote or headless machine? Use `codex login --device-auth` instead.'
      ],
      true
    )
    expect(step.url).toMatch(/^https:\/\/auth\.openai\.com\/.*1455$/)
    expect(step.ask).toBeUndefined()
  })

  it('puts an address printed over several lines together', () => {
    const url = `https://accounts.google.com/o/oauth2/auth?client_id=${'a'.repeat(150)}&state=end`
    const rows = url.match(/.{1,78}/g) ?? []
    expect(signInUrl(['Open this link in the browser:', ...rows.map((r) => ` ${r}`), '', 'word'])).toBe(url)
  })

  it('shows the code of GitHub CLI and opens its page with Enter', () => {
    const screen = [
      '! First copy your one-time code: 7F3A-91BC',
      'Press Enter to open https://github.com/login/device in your browser...'
    ]
    const step = read(screen, true)
    expect(step).toMatchObject({ code: '7F3A-91BC', url: 'https://github.com/login/device', ask: { kind: 'enter' } })
    expect(installKeys(screen.join('\n'), step.ask?.key ?? '', {})).toEqual(['\r'])
  })

  it('does not take the terms page for a sign-in', () => {
    expect(read(AUTH, true).url).toBeUndefined()
  })
})

describe('the questions of an installer', () => {
  it('reads the menus of Gemini CLI and moves from the marked row', () => {
    expect(read(TRUST, true).ask).toMatchObject({
      kind: 'choice',
      question: 'Do you trust the files in this folder?',
      options: ['Trust folder (home)', 'Trust parent folder (probe)', "Don't trust"]
    })
    const { ask } = read([...TRUST, 'Gemini CLI is restarting', ...AUTH], true)
    expect(ask?.question).toBe('How would you like to authenticate for this project?')
    expect(installKeys(AUTH.join('\n'), ask?.key ?? '', { option: 2 })).toEqual([DOWN, DOWN, '\r'])
    expect(installKeys(AUTH.join('\n'), ask?.key ?? '', { option: 9 })).toBeUndefined()
  })

  it('reads a menu without numbers only under a question', () => {
    const rows = ['> HTTPS', '  SSH']
    expect(read(['? What is your preferred protocol?', ...rows]).ask?.options).toEqual(['HTTPS', 'SSH'])
    expect(read(['added 12 packages', '> esbuild@1.0.0 postinstall', '  node install.js']).ask).toBeUndefined()
  })

  it('reads yes or no, the letters of PowerShell, Enter and a password', () => {
    const keys = (line: string, answer: object) => installKeys(line, read([line]).ask?.key ?? '', answer)
    expect(read(['Add it to PATH? (Y/n)']).ask).toMatchObject({ question: 'Add it to PATH?', options: ['yes', 'no'] })
    expect(keys('Add it to PATH? (Y/n)', { option: 1 })).toEqual(['n', '\r'])
    expect(keys('Continue [yes/no]:', { option: 0 })).toEqual(['yes', '\r'])
    const letters = '[Y] Yes  [A] Yes to All  [N] No  [S] Suspend (default is "Y"):'
    expect(read(['Do you want to run it?', letters]).ask).toMatchObject({
      question: 'Do you want to run it?',
      options: ['Yes', 'Yes to All', 'No', 'Suspend']
    })
    expect(read(['Press RETURN/ENTER to continue or any other key to abort:']).ask?.kind).toBe('enter')
    expect(read(['[sudo] password for anna:']).ask?.kind).toBe('secret')
    expect(keys('Password:', { text: ' a b ' })).toEqual([' a b ', '\r'])
  })

  it('sends nothing when another question stands there', () => {
    expect(installKeys('Password:', read(['Continue? (y/n)']).ask?.key ?? '', { option: 0 })).toBeUndefined()
  })
})

describe('the progress', () => {
  it('reads a percentage and a size of the last line', () => {
    expect(read(['######      45.7%']).percent).toBe(45)
    expect(read(['██████▒▒▒  12.0 MB / 48.0 MB']).percent).toBe(25)
    expect(read(['10%', 'Linking…']).percent).toBeUndefined()
    expect(read(['x 250%']).percent).toBeUndefined()
  })
})
