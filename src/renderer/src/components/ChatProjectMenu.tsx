/*
 * The menu in the header of a chat that moves it to another project of the app. The chat keeps its messages; its agent
 * starts in the folder of the new project and gets the earlier turns with the next message. A chat without a project
 * has its own picker in the composer, so the menu is not shown there, and neither is it with a single project. An
 * archived project is not offered.
 */
import { FolderInput } from 'lucide-react'
import { moveTargets } from '@shared/session-folder'
import { attempt, useApp } from '../store/app'
import type { Chat } from '../store/chats'
import { moveChat } from '../store/session-folder'
import { Popover } from './AgentToolbar'

export function ChatProjectMenu({ chat }: { chat: Chat }) {
  const projects = useApp((s) => s.projects)
  const others = moveTargets(projects, chat.projectId)
  if (chat.scratch || !others.length) return null
  return (
    <Popover label="Przenieś do innego projektu" width={260} button={<FolderInput size={14} />}>
      {(close) => (
        <div className="tb-commands">
          {others.map((p) => (
            <div key={p.id} className="tb-item">
              <button
                type="button"
                className="tb-row"
                title={p.path}
                onClick={() => (close(), void attempt(() => moveChat(chat.id, p.id)))}
              >
                <span className="status-dot" style={{ background: p.color }} />
                <span className="grow ellipsis" translate="no">
                  {p.name}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
    </Popover>
  )
}
