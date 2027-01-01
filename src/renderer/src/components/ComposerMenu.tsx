/*
 * The one menu of the chat composer for everything that is not needed for every message: each action has its name, the
 * groups say what it works on, and a switch decides if a message steers a running turn. An action runs after the menu
 * has given the focus back, so a field that it opens keeps the focus.
 */
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@skribly/ui/actions'
import { DropdownMenu, MenuCheckItem, MenuItem, MenuLabel, Tooltip } from '@skribly/ui/overlays'
import { tr } from '../i18n'

export interface ComposerAction {
  id: string
  label: string
  icon: ReactNode
  shortcut?: string
  disabled?: boolean
  run: () => void
}

export interface ComposerActionGroup {
  label: string
  actions: ComposerAction[]
}

export const afterMenu = (run: () => void): void => void requestAnimationFrame(() => requestAnimationFrame(run))

export function ComposerMenu({
  groups,
  steer,
  onSteer
}: {
  groups: ComposerActionGroup[]
  steer: boolean
  onSteer: (on: boolean) => void
}) {
  return (
    <DropdownMenu
      placement="top start"
      className="composer-menu"
      trigger={
        <Tooltip content="Więcej działań">
          <Button variant="ghost" size="sm" aria-label={tr('Więcej działań')}>
            <Ellipsis size={15} aria-hidden />
          </Button>
        </Tooltip>
      }
    >
      {groups.map((group) => (
        <MenuLabel key={group.label} label={tr(group.label)}>
          {group.actions.map((action) => (
            <MenuItem
              key={action.id}
              id={action.id}
              icon={action.icon}
              textValue={tr(action.label)}
              {...(action.shortcut ? { shortcut: action.shortcut } : {})}
              isDisabled={action.disabled === true}
              onAction={() => afterMenu(action.run)}
            >
              {tr(action.label)}
            </MenuItem>
          ))}
        </MenuLabel>
      ))}
      <MenuLabel
        label={tr('Gdy agent pracuje')}
        selectionMode="multiple"
        selectedKeys={steer ? ['steer'] : []}
        onSelectionChange={(keys) => onSteer(keys === 'all' || keys.has('steer'))}
      >
        <MenuCheckItem
          id="steer"
          textValue={tr('Steruj w trakcie tury')}
          description={tr('Wiadomość trafia od razu do agenta, który to obsługuje. Inaczej czeka w kolejce.')}
        >
          {tr('Steruj w trakcie tury')}
        </MenuCheckItem>
      </MenuLabel>
    </DropdownMenu>
  )
}
