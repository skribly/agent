/*
 * Tests the check before a text goes to an agent without a composer (src/renderer/src/store/hand-over.ts): a text with
 * no key passes at once, one with a key waits for the person, a refusal and a newer question send nothing, and a consent
 * holds for one text.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_CHECKED } from '../../src/shared/secret-text'
import { mayHandOver, useHandOver } from '../../src/renderer/src/store/hand-over'

const key = 'ghp_' + 'a1B2'.repeat(9)
const ask = () => useHandOver.getState().ask

beforeEach(() => useHandOver.setState({ ask: undefined }))

describe('mayHandOver', () => {
  it('lets a text without a key pass and asks nothing', async () => {
    expect(await mayHandOver('fix the tests')).toBe(true)
    expect(ask()).toBeUndefined()
  })

  it('names the kind and waits for the choice, which holds once', async () => {
    const first = mayHandOver(`run with ${key}`)
    expect(ask()?.keys).toEqual([{ label: 'GITHUB', masked: 'ghp_••••B2' }])
    ask()?.answer(true)
    expect(await first).toBe(true)
    const second = mayHandOver(`run with ${key}`)
    ask()?.answer(false)
    expect(await second).toBe(false)
    expect(ask()).toBeUndefined()
  })

  it('asks about a text that is too long to check whole', async () => {
    const answer = mayHandOver('a '.repeat(MAX_CHECKED))
    expect(ask()?.keys).toEqual([{ label: 'UNCHECKED', masked: '' }])
    ask()?.answer(false)
    expect(await answer).toBe(false)
  })

  it('refuses the older text when a newer one asks', async () => {
    const first = mayHandOver(key)
    const second = mayHandOver(`again ${key}`)
    expect(await first).toBe(false)
    ask()?.answer(true)
    expect(await second).toBe(true)
  })
})
