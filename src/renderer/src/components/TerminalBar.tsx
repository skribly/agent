/*
 * This component renders controls for a live agent terminal session.
 * It sends commands and model settings while showing plugins, remote control, and usage.
 *
 * The same tools as in a chat, for a live terminal session. Everything is typed into the session itself, so
 * a command does what it would do by hand. Subagents, the agent's own task list (Claude Code's TodoWrite), context and
 * the estimated cost of the session (Settings → Koszt) come from the transcript, which only Claude Code has. Paths are
 * put on the agent input line as a paste without pressing Enter, so a message can follow them. While the agent asks a
 * question, typed text would answer it: a slash command sent to the folder trust dialog, for example, selects its default
 * option and ends the session. So the bar holds its input back then. When the project has skills on that this agent
 * lacks, the bar offers to install them (SkillsOffer). A Compact button shows on an idle session whose context passed
 * the threshold of Settings → Agents, and a badge says when the agent stopped on a usage limit and when it resets
 * (src/shared/usage-limit.ts). Beside the badge one button asks the app to continue the session after the reset, or takes
 * that wish back; when the reset time is not known or has passed, it continues the session at once.
 */
import { RefreshCw, Slash } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AgentCommand, AgentId, SessionStats, TerminalInfo } from '@shared/types'
import { offerCompact } from '@shared/compact'
import { RESUME_TEXT, type UsageLimit } from '@shared/usage-limit'
import { api } from '../lib/api'
import { matchCommands } from '../lib/session'
import { attempt, useApp } from '../store/app'
import {
  AttachButton,
  CommandList,
  ContextStat,
  TaskListStat,
  ModelMenu,
  PluginsMenu,
  Popover,
  RemoteButton,
  SessionClock,
  SubagentStat,
  useToolbox
} from './AgentToolbar'
import { focusOnMount, RefInput } from './ui'
import { SkillsOffer } from './SkillsOffer'
import { SessionCost } from './Cost'
import { useCost } from '../lib/cost'
import { dateTime } from '../lib/format'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

export const pastePaths = (paths: string[]): string =>
  `\x1b[200~${paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')} \x1b[201~`

function CommandsPopover({ commands, onRun }: { commands: AgentCommand[]; onRun: (name: string) => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const matches = matchCommands(commands, query)
  return (
    <Popover label="Polecenia /" width={330} button={<Slash size={13} />}>
      {(close) => (
        <>
          <RefInput
            ref={focusOnMount}
            value={query}
            placeholder="Szukaj polecenia…"
            aria-label="Szukaj polecenia"
            onChange={(e) => (setQuery(e.target.value), setActive(0))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((i) => Math.min(i + 1, matches.length - 1))
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((i) => Math.max(i - 1, 0))
              }
              if (e.key === 'Enter' && matches[active]) {
                e.preventDefault()
                onRun(matches[active].name)
                close()
              }
            }}
          />
          <CommandList
            commands={commands}
            query={query}
            active={active}
            onHover={setActive}
            onPick={(c) => (onRun(c.name), close())}
          />
        </>
      )}
    </Popover>
  )
}

function LimitBadge({ id, limit, onContinue }: { id: string; limit: UsageLimit; onContinue: () => void }) {
  const { until, armed } = limit
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!until || until <= now) return
    const timer = setTimeout(() => setNow(Date.now()), until - now + 1000)
    return () => clearTimeout(timer)
  }, [until, now])
  const waiting = until !== undefined && until > now
  const resets = limit.at ? dateTime(new Date(limit.at)) : limit.resets
  const arm = (on: boolean) => void attempt(() => api.termLimitResume(id, on))
  return (
    <>
      <span className="badge warn" aria-live="polite">
        {armed && until
          ? `Sesja ruszy dalej po odnowieniu limitu: ${dateTime(new Date(until))}`
          : resets
            ? `Limit użycia wyczerpany, odnowi się ${resets}`
            : 'Agent wyczerpał limit użycia'}
      </span>
      {armed ? (
        <Button variant="ghost" size="sm" onPress={() => arm(false)}>
          Nie wznawiaj
        </Button>
      ) : waiting ? (
        <Tooltip content="Minutę po odnowieniu limitu aplikacja napisze agentowi, żeby pracował dalej. Aplikacja musi być włączona. Jeśli w tym czasie coś wpiszesz w panelu, nic nie wyśle.">
          <Button variant="outline" size="sm" onPress={() => arm(true)}>
            Wznów po odnowieniu
          </Button>
        </Tooltip>
      ) : (
        <Button variant="outline" size="sm" onPress={onContinue}>
          Wznów teraz
        </Button>
      )}
    </>
  )
}

