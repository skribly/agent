/*
 * The Skribly Agent mark, drawn by the Logo of @skribly/ui (kind `agent`), the same mark as ui.skribly.pl. The kit paints
 * the accent parts with --sk-accent, so the .agent-logo class (app.css) points that variable at the Agent's product
 * colour (--agent-mark, the kit token tool-agent): the mark looks the same under every theme and in light and dark.
 */
import { Logo as KitLogo } from '@skribly/ui'

export function Logo({ size = 22 }: { size?: number }) {
  return <KitLogo kind="agent" size={size} className="agent-logo" />
}
