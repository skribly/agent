/*
 * A sandboxed preview of HTML an agent wrote in a chat answer. Scripts stay off until the person turns them on;
 * the iframe never gets allow-same-origin, and a CSP in the document blocks network access. The Code view has its
 * own preview of HTML files; this component is only for a fenced html block or a full HTML document in a message.
 */
import { useMemo, useState } from 'react'
import { extractHtmlBlocks, htmlSandbox, previewSrcDoc } from '@shared/html-preview'
import { tr } from '../i18n'
import { Switch } from './ui'

export function HtmlPreview({ html, title = 'Podgląd HTML' }: { html: string; title?: string }) {
  const [allowScripts, setAllowScripts] = useState(false)
  const srcDoc = useMemo(() => previewSrcDoc(html, allowScripts), [html, allowScripts])
  return (
    <div className="html-msg-preview">
      <div className="html-msg-preview-bar">
        <span className="small muted grow">{tr('Podgląd bez skryptów, chyba że je włączysz')}</span>
        <Switch on={allowScripts} onChange={setAllowScripts} label={tr('Zezwól na skrypty')} />
      </div>
      <iframe
        className="html-msg-preview-frame"
        title={title}
        sandbox={htmlSandbox(allowScripts)}
        srcDoc={srcDoc}
        referrerPolicy="no-referrer"
      />
    </div>
  )
}

export function HtmlMessagePreview({ text }: { text: string }) {
  const blocks = useMemo(() => [...new Set(extractHtmlBlocks(text))], [text])
  if (!blocks.length) return null
  return (
    <div className="html-msg-list">
      {blocks.map((html) => (
        <details key={html} className="html-msg-item">
          <summary>
            {tr('Podgląd HTML')}
            {blocks.length > 1 ? ` ${blocks.indexOf(html) + 1}` : ''}
          </summary>
          <HtmlPreview html={html} title={tr('Podgląd HTML')} />
        </details>
      ))}
    </div>
  )
}
