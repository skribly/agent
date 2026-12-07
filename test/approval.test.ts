/*
 * Tests the approval parser and the guard of the answer: the question, the command and the choices are read from
 * realistic screens of Claude Code, Codex, Gemini CLI and Aider, nothing is returned for a screen that is not clearly an
 * approval, the fingerprint tells one question from another (and ignores the cursor), an answer is allowed only while the
 * same question is still on the screen, and the "next pane waiting for a decision" order wraps around. A "Yes, …" label
 * with unknown words is never a plain yes, two commands that differ only past the display limit get different
 * fingerprints, and a notification offers answers only for a whole command and never "do not ask again".
 */
import { describe, expect, it } from 'vitest'
import { approvalBody, guardAnswer, nextWaiting, notificationOptions, parseApproval } from '../src/shared/approval'
import { classify, ScreenTracker } from '../src/main/services/detect'
import { must } from './helpers/must'
import {
  AIDER_ADD,
  CLAUDE_ANSWERED,
  CLAUDE_BASH,
  CLAUDE_BASH_MOVED_CURSOR,
  CLAUDE_EDIT,
  CLAUDE_OTHER_COMMAND,
  CLAUDE_STATUSLINE,
  CLAUDE_TRUST,
  CLAUDE_WORKING,
  CODEX_COMMAND,
  CODEX_EDITS,
  GEMINI_SHELL,
  NOT_NUMBERED_FROM_ONE,
  NO_REFUSAL,
  QUESTION_WITHOUT_MENU,
  CLAUDE_SUBAGENT_BASH,
  CLAUDE_SUBAGENT_NAMED,
  CLAUDE_SUBAGENT_IN_QUESTION
} from './fixtures/approval/screens'

const lines = (screen: string) => screen.split('\n')
const kinds = (screen: string, agent: Parameters<typeof parseApproval>[1]) =>
  must(parseApproval(lines(screen), agent)).options.map((o) => [o.kind, o.keys])

describe('Claude Code', () => {
  it('reads the question, the command and the three choices of a command approval', () => {
    const a = must(parseApproval(lines(CLAUDE_BASH), 'claude'))
    expect(a.question).toBe('Do you want to proceed?')
    expect(a.command).toBe('npm run build\nBuild the project')
    expect(a.options.map((o) => [o.kind, o.keys])).toEqual([
      ['yes', '1'],
      ['always', '2'],
      ['no', '3']
    ])
    expect(a.options[1].label).toContain("don't ask again")
  })

  it('reads the subagent name from a Task line above the menu', () => {
    const a = must(parseApproval(lines(CLAUDE_SUBAGENT_BASH), 'claude'))
    expect(a.subagent).toBe('Explore')
    expect(a.question).toBe('Do you want to proceed?')
    expect(a.command).toBe('git status\nShow the working tree')
    expect(a.options.map((o) => o.kind)).toEqual(['yes', 'always', 'no'])
  })
  it('reads a "Task: name" header and a name mentioned in the question', () => {
    expect(must(parseApproval(lines(CLAUDE_SUBAGENT_NAMED), 'claude')).subagent).toBe('Reviewer')
    expect(must(parseApproval(lines(CLAUDE_SUBAGENT_IN_QUESTION), 'claude')).subagent).toBe('Explore')
  })
  it('leaves an ordinary approval without a subagent name', () => {
    expect(must(parseApproval(lines(CLAUDE_BASH), 'claude')).subagent).toBeUndefined()
  })

  it('reads a file edit with the path as the command', () => {
    const a = must(parseApproval(lines(CLAUDE_EDIT), 'claude'))
    expect(a.question).toBe('Do you want to make this edit to list.ts?')
    expect(a.command).toBe('src/store/list.ts')
    expect(kinds(CLAUDE_EDIT, 'claude')).toEqual([
      ['yes', '1'],
      ['always', '2'],
      ['no', '3']
    ])
  })
  it('still reads the menu with a status line under it', () => {
    expect(parseApproval(lines(CLAUDE_STATUSLINE), 'claude')?.question).toBe('Do you want to proceed?')
  })
  it('returns nothing for a menu that has been answered and scrolled up', () => {
    expect(parseApproval(lines(CLAUDE_ANSWERED), 'claude')).toBeUndefined()
  })
  it('returns nothing for a trust dialog, a working screen and a bare question', () => {
    expect(parseApproval(lines(CLAUDE_TRUST), 'claude')).toBeUndefined()
    expect(parseApproval(lines(CLAUDE_WORKING), 'claude')).toBeUndefined()
    expect(parseApproval(lines(QUESTION_WITHOUT_MENU), 'claude')).toBeUndefined()
  })
})

