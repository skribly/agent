/*
 * Tests the slimming of ticket text: quoted e-mail history, signatures and repeated quotes are cut with a marker, and
 * ordinary text, lists, links and fenced code are never touched. Polish and English cases.
 */
import { describe, expect, it } from 'vitest'
import { CUT_QUOTED, CUT_REPEATED, CUT_SIGNATURE, slimText, slimTicket } from '../src/shared/ticket-slim'

describe('quoted history', () => {
  it('cuts an English attribution and everything after it', () => {
    const text =
      'Fixed in the branch.\n\nOn Mon, Nov 3, 2025 at 10:00 AM Jan Kowalski <jan@x.pl> wrote:\nold text\nmore old'
    expect(slimText(text)).toBe(`Fixed in the branch.\n\n${CUT_QUOTED}`)
  })
  it('cuts a Polish attribution', () => {
    const text = 'Poprawione.\n\nW dniu 3.11.2025 o 10:00 Jan Kowalski <jan@x.pl> pisze:\nstara treść'
    expect(slimText(text)).toBe(`Poprawione.\n\n${CUT_QUOTED}`)
  })
  it('cuts an attribution wrapped over two lines', () => {
    const text = 'Ok.\n\nOn Mon, Nov 3, 2025 at 10:00 AM Jan Kowalski\n<jan@x.pl> wrote:\nold'
    expect(slimText(text)).toBe(`Ok.\n\n${CUT_QUOTED}`)
  })
  it('cuts after an original message line', () => {
    expect(slimText('Done.\n\n-----Original Message-----\nFrom: a\nSent: b\nbody')).toBe(`Done.\n\n${CUT_QUOTED}`)
    expect(slimText('Gotowe.\n\n----- Wiadomość oryginalna -----\nstare')).toBe(`Gotowe.\n\n${CUT_QUOTED}`)
  })
  it('cuts a From/Sent header block in both languages', () => {
    const en = 'Reply\n\nFrom: Jan <j@x.pl>\nSent: Monday\nTo: me\nSubject: Re: bug\n\nold'
    const pl = 'Odpowiedź\n\nOd: Jan <j@x.pl>\nWysłano: poniedziałek\nDo: ja\nTemat: Re: błąd\n\nstare'
    expect(slimText(en)).toBe(`Reply\n\n${CUT_QUOTED}`)
    expect(slimText(pl)).toBe(`Odpowiedź\n\n${CUT_QUOTED}`)
  })
  it('keeps a lone From line', () => {
    const text = 'From: the logs we see a crash\nSent: nothing'
    expect(slimText(text)).toBe(text)
  })
  it('cuts runs of > lines with one marker each and keeps the reply between', () => {
    const text = '> first quote\n> more\n\nMy answer.\n\n> second quote\n\nAnother answer.'
    expect(slimText(text)).toBe(`${CUT_QUOTED}\n\nMy answer.\n\n${CUT_QUOTED}\n\nAnother answer.`)
  })
  it('keeps an interleaved reply after an attribution with quoted lines', () => {
    const text = 'On Mon, 3 Nov 2025, Jan <j@x.pl> wrote:\n> is it done?\n\nYes, it is done.'
    expect(slimText(text)).toBe(`${CUT_QUOTED}\n\nYes, it is done.`)
  })
  it('does not treat >= as a quote', () => {
    expect(slimText('>= 5 items required')).toBe('>= 5 items required')
  })
  it('does not cut prose that merely starts with On and ends with wrote', () => {
    const text = 'On Monday Anna wrote:\nthe plan is fine\nand continues'
    expect(slimText(text)).toBe(text)
  })
})

describe('signatures', () => {
  it('cuts a "-- " signature', () => {
    expect(slimText('Thanks for the report.\n\n-- \nJan Kowalski\nDeveloper\n+48 123')).toBe(
      `Thanks for the report.\n\n${CUT_SIGNATURE}`
    )
  })
  it('keeps a horizontal rule that is followed by a lot of text', () => {
    const long = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n')
    const text = `Intro\n\n-- \n${long}`
    expect(slimText(text)).toBe(text)
  })
  it('cuts Polish and English closings followed by a name', () => {
    expect(slimText('Zrobione.\n\nPozdrawiam,\nJan Kowalski\nDział IT')).toBe(`Zrobione.\n\n${CUT_SIGNATURE}`)
    expect(slimText('Done.\n\nBest regards,\nJan\nIT')).toBe(`Done.\n\n${CUT_SIGNATURE}`)
    expect(slimText('Done.\n\nPozdrawiam, Jan Kowalski')).toBe(`Done.\n\n${CUT_SIGNATURE}`)
  })
  it('keeps a closing that is followed by real text', () => {
    const text =
      'Thanks\n\nOne more thing, the build fails on Windows because the path is too long for the tool.\n\nMore.'
    expect(slimText(text)).toBe(text)
  })
  it('keeps a closing word that begins a sentence', () => {
    expect(slimText('Thanks for the fix, it works.')).toBe('Thanks for the fix, it works.')
  })
  it('keeps both markers when history follows the signature', () => {
    const text = 'Ok\n\n-- \nJan\n\nOn Mon, 3 Nov 2025, Jan <j@x.pl> wrote:\nold'
    const out = slimText(text)
    expect(out).toContain(CUT_QUOTED)
    expect(out).not.toContain('Jan\n')
  })
})

