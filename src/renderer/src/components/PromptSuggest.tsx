/*
 * Prompt suggestions while the person types to an agent, and the library of saved prompts.
 *
 * usePromptSuggest gives a composer its list: the context starters and the newest saved prompts on an empty input of a
 * chat without messages (later the list would cover the newest answer),
 * the project's skills and the agent's commands after a slash, the skills on this computer after a colon, and the saved
 * prompts that match any other one-line text (ranking in shared/prompt-suggest.ts and shared/skill-colon-expand.ts). A
 * skill taken after a colon puts its text into the message in place of the `:name`. The input keeps the focus and follows the WAI-ARIA combobox pattern: it
 * points at the list with aria-controls and at the marked option with aria-activedescendant, Up and Down move, Tab or
 * Enter take the marked option, Escape closes the list until the text changes or the input gets the focus again.
 * Enter and Tab act on the list only when an option is marked, so on an empty input or free text they still send and
 * move the focus. A polite live region says how many suggestions there are and names Tab and Enter only when an
 * option is marked. The skills are fetched each time a slash command or a colon starts (the main process keeps them for two
 * minutes and forgets them when skills change) and the context when the empty input gets the focus; nothing is
 * fetched while the switch in Settings → Agenci is off.
 *
 * PromptLibrary is the dialog that saves the current prompt and edits or deletes saved ones, global or for one
 * project; the library is part of the settings store. Deleting asks once more in place.
 */
import { BookMarked, Pencil, Trash2 } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent
} from 'react'
import {
  promptsFor,
  removePrompt,
  suggestPrompts,
  upsertPrompt,
  type PromptContext,
  type PromptSkill,
  type SavedPrompt,
  type Suggestion
} from '@shared/prompt-suggest'
import {
  colonItems,
  colonMarked,
  colonTrigger,
  insertSkill,
  type ColonTrigger,
  type LocalSkill
} from '@shared/skill-colon-expand'
import type { AgentCommand, AgentId } from '@shared/types'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox, TextField, Textarea } from '@skribly/ui/forms'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { plural } from '../lib/format'
import { contextStarters } from '../lib/prompt-starters'
import { useCode } from './code/store'
import { attempt, useApp } from '../store/app'
import { Modal } from './ui'
import { fitAbove } from '../lib/fit'

const BADGE: Record<Suggestion['kind'] | 'project' | 'all', { label: string }> = {
  starter: { label: 'Na start' },
  skill: { label: 'Skill' },
  command: { label: 'Polecenie' },
  saved: { label: 'Zapisany' },
  project: { label: 'Projekt' },
  all: { label: 'Wszystkie projekty' }
}

const CONTEXT_TTL = 30_000

export interface PromptSuggestOptions {
  text: string
  setText: (text: string) => void
  agent: AgentId
  projectId?: string
  cwd: string
  commands: AgentCommand[]
  input: RefObject<HTMLTextAreaElement | null>
  onTake?: (s: Suggestion) => boolean
  started?: boolean
}

const useOpenFile = (projectId?: string): string | undefined =>
  useCode((s) => {
    if (!projectId || s.projectId !== projectId) return undefined
    const tab = s.tabs.find((t) => t.id === s.active)
    return tab?.kind === 'file' ? tab.path : undefined
  })

