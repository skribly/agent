/*
 * The More menu of the chat composer. The row under the message field holds only what is used in most messages
 * (attach, model, permission mode, send); every other action of the conversation is here, by its name, in groups:
 * the message that is being written, the conversation, the project, and what happens while the agent answers. The composer owns the actions and only says which
 * of them can be used now.
 */
import {
  Archive,
  ArchiveRestore,
  BookMarked,
  BookmarkPlus,
  Ellipsis,
  GitPullRequest,
  KeyRound,
  Lightbulb,
  MessagesSquare,
  Rocket,
  RotateCcw,
  Share2,
  Slash,
  Smartphone,
  SquareTerminal,
  Target
} from 'lucide-react'
import { useMemo } from 'react'
import { IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuCheckItem, MenuItem, MenuLabel } from '@skribly/ui/overlays'
import { formatShortcut } from '../lib/shortcuts'
import { useChats, type Chat } from '../store/chats'
import { Spinner } from './ui'

interface ComposerMoreProps {
  chat: Chat
  busy: boolean
  hasText: boolean
  hasDraft: boolean
  hasStash: boolean
  canSuggest: boolean
  canShip: boolean
  shared: boolean
  onCommands: () => void
  onLibrary: (mode: 'save' | 'pick') => void
  onStash: () => void
  onRestore: () => void
  onSuggest: () => void
  onSecret: () => void
  onGoal: () => void
  onFresh: () => void
  onSide: () => void
  onTerminal: () => void
  onRemote?: () => void
  onShare: () => void
  onWatch: () => void
  onShip: () => void
}

const STEER = 'steer'

export function ComposerMore({ chat, busy, ...on }: ComposerMoreProps) {
  const steer = chat.steer !== false
  const selected = useMemo(() => new Set(steer ? [STEER] : []), [steer])
  const fresh = !chat.busy && chat.messages.length > 0 && chat.messages.at(-1)?.fresh !== true
  return (
    <DropdownMenu
      placement="top start"
      trigger={
        <IconButton label="Więcej" size="sm">
          {busy ? <Spinner /> : <Ellipsis size={15} />}
        </IconButton>
      }
    >
      <MenuLabel label="Wiadomość">
        <MenuItem icon={<Slash size={13} />} onAction={on.onCommands}>
          Polecenia
        </MenuItem>
        <MenuItem icon={<BookMarked size={13} />} onAction={() => on.onLibrary('pick')}>
          Zapisane prompty
        </MenuItem>
        <MenuItem icon={<BookmarkPlus size={13} />} isDisabled={!on.hasText} onAction={() => on.onLibrary('save')}>
          Zapisz ten prompt
        </MenuItem>
        <MenuItem icon={<Lightbulb size={13} />} isDisabled={!on.canSuggest} onAction={on.onSuggest}>
          Podpowiedz następną wiadomość
        </MenuItem>
        <MenuItem
          icon={<Archive size={13} />}
          shortcut={formatShortcut('mod+s')}
          isDisabled={!on.hasDraft}
          onAction={on.onStash}
        >
          Schowaj szkic
        </MenuItem>
        <MenuItem icon={<ArchiveRestore size={13} />} isDisabled={!on.hasStash} onAction={on.onRestore}>
          Przywróć szkic
        </MenuItem>
        <MenuItem icon={<KeyRound size={13} />} onAction={on.onSecret}>
          Dodaj sekret
        </MenuItem>
      </MenuLabel>
      <MenuLabel label="Rozmowa">
        <MenuItem icon={<Target size={13} />} onAction={on.onGoal}>
          {chat.goal ? 'Zmień cel' : 'Ustaw cel'}
        </MenuItem>
        <MenuItem icon={<RotateCcw size={13} />} isDisabled={!fresh} onAction={on.onFresh}>
          Nowy kontekst
        </MenuItem>
        {!chat.side && (
          <MenuItem icon={<MessagesSquare size={13} />} isDisabled={!chat.projectId} onAction={on.onSide}>
            Czat poboczny
          </MenuItem>
        )}
        <MenuItem icon={<SquareTerminal size={13} />} onAction={on.onTerminal}>
          Otwórz w terminalu
        </MenuItem>
        {on.onRemote && (
          <MenuItem icon={<Smartphone size={13} />} onAction={on.onRemote}>
            Remote Control
          </MenuItem>
        )}
        <MenuItem icon={<Share2 size={13} />} onAction={on.onShare}>
          {on.shared ? 'Link dla gościa' : 'Udostępnij gościowi'}
        </MenuItem>
      </MenuLabel>
      <MenuLabel label="Projekt">
        <MenuItem icon={<GitPullRequest size={13} />} onAction={on.onWatch}>
          Śledź PR
        </MenuItem>
        <MenuItem icon={<Rocket size={13} />} isDisabled={!on.canShip} onAction={on.onShip}>
          Wyślij do recenzji
        </MenuItem>
      </MenuLabel>
      <MenuLabel
        label="Gdy agent odpowiada"
        selectionMode="multiple"
        selectedKeys={selected}
        onSelectionChange={(keys) =>
          useChats.getState().patch(chat.id, { steer: keys === 'all' || new Set([...keys].map(String)).has(STEER) })
        }
      >
        <MenuCheckItem
          id={STEER}
          textValue="Steruj w trakcie tury"
          description="Wiadomość trafia do trwającej odpowiedzi"
        >
          Steruj w trakcie tury
        </MenuCheckItem>
      </MenuLabel>
    </DropdownMenu>
  )
}
