/*
 * Renders a compact multi-agent harness status bar pill strip in the Electron
 * renderer, surfacing running/waiting sessions, active file conflicts, and daily
 * USD budget utilization from HarnessStatusInput.
 */
import { buildHarnessStatusView, type HarnessStatusInput } from '@shared/harness-status-view'

const TONE_CLASS: Record<'neutral' | 'accent' | 'warning' | 'danger', string> = {
  neutral: 'harness-pill harness-pill-neutral',
  accent: 'harness-pill harness-pill-accent',
  warning: 'harness-pill harness-pill-warning',
  danger: 'harness-pill harness-pill-danger'
}

export function HarnessStatusBar({ status, locale = 'en' }: { status: HarnessStatusInput; locale?: 'pl' | 'en' }) {
  const view = buildHarnessStatusView(status, locale)
  return (
    <output
      aria-label={locale === 'pl' ? 'Stan harnessa agentow' : 'Agent harness status'}
      data-tone={view.tone}
      className="harness-status-bar"
    >
      {view.pills.map((pill) => (
        <span key={pill.id} data-pill={pill.id} className={TONE_CLASS[pill.tone]}>
          {pill.label}
        </span>
      ))}
    </output>
  )
}