describe('repeated quotes', () => {
  const paragraph = 'The export fails with a timeout when the report has more than ten thousand rows in it.'
  it('cuts a paragraph that repeats the description', () => {
    const out = slimText(`${paragraph}\n\nI agree.`, [`# Bug\n\n${paragraph}`])
    expect(out).toBe(`${CUT_REPEATED}\n\nI agree.`)
  })
  it('ignores case, spacing and markdown marks', () => {
    const out = slimText(`**${paragraph.toUpperCase()}**`, [paragraph])
    expect(out).toBe(CUT_REPEATED)
  })
  it('keeps short repeated lines', () => {
    expect(slimText('Works fine.', ['Works fine.'])).toBe('Works fine.')
  })
  it('slimTicket uses the description and earlier comments, never later ones', () => {
    const t = slimTicket({
      description: paragraph,
      comments: [
        { author: 'a', date: '2026-01-01T10:00:00Z', body: `${paragraph}\n\nMine.` },
        {
          author: 'b',
          date: '2026-01-02T10:00:00Z',
          body: 'Different words entirely, a fresh point about the cache layer.'
        }
      ]
    })
    expect(t.description).toBe(paragraph)
    expect(t.comments?.[0].body).toBe(`${CUT_REPEATED}\n\nMine.`)
    expect(t.comments?.[1].body).toBe('Different words entirely, a fresh point about the cache layer.')
  })
})

describe('text that must stay', () => {
  it.each([
    'Plain sentence.',
    '- item one\n- item two\n\n1. first\n2. second',
    'See [the docs](https://example.com/a?b=1>2) for more.',
    'Pozdrawiam serdecznie wszystkich testerów, bo dużo pracy za nami.',
    '',
    '# Heading\n\nText with `inline > code` and a list.'
  ])('leaves %j as it is', (text) => {
    expect(slimText(text)).toBe(text)
  })
  it('never cuts inside fenced code', () => {
    const text =
      'Run:\n\n```\n> prompt line\nOn Mon, 3 Nov 2025 <a@b.c> wrote:\n-- \nBest regards\nJan\n```\n\n~~~sh\n> quoted\n~~~'
    expect(slimText(text)).toBe(text)
  })
  it('keeps text after a closed fence scannable', () => {
    const out = slimText('```\ncode\n```\n\n> quoted')
    expect(out).toBe(`\`\`\`\ncode\n\`\`\`\n\n${CUT_QUOTED}`)
  })
  it('does not cut a signature-like line when code follows it', () => {
    const text = 'Cheers\nJan\n\n```\nx\n```'
    expect(slimText(text)).toBe(text)
  })
  it('keeps CRLF text without cuts unchanged', () => {
    expect(slimText('a\r\nb')).toBe('a\r\nb')
  })
})

describe('hostile input', () => {
  it('slims 200 KB of adversarial text in well under a second, or leaves it whole', () => {
    const runs = [
      `${'-'.repeat(200_000)}x`,
      `${' '.repeat(200_000)}x`,
      `-- \n${'a\n'.repeat(100_000)}`,
      `${'\n'.repeat(200_000)}`,
      `${'Pozdrawiam\n'.repeat(18_000)}`,
      `${'> \n \n'.repeat(40_000)}`,
      `${'On 1 wrote\n'.repeat(18_000)}`,
      `${'   > \n'.repeat(30_000)}`
    ]
    const start = Date.now()
    for (const text of runs) slimText(text, [text])
    expect(Date.now() - start).toBeLessThan(800)
  })
  it('slims many short lines below the cap quickly', () => {
    const text = `${'-- \n'.repeat(15_000)}${' \n'.repeat(15_000)}Best regards\nJan`
    const start = Date.now()
    slimText(text)
    expect(Date.now() - start).toBeLessThan(400)
  })
  it('leaves text above 64 KB unslimmed', () => {
    const text = `Fixed.\n\n> quoted\n${'x'.repeat(70_000)}`
    expect(slimText(text)).toBe(text)
  })
  it('still matches a closing divider line with long dashes', () => {
    expect(slimText(`Done.\n\n${'-'.repeat(20)} Original Message ${'-'.repeat(20)}\nold`)).toBe(
      `Done.\n\n${CUT_QUOTED}`
    )
  })
})
