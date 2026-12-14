/*
 * Tests of the message of git.commit: a message that is not a text, such as a list or a number, is refused with
 * "Pusta wiadomość commita.", the same message as for an empty message, instead of "message.replace is not a function",
 * and nothing is committed.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const git = await import('../src/main/services/git')

let dir: string
const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim()

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-commit-type-'))
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.com')
  g('config', 'user.name', 'Test')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n')
  g('add', '.')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('commit message type', () => {
  it('refuses a message that is a list', async () => {
    await expect(git.commit(dir, ['msg one'] as unknown as string)).rejects.toThrow('Pusta wiadomość commita.')
  })

  it('refuses a message that is a number', async () => {
    await expect(git.commit(dir, 12 as unknown as string)).rejects.toThrow('Pusta wiadomość commita.')
    expect(g('log', '--format=%s')).toBe('init')
  })

  it('still commits a text message', async () => {
    await git.commit(dir, 'add b')
    expect(g('log', '--format=%s')).toBe('add b\ninit')
  })
})
