/*
 * Tests of the child processes that must not outlive the app, on real processes: quitting ends the ones that run, a
 * child that has ended is forgotten, an end of its own replaces the plain kill, and nothing starts once the app is
 * quitting. A look at the sources keeps every module of the main process that spawns on this path, except the ones
 * whose process is meant to stay or ends by itself.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Children from '../src/main/children'

let children: typeof Children

const sleeper = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
const ended = (child: ReturnType<typeof sleeper>) =>
  new Promise<void>((resolve) => void child.once('exit', () => resolve()))

beforeEach(async () => {
  vi.resetModules()
  children = await import('../src/main/children')
})

describe('child processes of a quitting app', () => {
  it('ends every child that still runs', async () => {
    const list = [children.startChild(sleeper), children.startChild(sleeper)]
    const gone = Promise.all(list.map(ended))
    children.endChildren()
    await gone
    expect(list.map((child) => child.signalCode ?? child.exitCode)).not.toContain(null)
  })

  it('uses the end given for a child, and forgets a child that has ended', async () => {
    const end = vi.fn<(child: ReturnType<typeof sleeper>) => void>((child) => void child.kill('SIGKILL'))
    const early = vi.fn<() => void>()
    const over = children.startChild(() => spawn(process.execPath, ['-e', ''], { stdio: 'ignore' }), early)
    await ended(over)
    const child = children.startChild(sleeper, end)
    const gone = ended(child)
    children.endChildren()
    await gone
    expect(end).toHaveBeenCalledTimes(1)
    expect(early).not.toHaveBeenCalled()
  })

  it('still ends the others when the end of one fails', async () => {
    const stuck = children.startChild(sleeper, () => {
      throw new Error('no such process')
    })
    const child = children.startChild(sleeper)
    const gone = ended(child)
    children.endChildren()
    await gone
    expect(stuck.exitCode ?? stuck.signalCode).toBeNull()
    stuck.kill()
  })

  it('starts nothing once the app is quitting', () => {
    const start = vi.fn<typeof sleeper>(sleeper)
    expect(children.isQuitting()).toBe(false)
    children.endChildren()
    expect(children.isQuitting()).toBe(true)
    expect(() => children.startChild(start)).toThrow('Aplikacja się zamyka.')
    expect(start).not.toHaveBeenCalled()
  })
})

describe('modules that start a process', () => {
  const MAY_STAY = ['env.ts', 'ipc.ts', 'services/cursor.ts', 'services/mac-updater.ts']
  const main = path.join(__dirname, '..', 'src', 'main')

  it('ask the quitting flag first, or are known to leave their process on purpose', () => {
    const spawning = fs
      .readdirSync(main, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replace(/\\/g, '/'))
      .filter((file) => file.endsWith('.ts'))
      .filter((file) => /^(?! \*).*(?<![.\w])spawn\(/m.test(fs.readFileSync(path.join(main, file), 'utf8')))
    expect(spawning).toEqual(expect.arrayContaining([...MAY_STAY, 'services/pty.ts', 'services/headless.ts']))
    const loose = spawning
      .filter((file) => !MAY_STAY.includes(file))
      .filter((file) => !/from '(?:\.\.\/)+children'/.test(fs.readFileSync(path.join(main, file), 'utf8')))
    expect(loose).toEqual([])
  })
})
