/*
 * Tests of the loop of a failing command: three failures with nothing changed between, six in spite of changes, and what
 * ends a loop.
 */
import { describe, expect, it } from 'vitest'
import { retryLoop, type WorkStep } from '../src/shared/retry-loop'

const fail = (command = 'npm test'): WorkStep => ({ t: 'run', command, failed: true })
const pass = (command = 'npm test'): WorkStep => ({ t: 'run', command, failed: false })
const edit: WorkStep = { t: 'edit' }

describe('retryLoop', () => {
  it('finds the same command that failed three times with nothing changed between', () => {
    expect(retryLoop([fail(), fail()])).toBeUndefined()
    expect(retryLoop([fail(), fail('npm   test'), fail()])).toEqual({ command: 'npm test', times: 3 })
    expect(retryLoop([fail('vite --port=5001'), fail('vite --port=5002'), fail('vite --port 5003')])).toEqual({
      command: 'vite --port 5003',
      times: 3
    })
  })

  it('takes a repair for what it is, until the command failed six times', () => {
    const tries = [fail(), edit, fail(), edit, fail(), edit, fail(), edit, fail(), edit]
    expect(retryLoop(tries)).toBeUndefined()
    expect(retryLoop([...tries, fail()])).toEqual({ command: 'npm test', times: 6 })
  })

  it('ends when the command passes or the agent goes on to other commands', () => {
    const loop = [fail(), fail(), fail()]
    expect(retryLoop([...loop, pass()])).toBeUndefined()
    expect(retryLoop([...loop, pass(), fail()])).toBeUndefined()
    expect(retryLoop([...loop, pass('git status'), pass('ls')])).toMatchObject({ times: 3 })
    expect(retryLoop([...loop, pass('git status'), pass('ls'), pass('cat a')])).toBeUndefined()
    expect(retryLoop([...loop, edit])).toBeUndefined()
  })

  it('names the loop that runs now when there are two', () => {
    expect(retryLoop([fail('a'), fail('a'), fail('a'), fail('b'), fail('b'), fail('b')])).toMatchObject({
      command: 'b'
    })
  })
})
