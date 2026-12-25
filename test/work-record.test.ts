/*
 * The pure part of the work record sent to Skribly Tracker (CR-M0-7): the difference between two totals of a conversation
 * by model, totals that fell and came back, the price of a difference with the day of the price table, and the answers
 * given with the app's buttons. A subscription, a model without a price and Copilot never carry an amount.
 */
import { describe, expect, it } from 'vitest'
import { effectivePrices } from '../src/shared/cost'
import { PRICES } from '../src/shared/prices'
import { approvalBody, highestUse, usageBody, usageSince } from '../src/shared/work-record'

const at = new Date('2026-12-25T10:00:00Z')
const counts = (input: number, output = 0, cacheWrite = 0, cacheRead = 0) => ({ input, output, cacheWrite, cacheRead })
const known = PRICES.find((price) => price.provider === 'anthropic')
const model = known?.aliases[0] ?? ''

describe('the use since the last report', () => {
  it('is the difference by model, and nothing when nothing changed', () => {
    const before = { a: counts(100, 10, 0, 5) }
    const now = { a: { ...counts(150, 30, 0, 5), write1h: 0 }, b: counts(1) }
    expect(usageSince(now, before)).toEqual([
      { model: 'a', use: counts(50, 20) },
      { model: 'b', use: counts(1) }
    ])
    expect(usageSince(now, now)).toEqual([])
  })

  it('carries the part of the long cache and of the long requests', () => {
    const now = { a: { ...counts(9, 1, 8), write1h: 6, long: counts(9, 1, 8), long1h: 6 } }
    const before = { a: { ...counts(4, 1, 2), write1h: 2, long: counts(4, 1, 2), long1h: 2 } }
    expect(usageSince(now, before)).toEqual([
      { model: 'a', use: { ...counts(5, 0, 6), write1h: 4, long: counts(5, 0, 6), long1h: 4 } }
    ])
  })

  it('never counts tokens twice when a total falls and comes back', () => {
    const full = { a: counts(100) }
    const fallen = { a: counts(40) }
    expect(usageSince(fallen, full)).toEqual([])
    const kept = highestUse(fallen, full)
    expect(usageSince({ a: counts(110) }, kept)).toEqual([{ model: 'a', use: counts(10) }])
  })
})

describe('the body of a usage', () => {
  const prices = effectivePrices()
  const body = (over: Partial<Parameters<typeof usageBody>[0]>) =>
    usageBody({ agent: 'claude', model, use: counts(1_000_000), paid: 'api', at, ...over }, prices)

  it('prices a paid API by the table and names the day of the prices', () => {
    expect(body({})).toEqual({
      source: 'api',
      model,
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      amount: { micros: Math.round((known?.input ?? 0) * 1_000_000), currency: 'USD', prices_of: known?.checked },
      at: '2026-12-25T10:00:00.000Z'
    })
  })

  it('claims no amount without a price, for a subscription and for Copilot', () => {
    expect(body({ model: 'a-model-nobody-priced' }).amount).toBeNull()
    expect(body({ paid: 'subscription' })).toMatchObject({ source: 'subscription', amount: null })
    expect(body({ agent: 'copilot' }).amount).toBeNull()
  })

  it('names the day of the report for a price the person typed', () => {
    const own = effectivePrices([{ id: 'mine', added: true, name: 'Mine', aliases: ['mine'], input: 2, output: 4 }])
    const sent = usageBody({ agent: 'claude', model: 'mine', use: counts(500_000), paid: 'api', at }, own)
    expect(sent.amount).toEqual({ micros: 1_000_000, currency: 'USD', prices_of: '2026-12-25' })
  })
})

describe('an answered approval', () => {
  const approval = { question: 'Run it?', command: 'npm test', options: [], fingerprint: 'f', complete: true }

  it('says what was asked and that a person answered', () => {
    const answered = approvalBody(approval, 'always', at)
    expect(answered).toMatchObject({ asked: 'Run it?\nnpm test', answer: 'allowed', answered_by: { type: 'person' } })
    expect(approvalBody({ ...approval, command: undefined }, 'no', at)).toMatchObject({
      asked: 'Run it?',
      answer: 'denied'
    })
  })
  it('hides a command that holds a key, also one broken over the rows of a terminal or cut', () => {
    const key = ['sk', 'ant', 'a1b2'.repeat(12)].join('-')
    const broken = `${key.slice(0, 18)}\n  ${key.slice(18)}`
    const block = ['-----BEGIN', 'PRIVATE KEY-----\nMIIBVgIBADANBg\nkqhkiG9w0BAQE'].join(' ')
    const commands = [`deploy ${key}`, `deploy ${broken}`, `mail me@example.test`, `echo "${block}"`]
    for (const command of commands)
      expect(approvalBody({ ...approval, command }, 'yes', at).asked).toBe('Run it?\n••••')
    expect(approvalBody({ ...approval, complete: false }, 'yes', at).asked).toBe('Run it?\n••••')
    expect(approvalBody({ ...approval, question: `Send ${key}?` }, 'yes', at).asked).toBe('••••\nnpm test')
    expect(approvalBody({ ...approval, command: 'npm test\nnpm run lint' }, 'yes', at).asked).toContain('npm run lint')
  })
})
