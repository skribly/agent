/*
 * The review of a chat's changes by a second agent: the person picks the reviewer (another agent than the author is
 * offered first and the choice is remembered), sees at most five remarks with the way each one fails, can leave some
 * out, and one button sends the rest back to the author as a message. Closing the dialog stops a running review; files
 * that a reviewer changed until then are named in a notice, since the dialog is gone.
 */
import { useEffect, useRef, useState } from 'react'
import { nativeName } from '@shared/languages'
import { pickReviewer, remarkPlace, remarksMessage, reviewTask, type SecondReview } from '@shared/second-review'
import type { AgentId } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { useApp } from '../store/app'
import type { Chat } from '../store/chats'
import { AGENT_NAMES, Choice, Modal, Spinner } from './ui'

const REMEMBERED = 'skribly.reviewer'

const taskOf = (chat: Chat): string =>
  reviewTask(
    chat.goal?.text,
    chat.messages.filter((m) => m.role === 'user' && !m.shell).map((m) => m.text)
  )

const touchedLine = (files: readonly string[]): string =>
  tr('W czasie recenzji zmieniły się pliki, choć recenzent miał tylko czytać: {0}. Sprawdź je.').replace('{0}', () =>
    files.slice(0, 8).join(', ')
  )

export function SecondReviewDialog({
  chat,
  onFix,
  onClose
}: {
  chat: Chat
  onFix: (message: string) => void
  onClose: () => void
}) {
  const agents = useApp((s) => s.agents)
  const language = useApp((s) => s.settings?.language ?? 'pl')
  const able = agents.filter((a) => a.installed && a.headless)
  const [agent, setAgent] = useState<string | undefined>(
    () => pickReviewer(agents, chat.agent, localStorage.getItem(REMEMBERED) ?? undefined)?.id
  )
  const [fault, setFault] = useState<string>()
  const [running, setRunning] = useState(false)
  const [review, setReview] = useState<SecondReview & { by: string }>()
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())

  const open = useRef(true)

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
      void api.secondReviewStop(chat.id)
    }
  }, [chat.id])

  const start = () =>
    void (async () => {
      if (!agent) return
      setFault(undefined)
      localStorage.setItem(REMEMBERED, agent)
      setRunning(true)
      setReview(undefined)
      setLeft(new Set())
      try {
        const found = await api.secondReview({
          chatId: chat.id,
          cwd: chat.cwd,
          agent: agent as AgentId,
          task: taskOf(chat),
          language: nativeName(language),
          ...(chat.projectId ? { projectId: chat.projectId } : {})
        })
        if (!open.current) {
          if (found.touched) useApp.getState().toast('error', touchedLine(found.touched))
          return
        }
        setFault(found.fault)
        setReview({ ...found, by: AGENT_NAMES[agent] ?? agent })
      } catch (e) {
        setFault((e as Error).message)
      } finally {
        setRunning(false)
      }
    })()

  const chosen = review?.remarks.filter((_, i) => !left.has(i)) ?? []
  const fix = () => {
    onFix(
      remarksMessage(
        tr(
          'Recenzja innego agenta ({0}). Sprawdź każdą uwagę w kodzie: prawdziwe popraw, a przy pozostałych napisz, czemu nic nie zmieniasz.'
        ).replace('{0}', () => review?.by ?? ''),
        chosen
      )
    )
    onClose()
  }

  return (
    <Modal
      title="Recenzja drugiego agenta"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            {running ? 'Przerwij' : 'Zamknij'}
          </Button>
          {review && review.remarks.length > 0 ? (
            <Button variant="primary" isDisabled={!chosen.length || chat.busy} onPress={fix}>
              Popraw
            </Button>
          ) : (
            <Button variant="primary" isDisabled={!agent || running} onPress={start}>
              {running ? <Spinner /> : 'Sprawdź zmiany'}
            </Button>
          )}
        </>
      }
    >
      <div className="col second-review">
        {able.length ? (
          <div className="field">
            <span aria-hidden>Kto sprawdza</span>
            <Choice
              label="Kto sprawdza"
              value={agent}
              disabled={running}
              onChange={(id) => (setAgent(id), setReview(undefined))}
              options={able.map((a) => ({ value: a.id as string, label: AGENT_NAMES[a.id] ?? a.name }))}
            />
          </div>
        ) : (
          <p className="small">Brak agenta z trybem bez interfejsu (Claude Code, Codex, Cursor, Gemini…).</p>
        )}
        {!review && (
          <p className="small muted">
            Agent czyta zmiany w folderze tej rozmowy i niczego nie zmienia. Podaje najwyżej pięć uwag, każdą ze
            sposobem, w jaki coś się psuje. Jego limit zużywa się tak jak przy zwykłym pytaniu.
          </p>
        )}
        <output>
          {fault && <span className="small ship-blocker">{tr(fault)}</span>}
          {running && <span className="small">Agent sprawdza zmiany. To może potrwać kilka minut.</span>}
          {review && !review.fault && !review.remarks.length && (
            <span className="small">Recenzent nie znalazł błędów.</span>
          )}
          {review?.touched && <span className="small ship-blocker">{touchedLine(review.touched)}</span>}
          {review?.cut && (
            <span className="small muted">Zmian jest dużo: część recenzent musiał doczytać z folderu sam.</span>
          )}
        </output>
        {review && review.remarks.length > 0 && (
          <ul className="second-review-list">
            {review.remarks.map((remark, i) => (
              <li key={`${remarkPlace(remark)} ${remark.title}`}>
                <Checkbox
                  isSelected={!left.has(i)}
                  onChange={(on) =>
                    setLeft((was) => {
                      const next = new Set(was)
                      if (on) next.delete(i)
                      else next.add(i)
                      return next
                    })
                  }
                >
                  <strong data-no-i18n>{remark.title}</strong>
                </Checkbox>
                {remarkPlace(remark) && <code data-no-i18n>{remarkPlace(remark)}</code>}
                <p data-no-i18n>{remark.fails}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
