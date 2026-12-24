/*
 * Secrets of the chat composer: a key found in a paste becomes a chip and leaves its reference in the text, and the key
 * button adds a secret by hand or attaches a stored one. A chip opens a dialog where the person checks the masked value,
 * changes the name, stores it or puts it back into the text. A new value stays in the memory of this window until it is
 * stored; sending or stashing the draft stores it first. A stored value never comes back from the main process, so a
 * stored secret can only be attached, taken off the chat or deleted.
 */
import { KeyRound, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { freeName, secretName, swapReference, takeKeys, type DraftSecret } from '@shared/chat-secrets'
import { maskKey } from '@shared/secret-text'
import { Button, IconButton } from '@skribly/ui/actions'
import { TextField } from '@skribly/ui/forms'
import { Tooltip } from '@skribly/ui/overlays'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { useChats, type Chat } from '../store/chats'
import { Modal } from './ui'

export interface ChatSecretsTools {
  chips: React.JSX.Element | null
  button: React.JSX.Element
  take: (pasted: string) => string
  keep: () => Promise<void>
}

interface SecretChipProps {
  name: string
  onOpen?: () => void
  onRemove: () => void
}

function SecretChip({ name, onOpen, onRemove }: SecretChipProps) {
  return (
    <li className="chat-mention chat-secret">
      <KeyRound size={11} aria-hidden />
      {onOpen ? (
        <>
          <button type="button" className="ellipsis" aria-haspopup="dialog" onClick={onOpen}>
            ${name}
          </button>
          <span className="muted">do zapisania</span>
        </>
      ) : (
        <span className="ellipsis">${name}</span>
      )}
      <IconButton label={`Odłącz sekret ${name}`} size="sm" onPress={onRemove}>
        <X size={11} />
      </IconButton>
    </li>
  )
}

export function useChatSecrets(chat: Chat, setText: Dispatch<SetStateAction<string>>): ChatSecretsTools {
  const [drafts, setDrafts] = useState<DraftSecret[]>([])
  const [stored, setStored] = useState<string[]>([])
  const [dialog, setDialog] = useState<{ draft?: DraftSecret }>()
  const attached = chat.secrets ?? []

  useEffect(() => {
    void api
      .chatSecrets()
      .then(setStored)
      .catch(() => undefined)
  }, [])

  const attach = (names: string[]) => {
    const now = useChats.getState().chats.find((c) => c.id === chat.id)?.secrets ?? []
    useChats.getState().patch(chat.id, { secrets: [...new Set([...now, ...names])] })
  }
  const detach = (name: string) =>
    useChats.getState().patch(chat.id, { secrets: attached.filter((item) => item !== name) })
  const store = async (secret: DraftSecret) => {
    setStored(await api.chatSecretSave(secret.name, secret.value))
    attach([secret.name])
  }

  const take = (pasted: string): string => {
    const found = takeKeys(pasted, [...stored, ...drafts.map((d) => d.name)])
    if (!found.secrets.length) return pasted
    setDrafts((list) => [...list, ...found.secrets])
    useApp.getState().toast('info', 'Klucz nie trafił do tekstu. Sprawdź go i zapisz pod polem wiadomości.')
    return found.text
  }

  const keep = async (): Promise<void> => {
    await Promise.all(drafts.map((draft) => store(draft)))
    setDrafts([])
  }

  const chips =
    drafts.length + attached.length ? (
      <ul className="row wrap chat-secrets" aria-label="Sekrety tej rozmowy">
        {drafts.map((draft) => (
          <SecretChip
            key={draft.name}
            name={draft.name}
            onOpen={() => setDialog({ draft })}
            onRemove={() => {
              setDrafts((list) => list.filter((item) => item !== draft))
              setText((text) => swapReference(text, draft.name, ''))
            }}
          />
        ))}
        {attached.map((name) => (
          <SecretChip key={name} name={name} onRemove={() => detach(name)} />
        ))}
      </ul>
    ) : null

  const button = (
    <>
      <Tooltip content="Dodaj sekret: agent dostanie go jako zmienną środowiskową, nie w treści wiadomości">
        <IconButton label="Dodaj sekret" tooltip={false} size="sm" onPress={() => setDialog({})}>
          <KeyRound size={13} />
        </IconButton>
      </Tooltip>
      {dialog && (
        <SecretDialog
          draft={dialog.draft}
          stored={stored}
          attached={attached}
          onClose={() => setDialog(undefined)}
          onStore={async (secret) => {
            await store(secret)
            const { draft } = dialog
            if (draft) {
              setDrafts((list) => list.filter((item) => item !== draft))
              setText((text) => swapReference(text, draft.name, `$${secret.name}`))
            } else setText((text) => `${text}${text && !/\s$/.test(text) ? ' ' : ''}$${secret.name} `)
          }}
          onText={(draft) => {
            setDrafts((list) => list.filter((item) => item !== draft))
            setText((text) => swapReference(text, draft.name, draft.value))
          }}
          onAttach={(name) => {
            attach([name])
            setText((text) => `${text}${text && !/\s$/.test(text) ? ' ' : ''}$${name} `)
          }}
          onDelete={async (name) => {
            setStored(await api.chatSecretRemove(name))
            detach(name)
          }}
        />
      )}
    </>
  )

  return { chips, button, take, keep }
}

interface SecretDialogProps {
  draft?: DraftSecret
  stored: string[]
  attached: string[]
  onClose: () => void
  onStore: (secret: DraftSecret) => Promise<void>
  onText: (draft: DraftSecret) => void
  onAttach: (name: string) => void
  onDelete: (name: string) => Promise<void>
}

function SecretDialog({ draft, stored, attached, onClose, onStore, onText, onAttach, onDelete }: SecretDialogProps) {
  const [name, setName] = useState(draft?.name ?? '')
  const [value, setValue] = useState('')
  const [confirm, setConfirm] = useState<string>()
  const busy = useRef(false)
  const full = secretName(name)
  const secret = draft?.value ?? value.trim()
  const save = () => {
    if (busy.current || !secret) return
    busy.current = true
    void attempt(async () => {
      await onStore({ name: full || freeName('', stored), value: secret })
      onClose()
    }).finally(() => {
      busy.current = false
    })
  }
  return (
    <Modal title={draft ? 'Klucz z wklejonego tekstu' : 'Sekret do wiadomości'} onClose={onClose}>
      <div className="col" style={{ gap: 10 }}>
        <p className="muted small" style={{ margin: 0 }}>
          Wartość trafia do magazynu haseł systemu, a w wiadomości zostaje sama nazwa. Agent dostaje ją jako zmienną
          środowiskową swojego procesu.
        </p>
        {draft ? (
          <p className="small" style={{ margin: 0 }}>
            <span className="muted">Wartość</span> <code>{maskKey(draft.value)}</code>
          </p>
        ) : (
          <TextField label="Wartość" type="password" value={value} onChange={setValue} autoComplete="off" />
        )}
        <TextField label="Nazwa" value={name} onChange={setName} placeholder="VAULT_GITHUB" />
        {stored.includes(full) && (
          <output className="small">Sekret o tej nazwie już jest. Zapis zastąpi jego wartość.</output>
        )}
        <div className="row wrap" style={{ gap: 8, justifyContent: 'flex-end' }}>
          {draft && (
            <Button variant="outline" onPress={() => (onText(draft), onClose())}>
              Zostaw w tekście
            </Button>
          )}
          <Button onPress={save} isDisabled={!secret}>
            Zapisz i dołącz
          </Button>
        </div>
        {!draft && stored.length > 0 && (
          <ul className="prompt-library" aria-label="Zapisane sekrety">
            {stored.map((item) => (
              <li key={item} className="prompt-row">
                <code className="prompt-row-main ellipsis">${item}</code>
                <div className="row" style={{ gap: 4 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    isDisabled={attached.includes(item)}
                    onPress={() => (onAttach(item), onClose())}
                  >
                    Dołącz
                  </Button>
                  {confirm === item ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onPress={() => (setConfirm(undefined), void attempt(() => onDelete(item)))}
                    >
                      Usuń na pewno
                    </Button>
                  ) : (
                    <IconButton label={`Usuń ${item}`} size="sm" onPress={() => setConfirm(item)}>
                      <Trash2 size={13} />
                    </IconButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
