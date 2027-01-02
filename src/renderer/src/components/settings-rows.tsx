/*
 * Shared row, header, snippet, mute list and small form helpers used across the Settings view and its section modules.
 */
import { Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { useApp } from '../store/app'

export const focusOnMount = (el: HTMLElement | null) => {
  el?.focus()
}

export const splitArgs = (s: string) =>
  (s.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^["']|["']$/g, ''))

export const copy = (text: string, what = 'Skopiowano do schowka.') =>
  void navigator.clipboard.writeText(text).then(
    () => useApp.getState().toast('ok', what),
    () => useApp.getState().toast('error', 'Nie udało się skopiować do schowka.')
  )

export const Head = ({ title, text, children }: { title: string; text: ReactNode; children?: ReactNode }) => (
  <div className="view-head">
    <div className="titles">
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
    {children && <div className="toolbar">{children}</div>}
  </div>
)

export const Option = ({
  title,
  text,
  stacked,
  children
}: {
  title: string
  text?: ReactNode
  stacked?: boolean
  children: ReactNode
}) => (
  <div className={stacked ? 'setting stacked' : 'setting'}>
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

export function MuteList({
  label,
  items,
  muted,
  onChange
}: {
  label: string
  items: Array<{ id: string; name: string }>
  muted: string[]
  onChange: (next: string[]) => void
}) {
  if (!items.length) return <span className="muted">—</span>
  return (
    <fieldset
      className="row"
      aria-label={label}
      style={{ flexWrap: 'wrap', gap: '8px 16px', border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      {items.map((item) => (
        <Checkbox
          key={item.id}
          isSelected={muted.includes(item.id)}
          onChange={(on) => onChange(on ? [...muted, item.id] : muted.filter((m) => m !== item.id))}
        >
          {item.name}
        </Checkbox>
      ))}
    </fieldset>
  )
}

export const Snippet = ({ label, text }: { label?: ReactNode; text: string }) => (
  <div className="col" style={{ gap: 4 }}>
    <div className="row">
      <span className="grow small muted">{label}</span>
      <Button variant="ghost" size="sm" onPress={() => copy(text)}>
        <Copy /> Kopiuj
      </Button>
    </div>
    <div className="output-box">{text}</div>
  </div>
)
