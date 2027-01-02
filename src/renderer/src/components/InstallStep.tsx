/*
 * What the install window shows instead of a terminal: the steps of the way (what is needed first, the agent, its
 * sign-in), a progress bar with a percentage when the installer prints one, the address and the one-time code of a
 * sign-in with buttons to open and copy them, and the question an installer asks as buttons or a field. The texts of
 * a question come from the installer and stay as it wrote them. An answer goes to the main process, which types it only
 * while the same question is still waiting; a password goes straight to the program and is kept nowhere.
 */
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { InstallAnswer, InstallAsk, InstallScreen } from '@shared/install-screen'
import { Button } from '@skribly/ui/actions'
import { ProgressBar } from '@skribly/ui/feedback'
import { TextField } from '@skribly/ui/forms'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { copy } from './settings-rows'

export interface Way {
  name: string
  state: 'done' | 'now' | 'next'
}

const STATE = { done: 'gotowe', now: 'teraz', next: 'potem' }

export function InstallWay({ way }: { way: Way[] }) {
  if (way.length < 2) return null
  return (
    <ol className="install-way" aria-label="Kroki">
      {way.map((w, i) => (
        <li key={w.name} className={w.state} aria-current={w.state === 'now' ? 'step' : undefined}>
          <span className="install-way-dot" aria-hidden="true">
            {w.state === 'done' ? <Check /> : i + 1}
          </span>
          {tr(w.name)}
          <span className="sr-only">: {STATE[w.state]}</span>
        </li>
      ))}
    </ol>
  )
}

export function InstallProgress({ label, step }: { label: string; step?: InstallScreen }) {
  const [since] = useState(() => Date.now())
  const [now, setNow] = useState(since)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const secs = Math.floor((now - since) / 1000)
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  return (
    <div className="install-progress">
      <ProgressBar
        label={label}
        value={step?.percent ?? 0}
        isIndeterminate={step?.percent === undefined}
        showValue={step?.percent !== undefined}
      />
      <div className="row small muted" style={{ gap: 8 }}>
        <span className="grow ellipsis">{step?.line || 'Uruchamiam…'}</span>
        <span>{time}</span>
      </div>
    </div>
  )
}

function Question({ ask, browser, send }: { ask: InstallAsk; browser: boolean; send: (a: InstallAnswer) => void }) {
  const [text, setText] = useState('')
  if (ask.kind === 'choice')
    return (
      <fieldset className="install-ask">
        <legend>{ask.question || 'Wybierz, co dalej'}</legend>
        <div className="row wrap" style={{ gap: 8 }}>
          {ask.options?.map((option) => (
            <Button key={option} variant="outline" onPress={() => send({ option: ask.options?.indexOf(option) })}>
              {option === 'yes' ? 'Tak' : option === 'no' ? 'Nie' : option}
            </Button>
          ))}
        </div>
      </fieldset>
    )
  if (ask.kind === 'enter')
    return (
      <div className="install-ask">
        {!browser && <p>{ask.question}</p>}
        <Button onPress={() => send({})}>{browser ? 'Otwórz przeglądarkę' : 'Dalej'}</Button>
      </div>
    )
  const secret = ask.kind === 'secret'
  return (
    <form
      className="install-ask"
      onSubmit={(e) => {
        e.preventDefault()
        if (text) send({ text })
        setText('')
      }}
    >
      <TextField
        label={secret ? 'Hasło do tego komputera' : 'Kod ze strony logowania'}
        type={secret ? 'password' : 'text'}
        value={text}
        onChange={setText}
        autoComplete="off"
        description={
          secret
            ? 'Instalator go potrzebuje. Skribly przekaże hasło od razu i nigdzie go nie zapisze.'
            : 'Wklej go tutaj tylko wtedy, gdy strona go pokaże.'
        }
      />
      <Button type="submit" variant={secret ? 'primary' : 'outline'} isDisabled={!text}>
        {secret ? 'Dalej' : 'Wyślij kod'}
      </Button>
    </form>
  )
}

export function InstallStep({
  terminalId,
  step,
  login,
  onHelp
}: {
  terminalId: string
  step?: InstallScreen
  login: boolean
  onHelp: () => void
}) {
  const [sent, setSent] = useState('')
  const [late, setLate] = useState(false)
  const [refused, setRefused] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 20_000)
    return () => clearTimeout(t)
  }, [])
  const url = step?.url
  const code = step?.code
  const found = step?.ask
  if (sent && found?.key !== sent) setSent('')
  const ask = found && found.key !== sent ? found : undefined
  const send = (answer: InstallAnswer) => {
    if (!ask) return
    setSent(ask.key)
    setRefused(false)
    void (async () => {
      const ok = await api.installAnswer(terminalId, ask.key, answer).catch(() => false)
      if (ok) return
      setRefused(true)
      setSent('')
    })()
  }
  const waits = ask?.kind === 'enter' && Boolean(url)
  return (
    <div className="install-step" aria-live="polite">
      {code && (
        <div className="install-code">
          <span className="muted">Wpisz ten kod na stronie logowania:</span>
          <strong>{code}</strong>
          <Button variant="outline" size="sm" onPress={() => copy(code, 'Skopiowano kod.')}>
            <Copy /> Kopiuj kod
          </Button>
        </div>
      )}
      {ask && waits && <Question ask={ask} browser send={send} />}
      {login && url && (
        <div className="install-link">
          <p className="small muted">Przeglądarka się nie otworzyła?</p>
          <div className="row wrap" style={{ gap: 8 }}>
            <Button variant="outline" onPress={() => void api.openExternal(url)}>
              <ExternalLink /> Otwórz stronę logowania
            </Button>
            <Button variant="outline" onPress={() => copy(url, 'Skopiowano link.')}>
              <Copy /> Kopiuj link
            </Button>
          </div>
        </div>
      )}
      {ask && !waits && <Question key={ask.key} ask={ask} browser={false} send={send} />}
      {refused && <p className="small">To pytanie już zniknęło. Poczekaj chwilę na następny krok.</p>}
      {login && late && !url && !ask && (
        <p className="small muted">
          Nie widzę jeszcze linku do logowania.{' '}
          <button type="button" className="link" onClick={onHelp}>
            Zobacz, co pokazuje program
          </button>
        </p>
      )}
    </div>
  )
}
