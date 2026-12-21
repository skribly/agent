/*
 * Tests that a text cut to a length does not end in half of an emoji: the context of a mentioned session and of a side
 * chat, the question and answer of a title request, the handoff summary, a label name and the own labels of a task. The
 * emoji sits across the cut, so a plain `slice` leaves a lone surrogate, which a model API refuses and a file cannot hold.
 */
import { describe, expect, it } from 'vitest'
import { clipUnits } from '../src/shared/clip'
import { mentionContext } from '../src/shared/chat-mentions'
import { cleanName } from '../src/shared/labels'
import { handoffSummary } from '../src/shared/session-handoff'
import { sideContext } from '../src/shared/side-chat'
import { titleRequest } from '../src/shared/short-text'
import { cleanLabels } from '../src/shared/task-labels'

const across = (length: number) => `${'a'.repeat(length - 1)}😀 tail`
const wellFormed = (text: string) =>
  !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text)

describe('clipUnits', () => {
  it('keeps a pair whole and cuts a text that is only short', () => {
    expect(clipUnits('ab', 5)).toBe('ab')
    expect(clipUnits('ab😀', 3)).toBe('ab')
    expect(clipUnits('ab😀', 4)).toBe('ab😀')
  })
})

describe('texts cut to a length', () => {
  it('keeps the turns of a mentioned session and of a side chat well formed', () => {
    const mention = mentionContext([{ kind: 'session', id: 's', title: 'T' }], {
      s: [{ role: 'user', text: across(800) }]
    })
    expect(wellFormed(mention)).toBe(true)
    expect(wellFormed(sideContext([{ role: 'user', text: across(1200) }]))).toBe(true)
  })

  it('keeps a title request and a handoff summary well formed', () => {
    const request = titleRequest({ url: 'https://x.test', model: 'm' } as never, across(600), across(600))
    expect(wellFormed(JSON.stringify(request))).toBe(true)
    const summary = handoffSummary([
      { role: 'user', text: across(400) },
      { role: 'agent', text: across(600) }
    ])
    expect(wellFormed(summary)).toBe(true)
  })

  it('keeps a label name and the labels of a task well formed', () => {
    expect(wellFormed(cleanName(across(24)))).toBe(true)
    expect(cleanLabels([across(24)]).every(wellFormed)).toBe(true)
  })
})
