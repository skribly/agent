/*
 * LaTeX formulas in rendered Markdown and in the answers of agents. mathExtension teaches marked to read them
 * (src/shared/math-text.ts says what is one), so a formula keeps its underscores and asterisks. In the HTML of a preview
 * a formula is a marked element with its source, which the Markdown component replaces with a drawn one.
 *
 * KaTeX draws them. It is loaded with the first formula and comes with its fonts from the app, so nothing is fetched from
 * the network (electron.vite.config.ts keeps only the woff2 fonts). A drawing lives in a shadow root: the blocks it is
 * made of would otherwise add line breaks to a text that is selected and copied. Its style sheet is shared by the
 * drawings and the document, where the fonts have to be declared.
 *
 * The text comes from an agent or a file, so it is untrusted: KaTeX builds the elements itself, no HTML string is
 * inserted, and with trust off a formula can hold no link, image, class or style of its own. The size of an element and
 * the number of macro steps are limited, and macros of one formula never reach another one. drawFormula answers false
 * for a text that is not valid LaTeX, and its source stays on screen.
 */
import type { KatexOptions, render } from 'katex'
import type { MarkedExtension, Tokens } from 'marked'
import { fenceAt, mathAt, type Formula } from '@shared/math-text'

interface Engine {
  render: typeof render
  styles: CSSStyleSheet
}

export const FORMULA_CLASS = 'math-source'

export const FORMULA_OPTIONS: KatexOptions = {
  trust: false,
  strict: 'ignore',
  throwOnError: true,
  errorColor: 'currentColor',
  maxSize: 40,
  maxExpand: 500
}

let engine: Engine | undefined
let loading: Promise<Engine> | undefined

export const formulaEngine = (): Engine | undefined => engine

const LAYOUT = '.katex-display{margin:0;padding-block:2px}.katex-display>.katex{white-space:normal}'

export function loadFormulaEngine(): Promise<Engine> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css?inline')]).then(
    ([katex, css]) => {
      const styles = new CSSStyleSheet()
      styles.replaceSync(css.default + LAYOUT)
      document.adoptedStyleSheets.push(styles)
      engine = { render: katex.render, styles }
      return engine
    },
    (error: unknown) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

export function drawFormula({ render: draw, styles }: Engine, tex: string, display: boolean, host: Element): boolean {
  const drawing = document.createElement('span')
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  try {
    draw(tex, drawing, { ...FORMULA_OPTIONS, displayMode: display })
    root.adoptedStyleSheets = [styles]
    root.replaceChildren(drawing)
    return true
  } catch {
    root.replaceChildren()
    return false
  }
}

const escaped = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const placeholder = ({ raw, tex, display }: Tokens.Generic): string =>
  `<span class="${FORMULA_CLASS}" data-tex="${escaped(tex)}"${display ? ' data-display="true"' : ''}>${escaped(raw)}</span>`

const token = (type: string, found: Formula | undefined): Tokens.Generic | undefined =>
  found && { type, text: found.raw, ...found }

export const mathExtension: MarkedExtension = {
  extensions: [
    {
      name: 'math',
      level: 'inline',
      start: (src) => /\$|\\[([]/.exec(src)?.index,
      tokenizer: (src, tokens) => token('math', mathAt(src, 0, tokens.at(-1)?.raw.at(-1) ?? '', true)),
      renderer: placeholder
    },
    {
      name: 'mathBlock',
      level: 'block',
      start: (src) => /\n {0,3}(?:\$\$|\\\[)/.exec(src)?.index,
      tokenizer(src) {
        const fence = fenceAt(src, 0)
        if (fence) return token('mathBlock', fence.math)
        const indent = /^ {0,3}(?=\$\$|\\\[)/.exec(src)?.[0]
        if (indent === undefined) return undefined
        const found = mathAt(src, indent.length, '', true)
        const end = found && /^[ \t]*(?:\n|$)/.exec(src.slice(indent.length + found.raw.length))?.[0]
        return end === undefined || !found ? undefined : token('mathBlock', { ...found, raw: indent + found.raw + end })
      },
      renderer: (block) => `<p>${placeholder(block)}</p>\n`
    }
  ]
}
