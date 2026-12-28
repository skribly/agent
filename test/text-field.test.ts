/*
 * The back and forward shortcut leaves Alt+Shift+arrow to fields, the code editor and the terminal, where it selects
 * text or belongs to the program in the pane.
 */
import { expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ isMac: true }))
const { inTextField } = await import('../src/renderer/src/lib/shortcuts')

const element = (matching: string): EventTarget =>
  ({
    closest: (selector: string) => (selector.split(', ').includes(matching) ? {} : null)
  }) as unknown as EventTarget

it('knows a place where text is edited', () => {
  for (const place of ['input', 'textarea', '[contenteditable="true"]', '.monaco-editor', '.xterm'])
    expect({ place, field: inTextField(element(place)) }).toEqual({ place, field: true })
  expect(inTextField(element('button'))).toBe(false)
  expect(inTextField({} as EventTarget)).toBe(false)
  expect(inTextField(null)).toBe(false)
})
