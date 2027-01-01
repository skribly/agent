/*
 * The four permission modes of a session: supervised, accept edits, auto (with the agent's own review) and
 * full access. Auto stays in the list but is disabled for an agent without that mode. The same control is used
 * in the chat composer, the new-session dialog and the project settings (the default for new chats).
 */
import { ShieldCheck, Sparkles, SquarePen, Unlock } from 'lucide-react'
import { modeWithinPolicy } from '@shared/agent-policy'
import { modeAvailable, resolvePermissionMode, type PermissionMode } from '@shared/permission-mode'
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
  supervised: 'Agent pyta, zanim coś zmieni.',
  'accept-edits': 'Agent może edytować pliki bez pytania; inne narzędzia nadal pytają.',
  auto: 'Ten agent nie ma trybu auto z własną recenzją.',
  full: 'Agent działa bez pytań o uprawnienia.'
}

const AUTO_HINT = 'Agent sam ocenia polecenia: bezpieczne wykonuje, a ryzykowne pomija.'

const hintOf = (mode: PermissionMode, agent?: string): string =>
  mode === 'auto' && modeAvailable(mode, agent) ? AUTO_HINT : MODE_HINT[mode]

const MODE_ICON: Record<PermissionMode, typeof SquarePen> = {
  supervised: ShieldCheck,
  'accept-edits': SquarePen,
  auto: Sparkles,
  full: Unlock
}

const ALL: PermissionMode[] = ['supervised', 'accept-edits', 'auto', 'full']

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
  const mode = resolvePermissionMode({ permissionMode: value })
  const Icon = MODE_ICON[mode]
  return (
    <DropdownMenu
      placement="bottom start"
      trigger={
        <Tooltip content={`${tr(hintOf(mode, agent))} · ${formatShortcut('mod+shift+m')}`}>
          <Button variant="ghost" size="sm" aria-label={`${tr('Tryb uprawnień')}: ${tr(MODE_LABEL[mode])}`}>
            <Icon size={13} /> <span className="tb-label">{tr(MODE_LABEL[mode])}</span>
          </Button>
        </Tooltip>
      }
    >
      {ALL.map((id) => {
        const ok = modeAvailable(id, agent) && modeWithinPolicy(id, maxMode)
        const ItemIcon = MODE_ICON[id]
        return (
          <MenuItem
            key={id}
            id={id}
            isDisabled={!ok}
            icon={<ItemIcon size={13} />}
            description={tr(
              modeAvailable(id, agent) && !modeWithinPolicy(id, maxMode)
                ? 'Ten tryb blokuje polityka uprawnień.'
                : hintOf(id, agent)
            )}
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
  const mode = resolvePermissionMode({ permissionMode: value })
  return (
    <Choice
      id={id}
      label={tr('Domyślny tryb uprawnień')}
      value={mode}
      onChange={onChange}
      options={ALL.map((item) => ({
        value: item,
        label: tr(MODE_LABEL[item]),
        disabled: !modeAvailable(item, agent) || !modeWithinPolicy(item, maxMode)
      }))}
    />
  )
}
