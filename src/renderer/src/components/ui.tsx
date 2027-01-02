/*
 * Contains shared renderer controls such as modals, empty states, badges, and toggles.
 * It is used throughout the application for consistent common interface elements.
 * RefInput is the kit's Input typed with the ref that React 19 passes to a function component as a plain prop (the
 * kit's InputProps leaves it out), for the fields that take focus when they appear (focusOnMount). Switch is the kit's
 * Switch without visible text, named by its label (aria-label), for the rows whose title already sits next to it.
 * Choice is the kit's Select (a React Aria listbox) in place of a native <select>, whose macOS popup opens far from
 * the control under the page zoom of the text size setting; its label is read by screen readers only, for the places
 * whose title already sits next to it. The list opens under the control and flips above it when there is no room.
 * Modal is the kit's Modal (React Aria: focus trapped inside, Escape and a click outside close it, focus goes back to
 * the opener), always open while mounted, as every caller mounts it only when it shows; on open it moves focus to the
 * first field of its body as the Agent's dialogs always did, unless a field took focus itself (focusOnMount).
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  type Ref
} from 'react'
import { createPortal } from 'react-dom'
import { Input, Select as KitSelect, Switch as KitSwitch, type InputProps } from '@skribly/ui/forms'
import type { AgentId, Severity } from '@shared/types'
import { renderMarkdown } from '../lib/markdown'
import { FORMULA_CLASS } from '../lib/math'
import { isMermaidClass } from '../lib/mermaid'
import { Formula } from './Formula'
import { MermaidBlock } from './MermaidBlock'
import { Modal as KitModal } from '@skribly/ui/overlays'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const visible = (el: HTMLElement): boolean => el.getClientRects().length > 0

export const onActivate =
  (action: () => void) =>
  (e: React.KeyboardEvent): void => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    action()
  }

export const focusOnMount = (el: HTMLElement | null): void => el?.focus()

export const RefInput = Input as ComponentType<InputProps & { ref?: Ref<HTMLInputElement> }>

function FocusFirst() {
  const mark = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const body = mark.current?.parentElement
    if (!body || body.contains(document.activeElement)) return
    ;[...body.querySelectorAll<HTMLElement>(FOCUSABLE)].find(visible)?.focus()
  }, [])
  return <span ref={mark} hidden />
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })
  const change = useCallback((open: boolean) => {
    if (!open) close.current()
  }, [])
  return (
    <KitModal
      isOpen
      onOpenChange={change}
      title={title}
      closeLabel="Zamknij"
      size={wide ? 'lg' : 'md'}
      {...(footer ? { footer } : {})}
    >
      <FocusFirst />
      {children}
    </KitModal>
  )
}

export function Empty({
  icon,
  title,
  text,
  children
}: {
  icon: ReactNode
  title: string
  text?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="big">{icon}</div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  )
}

const SEV_LABEL: Record<Severity, string> = {
  critical: 'krytyczny',
  high: 'wysoki',
  medium: 'średni',
  low: 'niski',
  info: 'info'
}
export const SeverityBadge = ({ severity }: { severity: Severity }) => (
  <span className={`badge sev-${severity}`}>{SEV_LABEL[severity]}</span>
)

export const AGENT_COLORS: Record<string, string> = {
  claude: '#D97757',
  codex: '#10A37F',
  cursor: '#7C8CF8',
  gemini: '#4C8DF6',
  opencode: '#E0A030',
  copilot: '#8B5CF6',
  aider: '#14B8A6',
  amp: '#F43F5E',
  droid: '#F97316',
  qwen: '#6366F1',
  goose: '#0EA5E9',
  crush: '#EC4899',
  kimi: '#22C55E',
  grok: '#94A3B8',
  antigravity: '#34A853',
  shell: '#667085'
}
const AGENT_LETTERS: Record<string, string> = {
  claude: 'C',
  codex: 'X',
  cursor: 'Cu',
  gemini: 'G',
  opencode: 'O',
  copilot: 'GH',
  aider: 'A',
  amp: 'Am',
  droid: 'D',
  qwen: 'Q',
  goose: 'Go',
  crush: 'Cr',
  kimi: 'K',
  grok: 'Gr',
  antigravity: 'Ag',
  shell: '$'
}
export const AGENT_NAMES: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor Agent',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  copilot: 'Copilot CLI',
  aider: 'Aider',
  amp: 'Amp',
  droid: 'Factory Droid',
  qwen: 'Qwen Code',
  goose: 'Goose',
  crush: 'Crush',
  kimi: 'Kimi CLI',
  grok: 'Grok Build',
  antigravity: 'Antigravity CLI',
  shell: 'Terminal'
}

const luminance = (hex: string): number | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return null
  const channel = (i: number): number => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

const legibleOn = (background: string): string => {
  const l = luminance(background)
  if (l === null) return '#fff'
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? '#fff' : '#000'
}

export const AgentAvatar = ({
  id,
  size = 22,
  color
}: {
  id: AgentId | 'shell' | `custom:${string}`
  size?: number
  color?: string
}) => {
  const background = color || AGENT_COLORS[id] || '#475569'
  const letter =
    AGENT_LETTERS[id] ||
    id
      .replace(/^custom:/, '')
      .slice(0, 2)
      .toUpperCase()
  return (
    <span
      className="agent-avatar"
      aria-hidden="true"
      data-letter={letter}
      style={{ background, color: legibleOn(background), width: size, height: size, fontSize: size * 0.45 }}
    />
  )
}

export interface ChoiceOption<V extends string = string> {
  value: V
  label: string
  description?: string
  disabled?: boolean
}

export function Choice<V extends string = string>({
  value,
  options,
  onChange,
  label,
  id,
  disabled,
  placeholder,
  className,
  style
}: {
  value: V | undefined
  options: ReadonlyArray<ChoiceOption<V>>
  onChange: (value: V) => void
  label: string
  id?: string
  disabled?: boolean
  placeholder?: string
  className?: string
  style?: CSSProperties
}) {
  return (
    <KitSelect
      id={id}
      className={className ? `choice ${className}` : 'choice'}
      style={style}
      label={<span className="sr-only">{label}</span>}
      placeholder={placeholder}
      items={options.map((o) => ({ id: o.value, label: o.label, description: o.description, isDisabled: o.disabled }))}
      selectedKey={value ?? null}
      isDisabled={disabled}
      onSelectionChange={(key) => key !== null && onChange(String(key) as V)}
    />
  )
}

interface Slot {
  host: HTMLElement
  replaced: Element
  content: ReactNode
}

const DRAWN = new RegExp(`language-mermaid|${FORMULA_CLASS}`, 'i')

function drawnSlots(root: HTMLElement): Slot[] {
  const diagrams = Array.from(root.querySelectorAll('pre > code'))
    .filter((code) => isMermaidClass(code.className))
    .flatMap((code): Slot[] => {
      const pre = code.parentElement
      const content = <MermaidBlock source={code.textContent ?? ''} />
      return pre ? [{ host: document.createElement('div'), replaced: pre, content }] : []
    })
  const formulas = Array.from(root.querySelectorAll<HTMLElement>(`.${FORMULA_CLASS}`), (span) => ({
    host: document.createElement('span'),
    replaced: span,
    content: (
      <Formula raw={span.textContent ?? ''} tex={span.dataset.tex ?? ''} display={span.dataset.display === 'true'} />
    )
  }))
  return [...diagrams, ...formulas]
}

export function Markdown({ text }: { text: string }) {
  const root = useRef<HTMLDivElement>(null)
  const html = useMemo(() => renderMarkdown(text), [text])
  const [slots, setSlots] = useState<Slot[]>([])
  useLayoutEffect(() => {
    const found = root.current && DRAWN.test(html) ? drawnSlots(root.current) : []
    for (const { host, replaced } of found) replaced.replaceWith(host)
    setSlots((old) => (old.length || found.length ? found : old))
    return () => {
      for (const { host, replaced } of found) host.replaceWith(replaced)
    }
  }, [html])
  return (
    <>
      <div ref={root} className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
      {slots.map(({ host, content }, i) => createPortal(content, host, String(i)))}
    </>
  )
}

export const Spinner = () => <span className="spinner" role="status" aria-label="Ładowanie" />

export const Switch = ({
  on,
  onChange,
  disabled,
  label
}: {
  on: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
}) => (
  <KitSwitch className="switch-bare" isSelected={on} onChange={onChange} isDisabled={disabled} aria-label={label}>
    {null}
  </KitSwitch>
)
