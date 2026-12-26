/*
 * The pure part of the work record sent to Skribly Tracker (CR-M0-7): the difference between two totals of a conversation
 * by model, totals that fell and came back, the price of a difference with the day of the price table, and the answers
 * given with the app's buttons. A subscription, a model without a price and Copilot never carry an amount. The bodies fit
 * the inputs of core's API.
 */
import { describe, expect, it } from 'vitest'
import { effectivePrices } from '../src/shared/cost'
import { PRICES } from '../src/shared/prices'
import { parseApproval } from '../src/shared/approval'
import { approvalBody, highestUse, usageBody, usageSince } from '../src/shared/work-record'
import { contractMisfits } from './helpers/tracker-contract'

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

const readPrompt = (rows: string[], agent: 'codex' | 'aider') => {
  const found = parseApproval(rows, agent)
  if (!found) throw new Error('The prompt was not read.')
  return found
}

const codexPrompt = (rows: string[]) => [
  '  Would you like to run the following command?',
  '',
  ...rows,
  '',
  '› 1. Yes, proceed (y)',
  '  2. No, and tell Codex what to do differently (esc)'
]

describe('the contract with the Tracker', () => {
  const approval = { question: 'Run it?', options: [], fingerprint: 'f', complete: true, questionWhole: true }

  it('holds for a use with a price and without one, and for each answer', () => {
    const prices = effectivePrices()
    const use = { agent: 'claude', model, use: counts(1_000_000, 1, 2, 3), at } as const
    const bodies = [usageBody({ ...use, paid: 'api' }, prices), usageBody({ ...use, paid: 'subscription' }, prices)]
    expect(bodies.map((body) => body.amount === null)).toEqual([false, true])
    expect(bodies.flatMap((body) => contractMisfits('usage', body))).toEqual([])
    const answers = (['yes', 'always', 'no'] as const).map((kind) => approvalBody(approval, kind, at))
    expect(answers.flatMap((body) => contractMisfits('approvals', body))).toEqual([])
    expect(contractMisfits('usage', { ...bodies[1], cost: 1 })).toContain('usage: the API does not know cost')
  })
})

describe('an answered approval', () => {
  const approval = {
    question: 'Run it?',
    command: 'npm test',
    options: [],
    fingerprint: 'f',
    complete: true,
    questionWhole: true
  }

  it('says what was asked and that a person answered', () => {
    const answered = approvalBody(approval, 'always', at)
    expect(answered).toMatchObject({ asked: 'Run it?\nnpm test', answer: 'allowed', answered_by: { type: 'person' } })
    expect(approvalBody({ ...approval, command: undefined }, 'no', at)).toMatchObject({
      asked: 'Run it?',
      answer: 'denied'
    })
  })
  it('sends the shape of a command and a question, never a value given in them', () => {
    const command = 'DB_PASS=short mysql -u root -pshort -h db.example.test && npm run build'
    expect(approvalBody({ ...approval, command }, 'yes', at).asked).toBe('Run it?\n… mysql -u … -h … && npm run build')
    const login = ['ann', 'short'].join(':')
    const question = `Allow execution of: 'curl -u ${login} example.test'?`
    expect(approvalBody({ ...approval, question, command: undefined }, 'yes', at).asked).toBe('Allow execution of: …?')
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
  it('hides a key that starts its own row and goes on over the next ones', () => {
    const token = [`eyJ${'a1'.repeat(8)}`, `eyJ${'b2'.repeat(8)}`, 'c3'.repeat(8)].join('.')
    const aws = ['AKIA', 'Q7'.repeat(8)].join('')
    for (const rows of [
      ['curl -H', token.slice(0, 24), token.slice(24), 'https://example.test'],
      ['use', aws.slice(0, 9), aws.slice(9), 'now']
    ])
      expect(approvalBody({ ...approval, command: rows.join('\n') }, 'yes', at).asked).toBe('Run it?\n••••')
  })
  it('reads every row of a Codex command, so a key broken over two of them is hidden', () => {
    const key = ['sk', 'ant', 'a1b2'.repeat(12)].join('-')
    const wrapped = readPrompt(codexPrompt([`  $ deploy ${key.slice(0, 20)}`, `    ${key.slice(20)}`]), 'codex')
    expect(wrapped.command).toContain(key.slice(20))
    expect(approvalBody(wrapped, 'yes', at).asked).toBe(`${wrapped.question}\n••••`)
    const plain = readPrompt(codexPrompt(['  $ npm test', '    -- --run']), 'codex')
    expect(plain).toMatchObject({ command: 'npm test\n-- --run', complete: true })
  })
  it('hides a question that was not read whole', () => {
    const tail = readPrompt(
      ['Add https://example.test/?key=sk-ant-a1b2', 'a1b2a1b2 to the chat? (Y)es/(N)o [Yes]:'],
      'aider'
    )
    expect(approvalBody(tail, 'yes', at).asked).toBe('••••')
    const long = readPrompt([`Add ${'a/'.repeat(130)}b.ts to the chat? (Y)es/(N)o [Yes]:`], 'aider')
    expect(approvalBody(long, 'yes', at).asked).toBe('••••')
    const whole = readPrompt(['Run shell command? (Y)es/(N)o [Yes]:'], 'aider')
    expect(approvalBody(whole, 'yes', at).asked).toBe('Run shell command?')
  })
})
