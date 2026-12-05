/*
 * Settings, "Language and translation": the interface language select and "Translate the Agent", where a user adds
 * or fixes a language without a build.
 *
 * Every language shows how complete it is (texts of its own, over the texts of en.json). A shipped language can be
 * fixed, a machine translated one turned into an editable user language with one click (the whole interface is
 * translated first, so its strings become the starting point), and a new one started from nothing. The template is
 * exported as JSON (with the English beside every key) or as gettext PO; a filled file is imported through the same
 * check the shipped files pass, with a clear list of problems, and a file with an error is not installed. The table
 * edits missing or wrong texts with a search, a filter and the English source beside each one; a text left empty
 * falls back to the shipped translation and then to English. A save applies at once and lives in the data folder, so
 * an update keeps it. Source keys and texts are kept out of the DOM translator (data-no-i18n).
 */

import { Download, FileUp, Languages, Pencil, Plus, RefreshCw, Save, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  checkTranslation,
  hasErrors,
  languagePo,
  languageTemplate,
  parseLanguageFile,
  type TranslationProblem
} from '@shared/i18n-check'
import { isLangCode } from '@shared/i18n'
import { isPluralKey, requiredCategories } from '@shared/i18n-plural'
import type { Settings, UserLanguage } from '@shared/types'
import { isShipped, SHIPPED_LANGUAGES } from '@shared/ui-language'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { Pagination } from '@skribly/ui/navigation'
import { Tooltip } from '@skribly/ui/overlays'
import { currentLanguage, tr } from '../i18n/current'
import { languageKind, refreshTranslations, useUserLanguages, userLanguagesChanged } from '../i18n'
import { LanguageSelect } from '../i18n/LanguagePicker'
import { LANGUAGES, languageLabel } from '../i18n/languages'
import { loadLocale } from '../i18n/locales'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Choice } from './ui'

const DOCS_LANGUAGES = 'https://github.com/skribly/agent/blob/main/.docs/how-to/languages.md'
const PAGE = 30
const EDITABLE: string[] = SHIPPED_LANGUAGES.filter((c) => c !== 'pl' && c !== 'en')
const NONE: Record<string, string> = {}
type Filter = 'all' | 'missing' | 'mine'

const useSource = () => {
  const [en, setEn] = useState<Record<string, string>>({})
  useEffect(() => {
    void loadLocale('en').then(setEn)
  }, [])
  return en
}

function problemText(p: TranslationProblem): string {
  const where = p.key ? `„${p.key.length > 70 ? `${p.key.slice(0, 70)}…` : p.key}”: ` : ''
  if (p.kind === 'format') return tr('Plik nie jest obiektem z tekstami.')
  if (p.kind === 'extra') return `${where}${tr('tego tekstu nie ma w aplikacji, zostanie pominięty')}`
  if (p.kind === 'type') return `${where}${tr('wartość nie jest tekstem')}`
  if (p.kind === 'placeholders') return `${where}${tr('inne znaczniki niż w źródle')} (${p.detail})`
  if (p.kind === 'plural') return `${where}${tr('liczba mnoga wymaga form')} ${p.detail?.replace(/^needs /, '')}`
  return `${where}${tr('brak tłumaczenia')}`
}

function Completeness({
  code,
  done,
  total,
  active,
  onPick
}: {
  code: string
  done: number
  total: number
  active: boolean
  onPick: () => void
}) {
  const pct = total ? Math.floor((done / total) * 100) : 0
  const kind = languageKind(code)
  return (
    <button type="button" className="translate-lang" aria-pressed={active} onClick={onPick}>
      <span className="translate-lang-head">
        <strong lang={code} data-no-i18n>
          {languageLabel(code)}
        </strong>
        <span className="small muted" data-no-i18n>
          {pct}%
        </span>
      </span>
      <span className="translate-meter" aria-hidden="true">
        <span style={{ inlineSize: `${pct}%` }} />
      </span>
      <span className="tiny muted">
        {kind === 'machine'
          ? tr('tłumaczenie maszynowe')
          : kind === 'user'
            ? tr('Twoje tłumaczenie')
            : isShipped(code)
              ? tr('wbudowany')
              : ''}{' '}
        · {done} / {total}
      </span>
    </button>
  )
}

