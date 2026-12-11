/*
 * Tests of ownMethod (src/shared/own-method.ts), the lookup behind the IPC dispatcher and the control API: a listed
 * name answers its handler, and an inherited or non-string name answers nothing.
 */
import { describe, expect, it } from 'vitest'
import { ownMethod } from '../src/shared/own-method'

describe('ownMethod', () => {
  const table = { status: () => 'ok' }

  it('answers a handler of the table', () => {
    expect(ownMethod(table, 'status')?.()).toBe('ok')
  })

  it('never answers what every object inherits, nor a name that is not a string', () => {
    for (const name of ['constructor', 'valueOf', 'toString', 'hasOwnProperty', '__proto__', '__defineGetter__'])
      expect(ownMethod(table, name)).toBeUndefined()
    expect(ownMethod(table, 7)).toBeUndefined()
    expect(ownMethod(table, undefined)).toBeUndefined()
  })
})