describe('other agents', () => {
  it('reads a Codex command approval with the command and the digits', () => {
    const a = must(parseApproval(lines(CODEX_COMMAND), 'codex'))
    expect(a.question).toBe('Would you like to run the following command?')
    expect(a.command).toBe('npm install --save-dev vitest')
    expect(a.options.map((o) => [o.kind, o.keys])).toEqual([
      ['yes', '1'],
      ['always', '2'],
      ['no', '3']
    ])
  })
  it('reads a Codex edit approval', () => {
    const a = must(parseApproval(lines(CODEX_EDITS), 'codex'))
    expect(a.question).toBe('Would you like to make the following edits?')
    expect(a.command).toBeUndefined()
  })
  it('reads a Gemini shell approval', () => {
    const a = must(parseApproval(lines(GEMINI_SHELL), 'gemini'))
    expect(a.question).toBe("Allow execution of: 'git status'?")
    expect(a.options.map((o) => o.kind)).toEqual(['yes', 'always', 'no'])
  })
  it('reads the Aider prompt with the keys that include Enter', () => {
    const a = must(parseApproval(lines(AIDER_ADD), 'aider'))
    expect(a.question).toBe('Add src/utils/price.ts to the chat?')
    expect(a.options.map((o) => [o.kind, o.keys])).toEqual([
      ['yes', 'y\r'],
      ['always', 'd\r'],
      ['no', 'n\r']
    ])
  })
  it('returns nothing without an agent or for an agent it does not know', () => {
    expect(parseApproval(lines(CLAUDE_BASH), undefined)).toBeUndefined()
    expect(parseApproval(lines(CLAUDE_BASH), 'cursor')).toBeUndefined()
  })
  it('does not read the screen of one agent as another agent protocol', () => {
    expect(parseApproval(lines(CODEX_COMMAND), 'aider')).toBeUndefined()
  })
})

describe('caution', () => {
  it('returns nothing when there is no way to say no', () => {
    expect(parseApproval(lines(NO_REFUSAL), 'claude')).toBeUndefined()
  })
  it('returns nothing when the list does not start at one', () => {
    expect(parseApproval(lines(NOT_NUMBERED_FROM_ONE), 'claude')).toBeUndefined()
  })
  it('returns nothing for an empty screen', () => {
    expect(parseApproval([], 'claude')).toBeUndefined()
    expect(parseApproval(['', '   '], 'codex')).toBeUndefined()
  })
})

describe('fingerprint and guard', () => {
  const first = must(parseApproval(lines(CLAUDE_BASH), 'claude'))
  it('is the same while only the cursor moves', () => {
    expect(must(parseApproval(lines(CLAUDE_BASH_MOVED_CURSOR), 'claude')).fingerprint).toBe(first.fingerprint)
  })
  it('changes with the command and with the agent', () => {
    expect(must(parseApproval(lines(CLAUDE_OTHER_COMMAND), 'claude')).fingerprint).not.toBe(first.fingerprint)
    expect(must(parseApproval(lines(CLAUDE_BASH), 'copilot')).fingerprint).not.toBe(first.fingerprint)
  })
  it('lets an answer through only for the same question', () => {
    expect(guardAnswer(first, first.fingerprint, 'always')).toEqual({ ok: true, keys: '2' })
    expect(guardAnswer(first, first.fingerprint, 'no')).toEqual({ ok: true, keys: '3' })
  })
  it('says already answered when the question is gone or is another one', () => {
    expect(guardAnswer(undefined, first.fingerprint, 'yes')).toEqual({ ok: false, reason: 'already-answered' })
    const other = must(parseApproval(lines(CLAUDE_OTHER_COMMAND), 'claude'))
    expect(guardAnswer(other, first.fingerprint, 'yes')).toEqual({ ok: false, reason: 'already-answered' })
  })
  it('refuses a choice the question does not offer', () => {
    const aider = must(parseApproval(['Run shell command? (Y)es/(N)o [Yes]:'], 'aider'))
    expect(guardAnswer(aider, aider.fingerprint, 'always')).toEqual({ ok: false, reason: 'no-option' })
  })
})

describe('nextWaiting', () => {
  const panes = [
    { id: 'a', status: 'working' },
    { id: 'b', status: 'blocked' },
    { id: 'c', status: 'done' },
    { id: 'd', status: 'blocked' }
  ]
  it('starts at the first pane waiting for a decision', () => {
    expect(nextWaiting(panes, undefined)?.id).toBe('b')
    expect(nextWaiting(panes, 'a')?.id).toBe('b')
  })
  it('moves on from the focused pane and wraps around', () => {
    expect(nextWaiting(panes, 'b')?.id).toBe('d')
    expect(nextWaiting(panes, 'd')?.id).toBe('b')
  })
  it('stays on the only waiting pane and finds none when nobody waits', () => {
    expect(nextWaiting([{ id: 'x', status: 'blocked' }], 'x')?.id).toBe('x')
    expect(nextWaiting([{ id: 'x', status: 'done' }], undefined)).toBeUndefined()
  })
})

