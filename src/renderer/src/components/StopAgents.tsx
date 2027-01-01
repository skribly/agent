/*
 * The question before every agent is stopped at once, opened from the panel of today's work in the status bar and from
 * the command palette. It lists the agents that are in a turn now and follows them while it is open, so one that has
 * just finished leaves the list. Only the running turns end: sessions stay open, files stay as they are. Pipelines are
 * not stopped here, and the question says so while one runs.
 */
import { CircleStop } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { workingAgents } from '../lib/working-agents'
import { attempt, useApp } from '../store/app'
import { useChats } from '../store/chats'
import { interruptAgent } from '../store/session-warnings'
import { AgentAvatar, Modal } from './ui'

export function StopAgents() {
  const { terminals, set, toast, setView } = useApp()
  const chats = useChats((s) => s.chats)
  const [runs, setRuns] = useState(0)
  const agents = workingAgents(terminals, chats)
  const close = () => set({ stopAgentsOpen: false })
  useEffect(() => {
    api.harnessState().then(
      (state) => setRuns(state.runs),
      () => undefined
    )
  }, [])
  const stop = () => {
    close()
    void attempt(async () => {
      const stopped = await Promise.all(agents.map((agent) => interruptAgent(agent.id)))
      if (stopped.some(Boolean)) toast('ok', 'Agenci zatrzymani. Ich sesje są dalej otwarte.')
      else toast('info', 'Agenci skończyli pracę, zanim ich zatrzymano.')
    })
  }
  return (
    <Modal
      title={agents.length ? 'Zatrzymać wszystkich agentów?' : 'Żaden agent teraz nie pracuje'}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onPress={close}>
            {agents.length ? 'Anuluj' : 'Zamknij'}
          </Button>
          {agents.length > 0 && (
            <Button variant="danger-solid" onPress={stop}>
              <CircleStop aria-hidden="true" /> Zatrzymaj wszystkich
            </Button>
          )}
        </>
      }
    >
      <div className="stop-agents">
        {agents.length > 0 && (
          <>
            <p>Każdy przerwie to, co teraz robi. Sesje zostaną otwarte, a pliki takie, jakie są w tej chwili.</p>
            <ul>
              {agents.map((agent) => (
                <li key={agent.id}>
                  <AgentAvatar id={agent.agent} size={20} />
                  <span className="grow ellipsis" data-no-i18n>
                    {agent.title}
                  </span>
                  <span className="muted small ellipsis" title={agent.cwd} data-no-i18n>
                    {agent.folder}
                  </span>
                </li>
              ))}
            </ul>
            {agents.some((agent) => agent.queued > 0) && (
              <p>Wiadomości, które czekają w kolejce czatu, nie zostaną wysłane.</p>
            )}
          </>
        )}
        {runs > 0 && (
          <div className="stop-agents-runs">
            <p>Potoki pracują dalej. Zatrzymasz je w widoku Potoki.</p>
            <Button
              variant="outline"
              size="sm"
              onPress={() => {
                close()
                setView('pipelines')
              }}
            >
              Otwórz Potoki
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