export function usePromptSuggest(o: PromptSuggestOptions) {
  const enabled = useApp((s) => s.settings?.prompts.suggestions !== false)
  const library = useApp((s) => s.settings?.prompts.library)
  const openFile = useOpenFile(o.projectId)
  const listId = useId()
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const [skills, setSkills] = useState<PromptSkill[]>([])
  const [context, setContext] = useState<PromptContext>()
  const [local, setLocal] = useState<LocalSkill[]>([])
  const [caret, setCaret] = useState({ text: '', at: 0 })
  const skillsAsked = useRef(false)
  const contextAt = useRef(0)
  const prefix = o.agent === 'codex' ? '$' : '/'
  const empty = !o.text.trim()
  const slash = o.text.startsWith('/')
  const colon = enabled && caret.text === o.text ? colonTrigger(o.text, caret.at) : undefined
  const colonOpen = Boolean(colon)

  useEffect(() => {
    if (!slash) skillsAsked.current = false
    if (!enabled || !slash || !o.projectId || skillsAsked.current) return
    skillsAsked.current = true
    api
      .promptSkills(o.projectId)
      .then(setSkills)
      .catch(() => setSkills([]))
  }, [enabled, slash, o.projectId])

  useEffect(() => {
    if (!colonOpen) return
    let alive = true
    void api
      .localSkills(o.cwd)
      .then((list) => alive && setLocal(list))
      .catch(() => alive && setLocal([]))
    return () => {
      alive = false
    }
  }, [colonOpen, o.cwd])

  useEffect(() => {
    if (!enabled || !focused || !empty || Date.now() - contextAt.current < CONTEXT_TTL) return
    contextAt.current = Date.now()
    api
      .promptContext({ projectId: o.projectId, cwd: o.cwd })
      .then(setContext)
      .catch(() => setContext(undefined))
  }, [enabled, focused, empty, o.projectId, o.cwd])

  const suggested = useMemo(() => {
    const starters = contextStarters({ context, openFile, skills: skills.map((s) => s.name), prefix })
    return suggestPrompts({
      text: o.text,
      prefix,
      skills,
      commands: o.commands,
      saved: library ?? [],
      starters,
      projectId: o.projectId
    })
  }, [context, openFile, skills, prefix, o.text, o.commands, library, o.projectId])
  const colonList = colon ? colonItems(local, colon.query) : []
  const result = colonList.length
    ? { mode: 'colon' as const, items: colonList, autoActive: colonMarked(colon?.query ?? '') }
    : suggested

  const open =
    enabled && result.items.length > 0 && dismissed !== o.text && (result.mode !== 'empty' || (focused && !o.started))
  const items = open ? result.items : []

  const [seen, setSeen] = useState(`${o.text}|${result.mode}`)
  if (seen !== `${o.text}|${result.mode}`) {
    setSeen(`${o.text}|${result.mode}`)
    setActive(result.autoActive ? 0 : -1)
    if (dismissed !== null && dismissed !== o.text) setDismissed(null)
  }
  const marked = active >= 0 && active < items.length ? items[active] : undefined
  const reveal = useCallback((el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' }), [])

  const fill = (next: string, at: number) => {
    o.setText(next)
    setDismissed(next)
    requestAnimationFrame(() => {
      const el = o.input.current
      if (!el) return
      el.focus()
      el.setSelectionRange(at, at)
    })
  }

  const takeSkill = (name: string, at: ColonTrigger) =>
    attempt(async () => {
      const typed = o.text.slice(at.start, at.end)
      setDismissed(o.text)
      const skill = await api.localSkillText(o.cwd, name)
      const now = o.input.current?.value ?? o.text
      if (now.slice(at.start, at.end) !== typed) return
      const body = skill.folder
        ? `${skill.text}\n\n${tr('Pliki, do których odsyła ten skill, są w folderze: {0}').replace('{0}', () => skill.folder ?? '')}`
        : skill.text
      const next = insertSkill(now, at, body)
      fill(next.text, next.caret)
    })

  const take = (s: Suggestion) => {
    if (result.mode === 'colon') return void (colon && takeSkill(s.insert, colon))
    if (o.onTake?.(s)) return
    const next = s.kind === 'starter' ? tr(s.insert) : s.insert
    fill(next, next.length)
  }

  const track = (el: HTMLTextAreaElement) =>
    setCaret((c) => (c.text === el.value && c.at === el.selectionStart ? c : { text: el.value, at: el.selectionStart }))

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!items.length || e.altKey || e.metaKey || e.ctrlKey) return false
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (i + 1) % items.length)
      return true
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1))
      return true
    }
    if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && marked && !e.shiftKey) {
      e.preventDefault()
      take(marked)
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setDismissed(o.text)
      return true
    }
    return false
  }

  const optionId = (i: number) => `${listId}-o${i}`

  const inputProps = {
    'aria-autocomplete': 'list' as const,
    'aria-controls': open ? listId : undefined,
    'aria-activedescendant': marked ? optionId(active) : undefined,
    onSelect: (e: SyntheticEvent<HTMLTextAreaElement>) => track(e.currentTarget),
    onFocus: () => (setFocused(true), setDismissed(null)),
    onBlur: () => setFocused(false)
  }

  const keys = marked
    ? tr('Strzałki wybierają, Tab albo Enter wstawia, Escape zamyka.')
    : tr('Strzałki wybierają, Escape zamyka.')
  const announcement = open ? `${plural(items.length, 'podpowiedź', 'podpowiedzi', 'podpowiedzi')}. ${keys}` : ''

  const list = open ? (
    <div className="card prompt-suggest" ref={fitAbove} data-mode={result.mode}>
      <div className="prompt-suggest-list" role="listbox" id={listId} aria-label="Podpowiedzi promptów">
        {items.map((s, i) => (
          <button
            type="button"
            tabIndex={-1}
            key={s.id}
            id={optionId(i)}
            ref={i === active ? reveal : undefined}
            role="option"
            aria-selected={i === active}
            className={`prompt-option ${i === active ? 'on' : ''}`}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => take(s)}
          >
            <span className="prompt-option-main">
              {s.kind === 'skill' || s.kind === 'command' ? <code>{s.label}</code> : <span>{s.label}</span>}
              {s.detail && <span className="prompt-option-detail">{s.detail}</span>}
            </span>
            <span className={`badge prompt-kind k-${s.kind}`}>
              {BADGE[s.scope === 'project' ? 'project' : s.kind].label}
            </span>
          </button>
        ))}
      </div>
    </div>
  ) : null

  const live = (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  )

  return { open, list, live, inputProps, onKeyDown, track, enabled }
}

