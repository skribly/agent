/*
 * One LaTeX formula, drawn by KaTeX (lib/math.ts), and the text of an agent's answer with its formulas drawn. KaTeX adds
 * MathML for a screen reader. The LaTeX source stays in the page out of sight, so a selection that is copied or quoted
 * holds the source and not the scattered letters of the drawing. Until the renderer is loaded, and when the source is
 * not valid LaTeX, the source is what is shown. A formula wider than its place scrolls sideways, and only then it is a
 * stop of the Tab key.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react'
import { splitMath, type Formula as Source } from '@shared/math-text'
import { tr } from '../i18n/current'
import { drawFormula, formulaEngine, loadFormulaEngine } from '../lib/math'

const scrollArea = (): HTMLAttributes<HTMLElement> => ({
  tabIndex: 0,
  role: 'group',
  'aria-label': tr('Wzór matematyczny')
})

export const Formula = memo(function Formula({ raw, tex, display }: Source) {
  const box = useRef<HTMLSpanElement>(null)
  const host = useRef<HTMLSpanElement>(null)
  const [engine, setEngine] = useState(formulaEngine)
  const [drawn, setDrawn] = useState(false)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (engine) return undefined
    let alive = true
    loadFormulaEngine().then(
      (loaded) => alive && setEngine(loaded),
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [engine])
  useLayoutEffect(() => {
    if (engine && host.current) setDrawn(drawFormula(engine, tex, display, host.current))
  }, [engine, tex, display])
  useEffect(() => {
    const el = box.current
    if (!el || !drawn || !display) return undefined
    const observer = new ResizeObserver(() => setWide(el.scrollWidth > el.clientWidth))
    observer.observe(el)
    if (host.current) observer.observe(host.current)
    return () => observer.disconnect()
  }, [drawn, display])
  return (
    <span
      ref={box}
      className={drawn ? `formula${display ? ' formula-block' : ''}` : undefined}
      data-formula=""
      data-no-i18n
      {...(drawn && display && wide ? scrollArea() : {})}
    >
      <span className={drawn ? 'formula-source' : undefined} aria-hidden={drawn || undefined}>
        {raw}
      </span>
      <span ref={host} />
    </span>
  )
})

export function AnswerText({ text }: { text: string }) {
  const parts = useMemo(() => {
    let from = 0
    return splitMath(text).map((part) => {
      const at = from
      from += typeof part === 'string' ? part.length : part.raw.length
      return { at, part }
    })
  }, [text])
  return parts.map(({ at, part }) => (typeof part === 'string' ? part : <Formula key={at} {...part} />))
}
