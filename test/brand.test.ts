/*
 * Tests for the Agent mark colour: the two values are pinned to the constants, the constants file names its
 * source, the mark and the icon generator use them, and the mark keeps 3:1 against the built-in surfaces.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tokens } from '@skribly/ui/tokens'
import { must } from './helpers/must'
import { AGENT_MARK, AGENT_MARK_VAR, agentMarkColour } from '@shared/brand'
import { BUILTIN_THEMES, contrast, highContrastVars, themeToVars } from '@shared/themes'

const read = (path: string) => readFileSync(path, 'utf8')

describe('Agent mark colour', () => {
  it('pins the light and the dark value of the design system token tool-agent', () => {
    expect(AGENT_MARK.light).toBe('#c2410c')
    expect(AGENT_MARK.dark).toBe('#fb923c')
    expect(AGENT_MARK.hc).toBe('#fdba74')
  })
  it('picks the value by scheme, with the dark value for dark and high contrast themes', () => {
    expect(agentMarkColour('light')).toBe(AGENT_MARK.light)
    expect(agentMarkColour('dark')).toBe(AGENT_MARK.dark)
    expect(BUILTIN_THEMES.map((t) => [t.type, agentMarkColour(themeToVars(t)['--scheme'])])).toEqual([
      ['light', AGENT_MARK.light],
      ['dark', AGENT_MARK.dark],
      ['hc', AGENT_MARK.dark]
    ])
  })
  it('uses the high contrast value on a dark scheme and keeps the light value on a light one', () => {
    expect(agentMarkColour('dark', true)).toBe('#fdba74')
    expect(agentMarkColour('light', true)).toBe(AGENT_MARK.light)
    expect(agentMarkColour('dark', false)).toBe(AGENT_MARK.dark)
    const hc = must(BUILTIN_THEMES.find((t) => t.type === 'hc'))
    expect(agentMarkColour(themeToVars(hc)['--scheme'], hc.type === 'hc')).toBe(AGENT_MARK.hc)
  })
  it('does not depend on the theme accent', () => {
    for (const theme of BUILTIN_THEMES)
      expect(agentMarkColour(themeToVars(theme)['--scheme'])).not.toBe(themeToVars(theme)['--accent'])
  })
  it('names its source file in the header of the constants file', () => {
    const header = read('src/shared/brand.ts').split('*/')[0]
    expect(header).toContain('skriblyUI/src/tokens/values.ts')
    expect(header).toContain('tool-agent')
  })
  it('draws the mark with the kit Logo of kind agent, coloured through the custom property, an alias of tool-agent', () => {
    const logo = read('src/renderer/src/components/Logo.tsx')
    expect(logo).toContain("from '@skribly/ui'")
    expect(logo).toContain('kind="agent"')
    expect(logo).not.toContain('<svg')
    const css = read('src/renderer/src/styles/app.css')
    expect(css).toContain(`${AGENT_MARK_VAR}: var(--sk-tool-agent);`)
    expect(css).toMatch(new RegExp(`\\.agent-logo \\{\\s*--sk-accent: var\\(${AGENT_MARK_VAR}\\);`))
    expect(read('src/shared/brand.ts')).not.toMatch(/#[0-9a-f]{6}/i)
    expect([tokens.light['tool-agent'], tokens.dark['tool-agent'], tokens.contrast['tool-agent']]).toEqual([
      AGENT_MARK.light,
      AGENT_MARK.dark,
      AGENT_MARK.hc
    ])
  })
  it('draws the icon files with the colour of the same token, read from the kit', () => {
    const script = read('scripts/icons.py')
    expect(script).toContain("AMBER = token('tool-agent')")
    expect(script).not.toMatch(/\(\d+, \d+, \d+, 255\)/)
  })
  it('keeps at least 3:1 against the surfaces the mark sits on, in every built-in theme', () => {
    for (const theme of BUILTIN_THEMES) {
      const vars = themeToVars(theme)
      const colour = agentMarkColour(vars['--scheme'], theme.type === 'hc')
      for (const key of ['--bg', '--activity', '--panel', '--elev'])
        expect(contrast(colour, vars[key]), `${theme.id} ${key}`).toBeGreaterThanOrEqual(3)
      const hc = highContrastVars(vars)
      const hcColour = agentMarkColour(vars['--scheme'], true)
      for (const key of ['--bg', '--activity'])
        expect(contrast(hcColour, hc[key]), `${theme.id} high contrast ${key}`).toBeGreaterThanOrEqual(3)
    }
  })
})
