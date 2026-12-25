/*
 * Tests of the ranges hidden on a shared screen: secrets, e-mail addresses, one-time codes on a line about a code and
 * the names of the person's accounts, and the ordinary text around them that stays. Token-shaped values are built when
 * the test runs.
 */
import { describe, expect, it } from 'vitest'
import { nameMatcher, privateRanges, rangesOfPieces } from '../src/shared/private-text'

const hidden = (text: string, names: string[] = []): string[] =>
  privateRanges(text, nameMatcher(names)).map(([start, end]) => text.slice(start, end))

const edge = (word: string, kind = '') => `-----${word} ${kind}PRIVATE KEY-----`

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

  it('finds the whole block of a private key', () => {
    const rows = Array.from({ length: 5 }, (_, i) => `aB3+${i}xYz9Kq`.repeat(6).slice(0, 64))
    const body = [...rows, 'Qz9='].join('\n')
    const whole = `${edge('BEGIN', 'RSA ')}\n${body}\n${edge('END', 'RSA ')}`
    expect(hidden(`before\n${whole}\nafter`)).toEqual([whole])
    const locked = `${edge('BEGIN')}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0A1B\n\n${body}`
    expect(hidden(`cat key\n${locked}\nnpm test`)).toEqual([locked])
    expect(hidden(`${edge('BEGIN')}\n${rows[0].slice(0, 20)}`)).toEqual([`${edge('BEGIN')}\n${rows[0].slice(0, 20)}`])
    expect(hidden(`$ tail key\n${rows[4]}\nQz9=\n${edge('END')}\n$ ls`)).toEqual([`${rows[4]}\nQz9=\n${edge('END')}`])
    expect(hidden(`$ sed -n 2,4p key\n${rows.slice(0, 3).join('\n')}\n$ ls`)).toEqual([rows.slice(0, 3).join('\n')])
    expect(hidden(`KEY="${edge('BEGIN')}\\n${rows.join('\\n')}\\n${edge('END')}\\n" npm start`).join('')).toContain(
      rows[4]
    )
    const cut = `${edge('BEGIN')}\\n${rows.join('\\n')}`
    expect(hidden(`KEY="${cut}`)).toEqual([cut])
    const numbered = [edge('BEGIN'), ...rows].map((row, i) => `  ${i + 1} │ ${row}`).join('\n')
    for (const row of rows) expect(hidden(numbered).join('')).toContain(row)
    expect(hidden(rows.join(''))).toEqual([rows.join('')])
  })

  it('leaves hashes, paths and prose beside a key alone, and stays quick', () => {
    const hashes = Array.from({ length: 5 }, (_, i) => `${i}a`.repeat(32)).join('\n')
    expect(hidden(hashes)).toEqual([])
    expect(hidden(`a header such as -----BEGIN PUBLIC KEY-----\n${'aB3+'.repeat(16)}\nis public`)).toEqual([])
    expect(hidden('src/Main/Services/A1/'.repeat(12))).toEqual([])
    const started = performance.now()
    hidden(`-----BEGIN ${'A '.repeat(20_000)}`)
    hidden(`${'aB3+'.repeat(4_000)}\n`)
    hidden(`-----BEGIN PRIVATE KEY-----\n`.repeat(5_000))
    expect(performance.now() - started).toBeLessThan(1500)
  })

  it('reads neighbouring pieces together and one by one', () => {
    const labels = 'ann@mail.test5821+ann@users.test'
    expect(rangesOfPieces(labels, [0, 13])).toEqual([[0, labels.length]])
    expect(rangesOfPieces('Ann Doe@anndoe', [0, 7], nameMatcher(['anndoe']))).toEqual([[8, 14]])
    const token = ['ghp', 'a1B2'.repeat(9)].join('_')
    expect(rangesOfPieces(token, [0, 4])).toEqual([[0, token.length]])
  })
})
