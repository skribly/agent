/*
 * The permission mode of a session: supervised, accept edits, auto (with the agent's own review) or full access. Only
 * the modes that the agent has are listed, and an agent without such a switch shows a note instead. The same control is
 * used in the chat composer, the new-session dialog and the project settings (the default for new chats).
 */
import { ShieldCheck, Sparkles, SquarePen, Unlock } from 'lucide-react'
import { modeWithinPolicy } from '@shared/agent-policy'
import {
  availableModes,
  fitPermissionMode,
  followsOwnRules,
  DEFAULT_PERMISSION_MODE,
  type PermissionMode
} from '@shared/permission-mode'
import { useApp } from '../store/app'
import { tr } from '../i18n'
import { formatShortcut } from '../lib/shortcuts'
import { Button } from '@skribly/ui/actions'
import { Choice } from './ui'
import { DropdownMenu, MenuItem, Tooltip } from '@skribly/ui/overlays'

export const MODE_LABEL: Record<PermissionMode, string> = {
  supervised: 'Nadzorowany',
  'accept-edits': 'Akceptuj edycje',
  auto: 'Auto (recenzja agenta)',
  full: 'Pełny dostęp'
}

const MODE_HINT: Record<PermissionMode, string> = {
  supervised: 'Agent czyta i odpowiada, ale niczego nie zmienia.',
  'accept-edits': 'Agent edytuje pliki bez pytania, a polecenia może odrzucić.',
  auto: 'Agent sam ocenia każdą czynność: bezpieczne wykonuje, ryzykowne odrzuca.',
  full: 'Agent działa bez pytań o uprawnienia.'
}

const MODE_ICON: Record<PermissionMode, typeof SquarePen> = {
  supervised: ShieldCheck,
  'accept-edits': SquarePen,
  auto: Sparkles,
  full: Unlock
}

const OwnRules = () => <span className="small muted own-rules">{tr('Uprawnienia według ustawień agenta')}</span>

export function PermissionModePicker({
  value,
  agent,
  onChange
}: {
  value?: PermissionMode
  agent?: string
  onChange: (mode: PermissionMode) => void
}) {
  const maxMode = useApp((s) => s.policy?.effective.maxPermissionMode)
  const mode = fitPermissionMode(value ?? DEFAULT_PERMISSION_MODE, agent)
  const Icon = MODE_ICON[mode]
  if (followsOwnRules(agent)) return <OwnRules />
  return (
    <DropdownMenu
      placement="bottom start"
      trigger={
        <Tooltip content={`${tr(MODE_HINT[mode])} · ${formatShortcut('mod+shift+m')}`}>
          <Button variant="ghost" size="sm" aria-label={`${tr('Tryb uprawnień')}: ${tr(MODE_LABEL[mode])}`}>
            <Icon size={13} /> <span className="tb-label">{tr(MODE_LABEL[mode])}</span>
          </Button>
        </Tooltip>
      }
    >
      {availableModes(agent).map((id) => {
        const ok = modeWithinPolicy(id, maxMode)
        const ItemIcon = MODE_ICON[id]
        return (
          <MenuItem
            key={id}
            id={id}
            isDisabled={!ok}
            icon={<ItemIcon size={13} />}
            description={tr(ok ? MODE_HINT[id] : 'Ten tryb blokuje polityka uprawnień.')}
            onAction={() => onChange(id)}
          >
            {tr(MODE_LABEL[id])}
          </MenuItem>
        )
      })}
    </DropdownMenu>
  )
}

export function PermissionModeSelect({
  value,
  agent,
  onChange,
  id
}: {
  value?: PermissionMode
  agent?: string
  onChange: (mode: PermissionMode) => void
  id?: string
}) {
  const maxMode = useApp((s) => s.policy?.effective.maxPermissionMode)
  const mode = fitPermissionMode(value ?? DEFAULT_PERMISSION_MODE, agent)
  if (followsOwnRules(agent)) return <OwnRules />
  return (
    <Choice
      id={id}
      label={tr('Domyślny tryb uprawnień')}
      value={mode}
      onChange={onChange}
      options={availableModes(agent).map((item) => ({
        value: item,
        label: tr(MODE_LABEL[item]),
        disabled: !modeWithinPolicy(item, maxMode)
      }))}
    />
  )
}