const crlf = (text: string) => text.replace(/\n/g, '\r\n')
const read = async (tracker: ScreenTracker) => {
  await tracker.flush()
  const screen = tracker.screen()
  return { screen, approval: parseApproval(screen.lines, 'claude') }
}

describe('a real terminal screen', () => {
  it('reads the approval after the pending writes are flushed', async () => {
    const tracker = new ScreenTracker(100, 30)
    tracker.write(crlf(CLAUDE_BASH))
    const { screen, approval } = await read(tracker)
    expect(classify(screen, 'claude')?.state).toBe('blocked')
    expect(approval?.command).toBe('npm run build\nBuild the project')
    tracker.dispose()
  })
  it('finds no approval once the answer and its output are on the screen', async () => {
    const tracker = new ScreenTracker(100, 30)
    tracker.write(crlf(CLAUDE_BASH))
    const before = await read(tracker)
    tracker.write(crlf(CLAUDE_ANSWERED))
    const after = await read(tracker)
    expect(before.approval).toBeDefined()
    expect(after.approval).toBeUndefined()
    expect(guardAnswer(after.approval, must(before.approval).fingerprint, 'yes')).toEqual({
      ok: false,
      reason: 'already-answered'
    })
    tracker.dispose()
  })
})

describe('approvalBody', () => {
  it('names the subagent at the start of the notification body', () => {
    const a = must(parseApproval(lines(CLAUDE_SUBAGENT_NAMED), 'claude'))
    expect(approvalBody(a)).toMatch(/^Subagent Reviewer: /)
    expect(approvalBody(a)).toContain('Do you want to proceed?')
  })

  it('puts the question and the whole command in the notification', () => {
    const a = must(parseApproval(lines(CLAUDE_BASH), 'claude'))
    expect(approvalBody(a)).toBe('Do you want to proceed?\nnpm run build\nBuild the project')
  })
  it('cuts a long body and works without a command', () => {
    const a = must(parseApproval(lines(CODEX_EDITS), 'codex'))
    expect(approvalBody(a)).toBe('Would you like to make the following edits?')
    expect(approvalBody(a, 10)).toBe('Would you…')
  })
})

const menu = (command: string[], yes = 'Yes') => [
  'Bash command',
  '',
  ...command,
  '',
  'Do you want to proceed?',
  `1. ${yes}`,
  "2. Yes, and don't ask again for these commands",
  '3. No, and tell Claude what to do differently (esc)'
]

describe('security of the answer', () => {
  it('never takes an unknown "Yes, …" label for a plain yes', () => {
    const a = must(parseApproval(menu(['ls'], 'Yes, proceed (y)'), 'claude'))
    expect(a.options.find((o) => o.kind === 'yes')?.label).toBe('Yes, proceed (y)')
    expect(parseApproval(menu(['ls'], 'Yes, and delete the whole folder'), 'claude')).toBeUndefined()
  })
  it('keeps the agent label on every choice', () => {
    const a = must(parseApproval(lines(CLAUDE_BASH), 'claude'))
    expect(a.options.map((o) => o.label)).toEqual([
      'Yes',
      "Yes, and don't ask again for npm run build commands in /Users/me/board",
      'No, and tell Claude what to do differently (esc)'
    ])
  })
  it('tells apart commands that differ only past the display limits', () => {
    const long = 'echo ' + 'x'.repeat(700)
    const a = must(parseApproval(menu([`${long} safe`]), 'claude'))
    const b = must(parseApproval(menu([`${long}; rm -rf ~`]), 'claude'))
    expect(a.command).toBe(b.command)
    expect(a.fingerprint).not.toBe(b.fingerprint)
    expect(a.complete).toBe(false)
  })
  it('tells apart commands that differ only in lines past the block limit', () => {
    const head = ['a', 'b', 'c', 'd', 'e', 'f']
    const a = must(parseApproval(menu([...head, 'g']), 'claude'))
    const b = must(parseApproval(menu([...head, 'rm -rf ~']), 'claude'))
    expect(a.fingerprint).not.toBe(b.fingerprint)
    expect(a.complete).toBe(false)
  })
  it('offers answers on a notification only for a whole command, and never "do not ask again"', () => {
    const a = must(parseApproval(lines(CLAUDE_BASH), 'claude'))
    expect(a.complete).toBe(true)
    expect(notificationOptions(a).map((o) => o.kind)).toEqual(['yes', 'no'])
    expect(notificationOptions(a, 20)).toEqual([])
    const cut = must(parseApproval(menu(['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'claude'))
    expect(notificationOptions(cut)).toEqual([])
    expect(notificationOptions(must(parseApproval(['Run shell command? (Y)es/(N)o [Yes]:'], 'aider')))).toEqual([])
  })
})
