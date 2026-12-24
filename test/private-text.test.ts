/*
 * Tests of the ranges hidden on a shared screen: secrets, e-mail addresses, one-time codes on a line about a code and
 * the names of the person's accounts, and the ordinary text around them that stays. Token-shaped values are built when
 * the test runs.
 */
import { describe, expect, it } from 'vitest'
import { nameMatcher, privateRanges, rangesOfPieces } from '../src/shared/private-text'

const hidden = (text: string, names: string[] = []): string[] =>
  privateRanges(text, nameMatcher(names)).map(([start, end]) => text.slice(start, end))

describe('privateRanges', () => {
  it('finds keys and assigned secrets', () => {
    const token = ['ghp', 'a1B2'.repeat(9)].join('_')
    expect(hidden(`use ${token} now`)).toEqual([token])
    const line = `MY_API_KEY=${'0f'.repeat(12)}`
    expect(hidden(`export ${line} && run`)).toEqual([line])
    expect(hidden('API_KEY=$FROM_THE_ENVIRONMENT')).toEqual([])
  })

  it('finds e-mail addresses, not git addresses or package names', () => {
    expect(hidden('Ann <ann.doe@mail.example.com>, bob@x.io')).toEqual(['ann.doe@mail.example.com', 'bob@x.io'])
    expect(hidden('git@github.com:skribly/agent.git and @skribly/ui@0.3.0')).toEqual([])
  })

  it('finds a one-time code only on a line about a code', () => {
    expect(hidden('First copy your one-time code: AB12-CD34\nissue WEBS-1234')).toEqual(['AB12-CD34'])
  })

  it('finds the names of accounts as whole words', () => {
    expect(hidden('Ann-Dev pushed; ann-developer did not; a.b', ['ann-dev', 'a.b', 'x'])).toEqual(['Ann-Dev', 'a.b'])
    expect(nameMatcher(['', 'ab'])).toBeUndefined()
  })

  it('merges ranges that overlap and leaves plain text alone', () => {
    const line = `password=${'ann@mail.example.com'}`
    expect(hidden(line)).toEqual([line])
    expect(privateRanges('nothing to hide here')).toEqual([])
  })

  it('reads neighbouring pieces together and one by one', () => {
    const labels = 'ann@mail.test5821+ann@users.test'
    expect(rangesOfPieces(labels, [0, 13])).toEqual([[0, labels.length]])
    expect(rangesOfPieces('Ann Doe@anndoe', [0, 7], nameMatcher(['anndoe']))).toEqual([[8, 14]])
    const token = ['ghp', 'a1B2'.repeat(9)].join('_')
    expect(rangesOfPieces(token, [0, 4])).toEqual([[0, token.length]])
  })
})
