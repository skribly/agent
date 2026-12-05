/*
 * The product colour of the Skribly Agent mark: the light, the dark and the high contrast value.
 * Source: the design system's token files, `@skribly/ui/tokens`, key `tool-agent` (skriblyUI/src/tokens/values.ts), which
 * src/site/products.ts assigns to the product `agent`. Nothing is copied here: the values are read from the installed kit.
 * The high contrast value is used on a dark scheme only: a light theme with the high contrast switch keeps its light
 * surfaces and so the light value. The mark itself is the kit's Logo of kind `agent` (components/Logo.tsx), which takes
 * this colour whatever accent the user's theme sets; the rest of the interface keeps the theme accent. The icon files
 * (scripts/icons.py) read the light value from the same token file.
 */
import { tokens } from '@skribly/ui/tokens'

export const AGENT_MARK = {
  light: tokens.light['tool-agent'],
  dark: tokens.dark['tool-agent'],
  hc: tokens.contrast['tool-agent']
} as const

export const AGENT_MARK_VAR = '--agent-mark'

export function agentMarkColour(scheme: string, highContrast = false): string {
  if (scheme === 'light') return AGENT_MARK.light
  return highContrast ? AGENT_MARK.hc : AGENT_MARK.dark
}
