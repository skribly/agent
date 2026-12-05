/*
 * Settings → "Import i eksport": export of the person's own data as one archive, import of such an archive with a
 * shown plan (tick what to take, keep mine or take theirs for what differs), and import from other tools (Herdr and
 * the agents' own files) always through a preview first. Every control is a native checkbox, select or button, so
 * the whole page works by keyboard. Nothing is written until the person presses the import button.
 */
import { useEffect, useState } from 'react'
import type {
  ArchivePreview,
  ArchiveResult,
  ExportResult,
  ExportSection,
  ExportSectionInfo,
  SessionPreset,
  SourceInfo,
  SourcePreview,
  SourceResult,
  TransferChange,
  TransferChoice
} from '@shared/transfer'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { Choice } from './ui'

const SECTION_TITLES: Record<ExportSection, string> = {
  projects: 'Projekty i ich ustawienia',
  pipelines: 'Potoki z układem',
  extensions: 'Rozszerzenia: reguły, prompty, skille, MCP z przełącznikami',
  settings: 'Ustawienia aplikacji',
  tasks: 'Lista zadań',
  usage: 'Liczby zużycia'
}

const STATUS_TEXT: Record<string, string> = {
  new: 'nowe',
  differs: 'inne niż u Ciebie',
  same: 'takie samo',
  info: 'informacja',
  blocked: 'pominięte',
  exists: 'już jest'
}

function Check({
  checked,
  disabled,
  onChange,
  children
}: {
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
  children: React.ReactNode
}) {
  return (
    <Checkbox style={{ padding: '4px 0' }} isSelected={checked} isDisabled={disabled} onChange={onChange}>
      {children}
    </Checkbox>
  )
}

const Muted = ({ children }: { children: React.ReactNode }) => (
  <span style={{ color: 'var(--muted)', fontSize: 12, display: 'block', overflowWrap: 'anywhere' }}>{children}</span>
)

function Export() {
  const [sections, setSections] = useState<ExportSectionInfo[]>([])
  const [on, setOn] = useState<Set<ExportSection>>(new Set())
  const [result, setResult] = useState<ExportResult>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void api.transferSections().then((list) => {
      setSections(list)
      setOn(new Set(list.filter((s) => s.count > 0).map((s) => s.id)))
      return undefined
    })
  }, [])
  const run = async () => {
    setBusy(true)
    const done = await attempt(() => api.transferExport([...on]))
    setBusy(false)
    if (done) setResult(done)
  }
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
      <h2 style={{ marginTop: 0 }}>Eksport Twoich danych</h2>
      <p style={{ color: 'var(--muted)' }}>
        Jedno archiwum ZIP z plikami JSON i plikiem manifest.json. Nie trafiają do niego tokeny, hasła, klucze API,
        wartości zmiennych środowiskowych serwerów MCP (zostają same nazwy) ani nic z dzienników sesji agentów.
      </p>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 600, marginBottom: 4 }}>Co ma trafić do archiwum</legend>
        {sections.map((s) => (
          <Check
            key={s.id}
            checked={on.has(s.id)}
            onChange={(v) => setOn((cur) => new Set(v ? [...cur, s.id] : [...cur].filter((x) => x !== s.id)))}
          >
            {SECTION_TITLES[s.id]}
            <Muted>{`Pozycji: ${s.count}`}</Muted>
          </Check>
        ))}
      </fieldset>
      <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button isDisabled={!on.size || busy} onPress={() => void run()}>
          Eksportuj…
        </Button>
        {result && (
          <output>
            Zapisano {result.file}{' '}
            <Button variant="outline" onPress={() => void api.revealPath(result.file)}>
              Pokaż w folderze
            </Button>
          </output>
        )}
      </div>
    </div>
  )
}

