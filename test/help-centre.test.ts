/*
 * The help menu and the Help view lead to the topic of the app in the help centre: the Polish page for the Polish
 * interface and the English one for every other language.
 */
import { describe, expect, it } from 'vitest'
import { helpCentreUrl } from '../src/renderer/src/lib/help-centre'

describe('the address of the help centre', () => {
  it('follows the language of the interface', () => {
    expect(helpCentreUrl('pl')).toBe('https://help.skribly.pl/pl/tematy/agent/')
    expect(['en', 'de', 'ar', 'pt-BR'].map(helpCentreUrl)).toEqual(
      Array.from({ length: 4 }, () => 'https://help.skribly.pl/topics/agent/')
    )
  })
})
