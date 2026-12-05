/*
 * This component connects an xterm terminal to a session in the main process.
 * It restores buffered output, forwards input and resizing, and applies the current theme.
 *
 * Reopening a session replays its last output. Fitting is skipped while the element is hidden.
 */
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import { useEffect, useEffectEvent, useRef } from 'react'
import { api, on } from '../lib/api'
import { xtermTheme } from '../lib/theme'
import { useApp, useReduceMotion } from '../store/app'

const termFontSize = (size: number): number => Math.max(11, size - 0.5)

export function TerminalView({ id, onFocus }: { id: string; onFocus?: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal>(undefined)
  const theme = useApp((s) => s.theme)
  const fontSize = useApp((s) => s.settings?.fontSize || 13)
  const reduceMotion = useReduceMotion()
  const startOptions = useEffectEvent(() => ({ fontSize: termFontSize(fontSize), cursorBlink: !reduceMotion }))
  const focused = useEffectEvent(() => onFocus?.())

  useEffect(() => {
    const element = host.current
    if (!element) return
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace",
      ...startOptions(),
      lineHeight: 1.2,
      allowProposedApi: true,
      scrollback: 8000,
      theme: xtermTheme(useApp.getState().theme),
      macOptionIsMeta: true
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, uri) => void api.openExternal(uri)))
    term.open(element)
    termRef.current = term
    let ready = false
    const queue: string[] = []
    const off = on('term:data', (p) => {
      if (p.id !== id) return
      if (ready) term.write(p.data)
      else queue.push(p.data)
    })
    void api.termBuffer(id).then((buffer) => {
      term.write(buffer)
      ready = true
      queue.length = 0
      return undefined
    })
    term.onData((data) => void api.termWrite(id, data))
    const focusOff = term.textarea
      ? (term.textarea.addEventListener('focus', () => focused()), () => undefined)
      : () => undefined
    const doFit = () => {
      try {
        fit.fit()
        void api.termResize(id, term.cols, term.rows)
      } catch {}
    }
    const observer = new ResizeObserver(() => requestAnimationFrame(doFit))
    observer.observe(element)
    setTimeout(doFit, 30)
    return () => {
      off()
      focusOff()
      observer.disconnect()
      term.dispose()
    }
  }, [id])

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = xtermTheme(theme)
  }, [theme])

  useEffect(() => {
    if (termRef.current) termRef.current.options.cursorBlink = !reduceMotion
  }, [reduceMotion])

  return <div className="term-host" ref={host} role="presentation" onMouseDown={onFocus} />
}