function ArchiveImport() {
  const [preview, setPreview] = useState<ArchivePreview>()
  const [take, setTake] = useState<Set<string>>(new Set())
  const [choices, setChoices] = useState<Record<string, TransferChoice>>({})
  const [result, setResult] = useState<ArchiveResult>()
  const pick = async () => {
    const p = await attempt(() => api.transferImportPick())
    if (!p) return
    setPreview(p)
    setResult(undefined)
    setTake(new Set(p.changes.filter((c) => c.status === 'new').map((c) => c.id)))
    setChoices({})
  }
  const apply = async () => {
    if (!preview) return
    const done = await attempt(() => api.transferImportApply({ file: preview.file, take: [...take], choices }))
    if (done) {
      setResult(done)
      setPreview(undefined)
      void useApp.getState().refreshProjects()
    }
  }
  const groups = preview ? [...new Set(preview.changes.map((c) => c.section))] : []
  const row = (c: TransferChange) => {
    const pickable = c.status === 'new' || c.status === 'differs'
    return (
      <div key={c.id}>
        <Check
          checked={take.has(c.id)}
          disabled={!pickable}
          onChange={(v) => setTake((cur) => new Set(v ? [...cur, c.id] : [...cur].filter((x) => x !== c.id)))}
        >
          {c.label} <em style={{ color: 'var(--muted)' }}>({STATUS_TEXT[c.status]})</em>
          {c.detail && <Muted>{c.detail}</Muted>}
          {c.note && <Muted>{c.note}</Muted>}
        </Check>
        {c.status === 'differs' && take.has(c.id) && (
          <div className="row" style={{ marginInlineStart: 26, fontSize: 12, gap: 6 }}>
            <span aria-hidden="true">Co zrobić:</span>
            <Choice
              label="Co zrobić:"
              value={choices[c.id] ?? 'keep'}
              onChange={(value: TransferChoice) => setChoices((cur) => ({ ...cur, [c.id]: value }))}
              options={[
                { value: 'keep', label: 'Zostaw moje' },
                { value: 'take', label: 'Weź ich (kopia zapasowa moich zostaje)' }
              ]}
            />
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
      <h2 style={{ marginTop: 0 }}>Import z archiwum</h2>
      <p style={{ color: 'var(--muted)' }}>
        Wczytaj archiwum z innego komputera. Najpierw zobaczysz, co jest w środku i co by się zmieniło. Nic nie jest
        nadpisywane bez Twojego wyboru, a zastępowane dane trafiają najpierw do kopii zapasowej.
      </p>
      <Button variant="outline" onPress={() => void pick()}>
        Wybierz archiwum…
      </Button>
      {preview && (
        <div style={{ marginTop: 10 }}>
          <Muted>{`Wersja aplikacji w archiwum: ${preview.manifest.appVersion}, data: ${preview.manifest.createdAt.slice(0, 10)}`}</Muted>
          {groups.map((g) => (
            <fieldset key={g} style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
              <legend style={{ fontWeight: 600 }}>{SECTION_TITLES[g]}</legend>
              {preview.changes.filter((c) => c.section === g).map(row)}
            </fieldset>
          ))}
          {!preview.changes.length && <p>Archiwum jest puste.</p>}
          <Button style={{ marginTop: 10 }} isDisabled={!take.size} onPress={() => void apply()}>
            Importuj zaznaczone
          </Button>
        </div>
      )}
      {result && (
        <output style={{ display: 'block' }}>
          {`Zaimportowano: ${result.applied}, pominięto: ${result.skipped}.`}
          {result.backup && <Muted>{`Kopia zapasowa zastąpionych danych: ${result.backup}`}</Muted>}
        </output>
      )}
    </div>
  )
}

function SourceImport() {
  const [sources, setSources] = useState<SourceInfo[]>([])
  const [open, setOpen] = useState<SourcePreview>()
  const [take, setTake] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<SourceResult>()
  const [presets, setPresets] = useState<SessionPreset[]>([])
  const reload = () => {
    void api.importSources().then(setSources)
    void api.sessionPresetsList().then(setPresets)
  }
  useEffect(reload, [])
  const show = async (id: string) => {
    const p = await attempt(() => api.importSourcePreview(id))
    if (!p) return
    setOpen(p)
    setResult(undefined)
    setTake(new Set(p.items.filter((i) => i.status === 'new').map((i) => i.id)))
  }
  const apply = async () => {
    if (!open) return
    const done = await attempt(() => api.importSourceApply(open.source, [...take]))
    if (done) {
      setResult(done)
      setOpen(undefined)
      reload()
      void useApp.getState().refreshProjects()
    }
  }
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
      <h2 style={{ marginTop: 0 }}>Import z innych narzędzi</h2>
      <p style={{ color: 'var(--muted)' }}>
        Aplikacja czyta pliki innych narzędzi tylko do odczytu, niczego w nich nie zmienia i nic nie wysyła. Zawsze
        najpierw pokazuje podgląd. Wartości zmiennych środowiskowych i teksty wyglądające na sekret nie są importowane.
      </p>
      {sources.map((s) => (
        <div key={s.id} className="setting">
          <div className="text">
            <strong>{s.name}</strong>
            <span>{s.detail}</span>
          </div>
          <Button variant="outline" isDisabled={!s.found} onPress={() => void show(s.id)}>
            Podgląd
          </Button>
        </div>
      ))}
      {open && (
        <div style={{ marginTop: 10 }}>
          {open.warnings.map((w) => (
            <p key={w} role="alert">
              {w}
            </p>
          ))}
          {open.items.map((i) => (
            <Check
              key={i.id}
              checked={take.has(i.id)}
              disabled={i.status !== 'new'}
              onChange={(v) => setTake((cur) => new Set(v ? [...cur, i.id] : [...cur].filter((x) => x !== i.id)))}
            >
              {i.label} <em style={{ color: 'var(--muted)' }}>({STATUS_TEXT[i.status]})</em>
              <Muted>{i.detail}</Muted>
              <Muted>
                <span>Źródło</span>: {i.from}
              </Muted>
              {i.note && <Muted>{i.note}</Muted>}
            </Check>
          ))}
          {!open.items.length && <p>Nic do zaimportowania.</p>}
          <Button style={{ marginTop: 10 }} isDisabled={!take.size} onPress={() => void apply()}>
            Importuj zaznaczone
          </Button>
        </div>
      )}
      {result && (
        <output style={{ display: 'block' }}>
          {`Dodano projektów: ${result.projects}, układów sesji: ${result.presets}, rozszerzeń: ${result.extensions}.`}
          {result.skipped.length > 0 && <Muted>{`Pominięto: ${result.skipped.join('; ')}`}</Muted>}
        </output>
      )}
      {presets.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <strong>Zaimportowane układy sesji</strong>
          {presets.map((p) => (
            <div key={p.id} className="setting">
              <div className="text">
                <strong>{p.name}</strong>
                <span>{p.panes.map((x) => `${x.tab}: ${x.title} (${x.kind})`).join('; ')}</span>
              </div>
              <Button variant="outline" onPress={() => void api.sessionPresetRemove(p.id).then(reload)}>
                Usuń
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function TransferSettings() {
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Import i eksport</h1>
          <p>Zabierz swoje dane na inny komputer albo przenieś to, co masz już w innych narzędziach.</p>
        </div>
      </div>
      <Export />
      <ArchiveImport />
      <SourceImport />
    </>
  )
}
