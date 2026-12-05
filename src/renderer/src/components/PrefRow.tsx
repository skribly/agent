/*
 * One row of Settings for a choice of src/shared/preferences.ts: the title and hint, the control and a reset button
 * that writes the default back (disabled while the default is in place). The row id is "setting-" followed by the key,
 * or by the key, a dot and the field, which the Settings search scrolls to. PrefSelect is the kit's Select for such a
 * choice, with its own label and hint, so the field is named once.
 */
import { RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { isDefault, resetPatch, type PreferenceKey, type Preferences } from '@shared/preferences'
import { IconButton } from '@skribly/ui/actions'
import { Select } from '@skribly/ui/forms'
import { attempt, useApp } from '../store/app'

export const anchorId = (key: string, field?: string): string => `setting-${field ? `${key}.${field}` : key}`

export function ResetSetting<K extends PreferenceKey>({
  setting,
  field
}: {
  setting: K
  field?: keyof Preferences[K]
}) {
  const settings = useApp((s) => s.settings)
  const saveSettings = useApp((s) => s.saveSettings)
  if (!settings) return null
  const name = anchorId(setting, field as string | undefined)
  return (
    <IconButton
      label="Przywróć domyślne"
      variant="ghost"
      size="sm"
      data-reset={name}
      isDisabled={isDefault(settings, setting, field)}
      onPress={() => void attempt(() => saveSettings(resetPatch(settings, setting, field)))}
    >
      <RotateCcw />
    </IconButton>
  )
}

export function PrefRow<K extends PreferenceKey>({
  title,
  text,
  setting,
  field,
  children
}: {
  title: string
  text?: string
  setting: K
  field?: keyof Preferences[K]
  children: ReactNode
}) {
  return (
    <div className="setting" id={anchorId(setting, field as string | undefined)}>
      <div className="text">
        <strong>{title}</strong>
        {text && <span>{text}</span>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {children}
        <ResetSetting setting={setting} field={field} />
      </div>
    </div>
  )
}

export function PrefSelect<K extends PreferenceKey, V extends string>({
  label,
  text,
  setting,
  field,
  value,
  items,
  onChange
}: {
  label: string
  text?: string
  setting: K
  field?: keyof Preferences[K]
  value: V
  items: Array<{ id: V; label: string }>
  onChange: (value: V) => void
}) {
  return (
    <div className="setting" id={anchorId(setting, field as string | undefined)}>
      <div className="grow" style={{ minWidth: 0, maxWidth: 420 }}>
        <Select
          label={label}
          description={text}
          items={items}
          selectedKey={value}
          onSelectionChange={(key) => key !== null && onChange(String(key) as V)}
        />
      </div>
      <ResetSetting setting={setting} field={field} />
    </div>
  )
}