interface Draft {
  id?: string
  title: string
  text: string
  project: boolean
}

export function PromptLibrary({
  projectId,
  initial,
  onInsert,
  onClose
}: {
  projectId?: string
  initial?: string
  onInsert?: (text: string) => void
  onClose: () => void
}) {
  const settings = useApp((s) => s.settings)
  const saveSettings = useApp((s) => s.saveSettings)
  const projects = useApp((s) => s.projects)
  const library = useMemo(() => settings?.prompts.library ?? [], [settings])
  const [draft, setDraft] = useState<Draft | undefined>(
    initial?.trim() ? { title: '', text: initial, project: Boolean(projectId) } : undefined
  )
  const [confirm, setConfirm] = useState<string>()
  const shown = useMemo(() => (projectId ? promptsFor(library, projectId) : library), [library, projectId])
  const projectName = (id?: string) => projects.find((p) => p.id === id)?.name

  const write = async (next: SavedPrompt[]) => {
    if (!settings) return
    await saveSettings({ prompts: { ...settings.prompts, library: next } })
  }

  const own = draft?.id ? library.find((p) => p.id === draft.id)?.projectId : undefined
  const scopeProject = own || projectId

  const save = () => {
    if (!draft) return
    void attempt(async () => {
      const next = upsertPrompt(
        library,
        { id: draft.id, title: draft.title, text: draft.text, projectId: draft.project ? scopeProject : undefined },
        new Date().toISOString(),
        () => crypto.randomUUID()
      )
      await write(next)
      setDraft(undefined)
    })
  }

  const edit = (p: SavedPrompt) => setDraft({ id: p.id, title: p.title, text: p.text, project: Boolean(p.projectId) })

  return (
    <Modal title="Zapisane prompty" onClose={onClose} wide>
      {draft ? (
        <div className="col prompt-form" style={{ gap: 10 }}>
          <TextField
            label="Nazwa"
            value={draft.title}
            onChange={(title) => setDraft({ ...draft, title })}
            placeholder="Bez nazwy pokaże się pierwsza linia promptu"
          />
          <Textarea label="Prompt" rows={6} value={draft.text} onChange={(text) => setDraft({ ...draft, text })} />
          {scopeProject && (
            <Checkbox isSelected={draft.project} onChange={(project) => setDraft({ ...draft, project })}>
              Tylko w projekcie {projectName(scopeProject) || ''}
            </Checkbox>
          )}
          <div className="row wrap" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="outline" onPress={() => setDraft(undefined)}>
              Anuluj
            </Button>
            <Button onPress={save} isDisabled={!draft.text.trim()}>
              Zapisz prompt
            </Button>
          </div>
        </div>
      ) : (
        <div className="col" style={{ gap: 10 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <p className="muted small grow" style={{ margin: 0 }}>
              Zapisane prompty podpowiadają się w polu wiadomości do agenta. Prompt projektu widać tylko w tym
              projekcie.
            </p>
            <Button variant="outline" onPress={() => setDraft({ title: '', text: '', project: Boolean(projectId) })}>
              <BookMarked /> Nowy prompt
            </Button>
          </div>
          {!shown.length ? (
            <p className="muted small">Nie ma jeszcze zapisanych promptów.</p>
          ) : (
            <ul className="prompt-library" aria-label="Zapisane prompty">
              {shown.map((p) => (
                <li key={p.id} className="prompt-row">
                  <div className="prompt-row-main">
                    <strong className="ellipsis">{p.title}</strong>
                    <span className="badge">
                      {p.projectId ? projectName(p.projectId) || BADGE.project.label : BADGE.all.label}
                    </span>
                    <span className="prompt-option-detail">{p.text.split('\n')[0]}</span>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    {onInsert && (
                      <Button size="sm" variant="outline" onPress={() => (onInsert(p.text), onClose())}>
                        Wstaw
                      </Button>
                    )}
                    <IconButton label={`Edytuj ${p.title}`} size="sm" onPress={() => edit(p)}>
                      <Pencil size={13} />
                    </IconButton>
                    {confirm === p.id ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onPress={() => (setConfirm(undefined), void attempt(() => write(removePrompt(library, p.id))))}
                      >
                        Usuń na pewno
                      </Button>
                    ) : (
                      <IconButton label={`Usuń ${p.title}`} size="sm" onPress={() => setConfirm(p.id)}>
                        <Trash2 size={13} />
                      </IconButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}
