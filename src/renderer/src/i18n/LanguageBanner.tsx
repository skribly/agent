/*
 * Displays translation download progress and offline language notices.
 * It is used by the localization interface to explain fallback and loading states.
 *
 * Status bar for translations: download progress and a note when offline. It is not translated itself
 * (data-no-i18n). The message is in Polish and in English, since the translation does not exist yet. Only a machine translated language shows it: Polish, English, the shipped
 * translations and the user's own languages are on the computer, so nothing is downloaded for them.
 */

import { Languages, WifiOff, X } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from './index'
import { languageLabel, languageNamePl } from './languages'
import { IconButton } from '@skribly/ui/actions'

export function offlineMessage(lang: string): { pl: string; en: string } {
  return {
    pl: `Brak internetu — tłumaczenie na ${languageNamePl(lang)} pobierze się po połączeniu. Pokazuję polski.`,
    en: `No internet connection — the ${languageLabel(lang)} translation will download once you are online. Showing Polish.`
  }
}

export function LanguageBanner() {
  const { lang, kind, offline, downloading, done, total, waiting } = useI18n()
  const [hidden, setHidden] = useState(false)
  const [seen, setSeen] = useState({ lang, offline })
  if (seen.lang !== lang || seen.offline !== offline) {
    setSeen({ lang, offline })
    setHidden(false)
  }
  if (kind !== 'machine') return null
  const box: React.CSSProperties = {
    position: 'fixed',
    insetInlineStart: 16,
    bottom: 'calc(var(--statusbar, 24px) + 14px)',
    zIndex: 200,
    maxWidth: 420,
    display: 'flex',
    gap: 10,
    alignItems: 'flex-start',
    padding: '10px 12px',
    borderRadius: 10,
    background: 'var(--elev)',
    borderTop: '1px solid var(--border)',
    borderInlineEnd: '1px solid var(--border)',
    borderBottom: '1px solid var(--border)',
    borderInlineStart: '1px solid var(--border)',
    boxShadow: 'var(--shadow)'
  }
  if (offline && waiting > 0 && !hidden) {
    const msg = offlineMessage(lang)
    return (
      <output
        data-no-i18n
        aria-live="polite"
        style={{ ...box, borderInlineStart: '3px solid var(--warn, var(--danger))' }}
      >
        <WifiOff size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <div className="grow small">
          <div>{msg.pl}</div>
          <div className="muted" style={{ marginTop: 4 }}>
            {msg.en}
          </div>
        </div>
        <IconButton label="Zamknij" tooltip={false} size="sm" onPress={() => setHidden(true)}>
          <X />
        </IconButton>
      </output>
    )
  }
  if (downloading && total >= 10) {
    const pct = Math.round((done / Math.max(1, total)) * 100)
    return (
      <output data-no-i18n style={{ ...box, alignItems: 'center' }}>
        <Languages size={16} />
        <span className="small">
          {languageLabel(lang)} · {pct}%
        </span>
        <div style={{ width: 90, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)', transition: 'width .2s' }} />
        </div>
      </output>
    )
  }
  return null
}
