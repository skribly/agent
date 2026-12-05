/*
 * Tests the pure parts of terminals that survive a restart: session names, the tmux command lines (always on the
 * "skribly" socket), the environment names that are copied into a session and the reading of the session list.
 */

import { describe, expect, it } from 'vitest'
import {
  TMUX_SOCKET,
  keptId,
  keptName,
  parseKept,
  tmuxAttach,
  tmuxHas,
  tmuxKill,
  tmuxList,
  tmuxServerSetup,
  updateEnvironment
} from '../src/shared/keep-sessions'

describe('keep sessions', () => {
  it('names a session after the pane id and reads the id back', () => {
    expect(keptName('a1b2-c3')).toBe('skribly-a1b2-c3')
    expect(keptId('skribly-a1b2-c3')).toBe('a1b2-c3')
    expect(keptId('work')).toBeUndefined()
    expect(keptId('skribly-x')).toBeUndefined()
    expect(keptId('skribly-a b c d')).toBeUndefined()
  })

  it('always talks to the own socket and never reads the default tmux configuration', () => {
    for (const args of [tmuxAttach('abcd', '/p'), tmuxHas('abcd'), tmuxKill('abcd'), tmuxList(), tmuxServerSetup([])])
      expect(args.slice(0, 4)).toEqual(['-L', TMUX_SOCKET, '-f', '/dev/null'])
  })

  it('attaches or creates, and addresses a session by its exact name', () => {
    expect(tmuxAttach('abcd', '/work/p')).toContain('-A')
    expect(tmuxAttach('abcd', '/work/p').slice(-2)).toEqual(['-c', '/work/p'])
    expect(tmuxKill('abcd').at(-1)).toBe('=skribly-abcd')
    expect(tmuxHas('abcd').at(-1)).toBe('=skribly-abcd')
  })

  it('keeps the server alive without sessions and copies environment names only', () => {
    const setup = tmuxServerSetup(['SKRIBLY_TERMINAL', 'BAD NAME', 'TRACKER_TOKEN'])
    expect(setup).toContain('exit-empty')
    const names = setup.at(-1) as string
    expect(names).toContain('SKRIBLY_TERMINAL')
    expect(names).toContain('TRACKER_TOKEN')
    expect(names).toContain('PATH')
    expect(names).not.toContain('BAD NAME')
    expect(
      updateEnvironment(['A', 'A'])
        .split(' ')
        .filter((n) => n === 'A')
    ).toHaveLength(1)
  })

  it('lists only the sessions it owns', () => {
    expect(parseKept('skribly-abcd\nwork\nskribly-ef-12\n\n')).toEqual(['abcd', 'ef-12'])
    expect(parseKept('')).toEqual([])
  })
})