export function TerminalBar({ t }: { t: TerminalInfo }) {
  const agent = t.agent as AgentId
  const { toolbox, loading, refresh } = useToolbox(agent, t.cwd)
  const [stats, setStats] = useState<SessionStats>({ subagents: 0, subagentsRunning: 0 })
  const [model, setModel] = useState<string>()
  const [effort, setEffort] = useState<string>()
  const cost = useCost('toolbar')
  const live = useRef(true)

  useEffect(() => {
    live.current = true
    const load = () =>
      api
        .termStats(t.id)
        .then((s) => live.current && setStats(s))
        .catch(() => undefined)
    void load()
    const timer = setInterval(load, 3000)
    return () => {
      live.current = false
      clearInterval(timer)
    }
  }, [t.id])

  const ready = t.status !== 'blocked' && t.status !== 'starting'
  const compactAt = useApp((s) => s.settings?.compactAt ?? 0)
  const compact = offerCompact({
    tokens: stats.contextTokens,
    status: t.status,
    threshold: compactAt,
    agent,
    commands: toolbox?.commands
  })
  const send = (text: string) => {
    if (!ready) return useApp.getState().toast('info', 'Agent czeka na odpowiedź. Najpierw odpowiedz w terminalu.')
    void attempt(() => api.termSend(t.id, text))
  }
  const pickModel = (id: string | undefined) => {
    setModel(id)
    if (toolbox?.modelCommand === 'argument' && id) send(`/model ${id}`)
    else send('/model')
  }
  const pickEffort = (level: string | undefined) => {
    setEffort(level)
    send(level ? `/effort ${level}` : '/effort auto')
  }
  const remote = () =>
    attempt(async () => {
      if (!ready) return send('/remote-control')
      await api.termSend(t.id, '/remote-control')
      useApp.getState().toast('info', 'Link do sesji pojawi się w terminalu.')
    })

  return (
    <div className="term-bar">
      <AttachButton onFiles={(paths) => paths.length && void api.termWrite(t.id, pastePaths(paths))} />
      {toolbox && <CommandsPopover commands={toolbox.commands} onRun={(name) => send(`/${name}`)} />}
      <ModelMenu
        toolbox={toolbox}
        model={model}
        reported={stats.model}
        effort={effort}
        loading={loading}
        onRefresh={() => void refresh()}
        onModel={pickModel}
        onEffort={toolbox?.efforts.length ? pickEffort : undefined}
      />
      {toolbox?.plugins && <PluginsMenu projectId={t.projectId} afterChange={() => send('/reload-plugins')} />}
      {toolbox?.plugins && (
        <Tooltip content="Przeładuj wtyczki w tej sesji">
          <IconButton label="Przeładuj wtyczki" tooltip={false} size="sm" onPress={() => send('/reload-plugins')}>
            <RefreshCw size={13} />
          </IconButton>
        </Tooltip>
      )}
      {toolbox?.remoteControl && <RemoteButton onClick={() => void remote()} />}
      {t.projectId && <SkillsOffer projectId={t.projectId} agent={agent} />}
      <span className="grow" />
      {t.limit && <LimitBadge id={t.id} limit={t.limit} onContinue={() => send(RESUME_TEXT)} />}
      {compact && (
        <Tooltip content="Kontekst tej sesji jest duży. Kompaktowanie streszcza rozmowę i zwalnia miejsce (/compact).">
          <Button variant="outline" size="sm" onPress={() => send('/compact')}>
            Kompaktuj
          </Button>
        </Tooltip>
      )}
      <SubagentStat count={stats.subagents} running={stats.subagentsRunning} list={stats.subagentList} />
      <TaskListStat todos={stats.todos} />
      <ContextStat tokens={stats.contextTokens} />
      <SessionCost usage={stats.usage} partial={stats.usagePartial} tools={cost} />
      <SessionClock since={Date.parse(t.startedAt)} />
    </div>
  )
}
