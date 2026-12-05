/*
 * The skills offer of a live agent session: when the project has skills switched on that this agent does not have yet
 * in the folder where it reads skills, the session bar shows a button with their number. Its popover names them and
 * installs them for this agent only after a press, through the same install the Skills view uses; nothing is written
 * on its own. The state is read once per session from the project's skill list and the installed copies, and the
 * button disappears when nothing is missing or the agent is not one agent-skills installs for.
 */
import { BookOpenText } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AgentId } from '@shared/types'
import { missingSkills, SKILL_TARGET_OF } from '@shared/skill-offer'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Popover } from './AgentToolbar'
import { AGENT_NAMES, Spinner } from './ui'

export function SkillsOffer({ projectId, agent }: { projectId: string; agent: AgentId }) {
  const [missing, setMissing] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const target = SKILL_TARGET_OF[agent]

  useEffect(() => {
    if (!target) return
    let live = true
    Promise.all([api.skillsProject(projectId), api.skillsInstalled(projectId)])
      .then(
        ([project, repo]) => live && setMissing(repo.present ? missingSkills(project.skills, repo.skills, agent) : [])
      )
      .catch(() => live && setMissing([]))
    return () => {
      live = false
    }
  }, [projectId, agent, target])

  if (!target || !missing.length) return null
  const name = AGENT_NAMES[agent] ?? agent
  const install = (close: () => void) =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.skillsInstall({ projectId, skills: missing, targets: [target] })
        setMissing([])
        close()
        useApp.getState().toast('ok', 'Zainstalowano skille.')
      } finally {
        setBusy(false)
      }
    })

  return (
    <Popover label="Skille projektu" shown={String(missing.length)} width={300} button={<BookOpenText size={13} />}>
      {(close) => (
        <>
          <div className="tb-menu-head">
            <span className="grow">Skille projektu</span>
          </div>
          <p className="tb-empty">Ten agent nie ma jeszcze skilli, które są włączone w projekcie:</p>
          <div className="tb-commands">
            {missing.map((skill) => (
              <div key={skill} className="tb-item">
                <code>{skill}</code>
              </div>
            ))}
          </div>
          <button type="button" className="tb-item" disabled={busy} onClick={() => void install(close)}>
            {busy ? <Spinner /> : <BookOpenText size={13} />} {`Zainstaluj dla ${name}, zadziałają w nowej sesji`}
          </button>
        </>
      )}
    </Popover>
  )
}