export function TranslateAgent() {
  const en = useSource()
  const users = useUserLanguages((s) => s.list)
  const settings = useApp((s) => s.settings)
  const saveSettings = useApp((s) => s.saveSettings)
  const [code, setCode] = useState(() => {
    const now = currentLanguage()
    return now !== 'pl' && now !== 'en' ? now : 'de'
  })
  const [shipped, setShipped] = useState<Record<string, Record<string, string>>>({})
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(1)
  const [report, setReport] = useState<{ ok: boolean; lines: string[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [adding, setAdding] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void Promise.all(EDITABLE.map(async (c) => [c, await loadLocale(c)] as const)).then((pairs) =>
      setShipped(Object.fromEntries(pairs))
    )
  }, [])
  const pick = (next: string) => {
    setCode(next)
    setDraft({})
    setPage(1)
    setConfirmDelete(false)
  }

  const keys = useMemo(() => Object.keys(en), [en])
  const total = keys.length
  const own = users.find((u) => u.code === code)
  const base = shipped[code] ?? NONE
  const valueOf = (key: string): string => draft[key] ?? own?.strings[key] ?? base[key] ?? ''
  const languages = [...EDITABLE, ...users.map((u) => u.code).filter((c) => !isShipped(c))]
  if (!languages.includes(code)) languages.push(code)
  const doneOf = (c: string): number => {
    const strings = { ...shipped[c], ...users.find((u) => u.code === c)?.strings }
    return keys.filter((k) => strings[k]?.trim()).length
  }

  const rowCheck = useMemo(() => {
    const entries = Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim()))
    return checkTranslation(en, entries, code)
  }, [draft, en, code])
  const rowProblems = new Map(rowCheck.problems.filter((p) => p.key).map((p) => [p.key as string, p]))

  const q = query.trim().toLocaleLowerCase()
  const rows = keys.filter((k) => {
    const mine = own?.strings[k] !== undefined || draft[k] !== undefined
    const value = valueOf(k)
    if (filter === 'missing' && value.trim()) return false
    if (filter === 'mine' && !mine) return false
    if (!q) return true
    return [k, en[k], value].some((t) => t.toLocaleLowerCase().includes(q))
  })
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const shown = rows.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE)
  const dirty = Object.keys(draft).length > 0

  const save = async (strings: Record<string, string>, from: UserLanguage['from'], name?: string) => {
    const clean = Object.fromEntries(Object.entries(strings).filter(([k, v]) => v.trim() && v !== base[k]))
    const saved = await attempt(() =>
      api.i18nUserLanguageSave({
        code,
        name: name ?? own?.name ?? languageLabel(code),
        strings: clean,
        updated: new Date().toISOString(),
        from: own?.from ?? from
      })
    )
    if (saved) {
      setDraft({})
      await userLanguagesChanged(code)
    }
    return saved
  }

  const saveDraft = () => {
    const merged = { ...own?.strings }
    for (const [k, v] of Object.entries(draft)) {
      if (v.trim()) merged[k] = v
      else delete merged[k]
    }
    void save(merged, isShipped(code) ? 'shipped' : 'new')
  }

  const exportFile = async (format: 'json' | 'po') => {
    const existing = { ...base, ...own?.strings }
    const name = own?.name ?? languageLabel(code)
    const content = format === 'po' ? languagePo(en, code, name, existing) : languageTemplate(en, code, name, existing)
    const file = await attempt(() => api.i18nExportFile(`skribly-agent-${code}.${format}`, content))
    if (file) setReport({ ok: true, lines: [`${tr('Zapisano szablon')}: ${file}`] })
  }

  const importFile = async (file: File) => {
    try {
      const parsed = parseLanguageFile(await file.text(), file.name)
      const target = parsed.code && isLangCode(parsed.code) ? parsed.code : code
      const check = checkTranslation(en, parsed.strings, target)
      const lines = check.problems.slice(0, 200).map(problemText)
      if (check.problems.length > 200) lines.push(`… ${check.problems.length - 200}`)
      if (hasErrors(check)) {
        setReport({
          ok: false,
          lines: [`${tr('Plik nie został zainstalowany. Popraw błędy i zaimportuj go jeszcze raz.')}`, ...lines]
        })
        return
      }
      if (target !== code) pick(target)
      const saved = await attempt(() =>
        api.i18nUserLanguageSave({
          code: target,
          name: parsed.name || languageLabel(target),
          strings: check.strings,
          updated: new Date().toISOString(),
          from: 'file'
        })
      )
      if (!saved) return
      await userLanguagesChanged(target)
      setReport({
        ok: true,
        lines: [
          `${tr('Zainstalowano')} ${languageLabel(target)}: ${check.translated} / ${check.total}. ${tr('Brakujące teksty pokażą się po angielsku.')}`,
          ...lines
        ]
      })
    } catch (e) {
      setReport({ ok: false, lines: [`${tr('Nie da się odczytać pliku')}: ${(e as Error).message}`] })
    }
  }

  const makeEditable = async () => {
    if (!(await api.i18nOnline().catch(() => false))) {
      setReport({ ok: false, lines: [tr('Brak internetu')] })
      return
    }
    setBusy(tr('Tłumaczę cały interfejs…'))
    try {
      const cached = await api.i18nCache(code).catch(() => ({}) as Record<string, string>)
      const strings: Record<string, string> = { ...cached }
      const missing = keys.filter((k) => !strings[k] && !isPluralKey(k))
      const step = async (i: number): Promise<void> => {
        if (i >= missing.length) return
        Object.assign(strings, await api.i18nTranslate(code, missing.slice(i, i + 60)).catch(() => ({})))
        setBusy(`${tr('Tłumaczę cały interfejs…')} ${Math.min(100, Math.round(((i + 60) / missing.length) * 100))}%`)
        await step(i + 60)
      }
      await step(0)
      const check = checkTranslation(
        en,
        Object.fromEntries(keys.filter((k) => strings[k]).map((k) => [k, strings[k]])),
        code
      )
      await save(check.strings, 'machine')
      setReport({
        ok: true,
        lines: [`${tr('Gotowe: teraz możesz poprawiać ten język')} (${check.translated} / ${check.total}).`]
      })
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!confirmDelete) return setConfirmDelete(true)
    await attempt(() => api.i18nUserLanguageDelete(code))
    setConfirmDelete(false)
    await userLanguagesChanged(code)
  }

  const add = () => {
    const next = adding.trim()
    if (!isLangCode(next)) return
    setAdding('')
    pick(next)
    setReport(null)
  }

  const kind = languageKind(code)
  const categories = requiredCategories(code).join(', ')

  return (
    <div className="translate-agent">
      <fieldset className="translate-langs" aria-label={tr('Języki do tłumaczenia')}>
        {languages.map((c) => (
          <Completeness
            key={c}
            code={c}
            done={doneOf(c)}
            total={total}
            active={c === code}
            onPick={() => (pick(c), setReport(null))}
          />
        ))}
      </fieldset>

      <div className="translate-toolbar">
        <Input
          aria-label="Kod nowego języka"
          placeholder="Nowy język: kod, np. nl, sv, ko"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          list="translate-codes"
          style={{ maxInlineSize: 240 }}
        />
        <datalist id="translate-codes" data-no-i18n>
          {LANGUAGES.filter((l) => l.code !== 'pl').map((l) => (
            <option key={l.code} value={l.code}>
              {l.native}
            </option>
          ))}
        </datalist>
        <Button variant="outline" isDisabled={!isLangCode(adding.trim())} onPress={add}>
          <Plus /> Dodaj język
        </Button>
      </div>

      <div className="card col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Languages size={16} aria-hidden="true" />
          <strong lang={code} data-no-i18n>
            {languageLabel(code)}
          </strong>
          <span className="muted small">
            {doneOf(code)} / {total}
          </span>
          <span className="grow" />
          {settings?.language !== code && (
            <Button variant="ghost" size="sm" onPress={() => void attempt(() => saveSettings({ language: code }))}>
              Używaj tego języka
            </Button>
          )}
        </div>
        <div className="translate-toolbar">
          <Button variant="outline" size="sm" onPress={() => void exportFile('json')}>
            <Download /> Szablon JSON
          </Button>
          <Button variant="outline" size="sm" onPress={() => void exportFile('po')}>
            <Download /> Szablon PO
          </Button>
          <Button variant="outline" size="sm" onPress={() => fileInput.current?.click()}>
            <FileUp /> Importuj plik…
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,.po,application/json,text/x-gettext-translation"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void importFile(file)
            }}
          />
          {kind === 'machine' && (
            <Button variant="outline" size="sm" isDisabled={!!busy} onPress={() => void makeEditable()}>
              <Wand2 /> Zrób z tego tłumaczenie do edycji
            </Button>
          )}
          {kind === 'machine' && (
            <Tooltip content="Usuwa pobrane tłumaczenia tego języka i pobiera je od nowa">
              <Button
                variant="ghost"
                size="sm"
                isDisabled={!!busy}
                onPress={() =>
                  void (code === currentLanguage() ? refreshTranslations() : attempt(() => api.i18nClear(code)))
                }
              >
                <RefreshCw /> Odśwież tłumaczenia
              </Button>
            </Tooltip>
          )}
          {own && (
            <Button variant="outline" size="sm" onPress={() => void remove()}>
              <Trash2 /> {confirmDelete ? tr('Kliknij jeszcze raz, żeby usunąć') : tr('Usuń moje poprawki')}
            </Button>
          )}
          {busy && <output className="small muted">{busy}</output>}
        </div>
        {report && (
          <ul
            className={`translate-problems ${report.ok ? 'ok' : ''}`}
            role={report.ok ? 'status' : 'alert'}
            data-no-i18n
          >
            {report.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}

        <div className="translate-toolbar">
          <Input
            aria-label="Szukaj w tekstach"
            placeholder="Szukaj w tekstach…"
            value={query}
            onChange={(e) => (setQuery(e.target.value), setPage(1))}
            style={{ maxInlineSize: 280 }}
          />
          <Choice
            label="Które teksty"
            value={filter}
            onChange={(value: Filter) => (setFilter(value), setPage(1))}
            options={[
              { value: 'all', label: 'Wszystkie' },
              { value: 'missing', label: 'Brakujące' },
              { value: 'mine', label: 'Moje poprawki' }
            ]}
          />
          <span className="small muted">
            {rows.length} {tr('tekstów')}
          </span>
          <span className="grow" />
          <Button isDisabled={!dirty || hasErrors(rowCheck)} onPress={saveDraft}>
            <Save /> Zapisz
          </Button>
        </div>

        <table className="translate-table">
          <thead>
            <tr>
              <th style={{ inlineSize: '45%' }}>Źródło (angielski)</th>
              <th>Tłumaczenie</th>
            </tr>
          </thead>
          <tbody data-no-i18n>
            {shown.map((key) => {
              const problem = rowProblems.get(key)
              const value = valueOf(key)
              return (
                <tr key={key} className={problem ? 'bad' : value.trim() ? '' : 'missing'}>
                  <td className="source">
                    <span lang="en">{en[key]}</span>
                    <small lang="pl">{key}</small>
                  </td>
                  <td>
                    <textarea
                      lang={code}
                      dir="auto"
                      aria-label={`${tr('Tłumaczenie')}: ${en[key]}`}
                      rows={Math.min(4, Math.max(1, Math.ceil(Math.max(value.length, en[key].length) / 48)))}
                      value={value}
                      placeholder={en[key]}
                      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                    />
                    {isPluralKey(key) && <span className="tiny muted">ICU: {categories}</span>}
                    {problem && <span className="translate-row-note">{problemText(problem)}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {pages > 1 && (
          <Pagination
            label={tr('Strony tekstów')}
            page={Math.min(page, pages)}
            pageCount={pages}
            onChange={setPage}
            previousLabel={tr('Poprzednia')}
            nextLabel={tr('Następna')}
            pageLabel={(p) => `${tr('Strona')} ${p}`}
            statusLabel={(p, n) => `${tr('Strona')} ${p} / ${n}`}
          />
        )}
      </div>
      <p className="small muted">
        <Pencil size={12} aria-hidden="true" /> Gotowy język możesz oddać projektowi: wyeksportuj szablon JSON i wyślij
        go jako pull request albo zgłoszenie.{' '}
        <button type="button" className="link" onClick={() => void api.openExternal(DOCS_LANGUAGES)}>
          Jak to zrobić
        </button>
      </p>
    </div>
  )
}

export function LanguageSettings({ settings }: { settings: Settings }) {
  const saveSettings = useApp((s) => s.saveSettings)
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Język i tłumaczenie</h1>
          <p>
            Języki wbudowane działają bez internetu. Pozostałe tłumaczą się maszynowo z internetu i zostają zapisane do
            pracy offline. Zmiana działa od razu w całej aplikacji, także w menu i powiadomieniach.
          </p>
        </div>
      </div>
      <div className="card col" style={{ gap: 10, marginBlockEnd: 18 }}>
        <strong>Język interfejsu</strong>
        <LanguageSelect
          value={settings.language || 'pl'}
          onChange={(language) => void attempt(() => saveSettings({ language }))}
        />
      </div>
      <h3 style={{ margin: '0 0 6px' }}>Przetłumacz Agenta</h3>
      <p className="muted small" style={{ marginBlockStart: 0 }}>
        Dodaj własny język albo popraw istniejący, bez budowania aplikacji. Twoje tłumaczenia są w katalogu danych i
        zostają po aktualizacji; czego brakuje, pokaże się po angielsku.
      </p>
      <TranslateAgent />
    </>
  )
}
