/*
 * The language select of the title bar and of Settings, in the look of the language switch of the Skribly sites.
 *
 * The trigger shows a globe and the current language by its native name. It opens a searchable list: "System" at the
 * top (with the language it resolves to), "Installed" (English, the shipped translations and the user's own
 * languages, which work offline) and "More languages" (machine translated, marked as such). Typing filters by native
 * name, by the name in the interface language, by the Polish name, the English name and the code; a valid code that
 * matches no listed language can be chosen as it is. It is React Aria's Select with an Autocomplete inside the popover, so the arrows move through
 * the list while focus stays in the search field, Enter picks, Escape closes and focus returns to the trigger, and a
 * screen reader hears the select, the sections and each name in its own language (lang on every option). The list is
 * kept out of the DOM translator (data-no-i18n): the names are already in their own language and the few labels go
 * through tr(). A choice applies at once and is saved in Settings by the caller. The title bar adds a footer that
 * opens Settings, "Translate the Agent".
 */

import { Check, ChevronDown, Globe, Languages, Search } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
  Autocomplete,
  Button,
  Header,
  Input,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  SearchField,
  Select,
  SelectValue,
  useFilter,
  type Key
} from 'react-aria-components'
import { isLangCode } from '@shared/i18n'
import { resolveUiLanguage, SYSTEM_LANGUAGE } from '@shared/ui-language'
import { currentLocale, tr } from './current'
import { installedCodes, systemLocales, useI18n, useUserLanguages } from './index'
import { LANGUAGES, languageLabel, languageNamePl } from './languages'

interface Choice {
  code: string
  native: string
  local: string
  search: string
  badge?: 'machine' | 'yours'
}

const localName = (code: string): string => {
  try {
    return new Intl.DisplayNames([currentLocale()], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

const englishName = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? ''
  } catch {
    return ''
  }
}

function choiceOf(code: string, badge?: Choice['badge'], native?: string): Choice {
  const name = native || languageLabel(code)
  const local = localName(code)
  return {
    code,
    native: name,
    local: local.toLocaleLowerCase() === name.toLocaleLowerCase() ? '' : local,
    search: [name, local, languageNamePl(code), englishName(code), code].join(' '),
    badge
  }
}

export function useLanguageChoices(value: string) {
  const users = useUserLanguages((s) => s.list)
  useI18n((s) => s.lang)
  return useMemo(() => {
    const installed = installedCodes()
    const own = new Map(users.map((u) => [u.code, u]))
    const installedChoices = installed.map((code) =>
      choiceOf(code, own.has(code) ? 'yours' : undefined, own.get(code)?.name)
    )
    const more = LANGUAGES.filter((l) => !installed.includes(l.code)).map((l) => choiceOf(l.code, 'machine'))
    if (value !== SYSTEM_LANGUAGE && !installed.includes(value) && !more.some((c) => c.code === value))
      more.unshift(choiceOf(value, 'machine'))
    return { installed: installedChoices, more }
  }, [users, value])
}

function Option({ choice, label }: { choice: Choice; label?: string }) {
  return (
    <ListBoxItem id={choice.code} textValue={choice.search} className="lang-option">
      {({ isSelected }) => (
        <>
          <span className="lang-option-text">
            <span className="lang-option-name" lang={choice.code === SYSTEM_LANGUAGE ? undefined : choice.code}>
              {label ?? choice.native}
            </span>
            {choice.local || choice.badge ? (
              <span className="lang-option-meta">
                {choice.local}
                {choice.badge === 'machine' && <span className="lang-badge">{tr('tłumaczenie maszynowe')}</span>}
                {choice.badge === 'yours' && <span className="lang-badge yours">{tr('Twoje tłumaczenie')}</span>}
              </span>
            ) : null}
          </span>
          <span className="lang-option-code">{choice.code === SYSTEM_LANGUAGE ? '' : choice.code}</span>
          <Check
            aria-hidden="true"
            className="lang-option-check"
            style={{ visibility: isSelected ? 'visible' : 'hidden' }}
          />
        </>
      )}
    </ListBoxItem>
  )
}

export function LanguageSelect({
  value,
  onChange,
  variant = 'field',
  onTranslate
}: {
  value: string
  onChange: (code: string) => void
  variant?: 'toolbar' | 'field'
  onTranslate?: () => void
}) {
  const { installed, more } = useLanguageChoices(value)
  const { contains } = useFilter({ sensitivity: 'base' })
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const lang = useI18n((s) => s.lang)
  const resolved = value === SYSTEM_LANGUAGE ? resolveUiLanguage(value, systemLocales(), installedCodes()) : value
  const system = choiceOf(SYSTEM_LANGUAGE, undefined, tr('Jak system'))
  system.local = languageLabel(resolved)
  system.search = `${tr('Jak system')} system ${SYSTEM_LANGUAGE}`
  const typed = query.trim()
  const matches = typed ? [...installed, ...more].some((c) => contains(c.search, typed)) : true
  const custom = typed && isLangCode(typed) && !matches ? choiceOf(typed, 'machine') : undefined
  const shownName = value === SYSTEM_LANGUAGE ? languageLabel(resolved) : languageLabel(value)
  const label = tr('Język interfejsu')

  return (
    <Select
      aria-label={value === SYSTEM_LANGUAGE ? `${label}: ${shownName} (${tr('Jak system')})` : `${label}: ${shownName}`}
      selectedKey={value}
      onSelectionChange={(key: Key | null) => key !== null && onChange(String(key))}
      onOpenChange={(open) => (open ? requestAnimationFrame(() => search.current?.focus()) : setQuery(''))}
      className={`lang-select lang-select-${variant}`}
      data-no-i18n
      data-lang={lang}
    >
      <Button className="lang-trigger" data-tour={variant === 'toolbar' ? 'language' : undefined}>
        <Globe aria-hidden="true" className="lang-trigger-icon" />
        <SelectValue className="lang-trigger-value">
          {() => (
            <span lang={resolved}>
              {shownName}
              {value === SYSTEM_LANGUAGE && variant === 'field' ? (
                <span className="lang-trigger-hint"> · {tr('Jak system')}</span>
              ) : null}
            </span>
          )}
        </SelectValue>
        <ChevronDown aria-hidden="true" className="lang-trigger-chevron" />
      </Button>
      <Popover className="lang-popover" placement="bottom end" offset={6} data-no-i18n>
        <Autocomplete filter={contains} inputValue={query} onInputChange={setQuery}>
          <SearchField className="lang-search" aria-label={tr('Szukaj języka')}>
            <Search aria-hidden="true" className="lang-search-icon" />
            <Input ref={search} className="lang-search-input" placeholder={tr('Szukaj języka…')} />
          </SearchField>
          <ListBox
            className="lang-list"
            aria-label={label}
            renderEmptyState={() => <p className="lang-empty">{tr('Nie ma takiego języka')}</p>}
          >
            <ListBoxSection className="lang-section">
              <Option choice={system} />
            </ListBoxSection>
            <ListBoxSection className="lang-section">
              <Header className="lang-section-head">{tr('Zainstalowane')}</Header>
              {installed.map((c) => (
                <Option key={c.code} choice={c} />
              ))}
            </ListBoxSection>
            <ListBoxSection className="lang-section">
              <Header className="lang-section-head">{tr('Więcej języków')}</Header>
              {custom && <Option key={`custom-${custom.code}`} choice={custom} />}
              {more.map((c) => (
                <Option key={c.code} choice={c} />
              ))}
            </ListBoxSection>
          </ListBox>
        </Autocomplete>
        {onTranslate && (
          <Button className="lang-footer" onPress={onTranslate}>
            <Languages aria-hidden="true" className="lang-search-icon" />
            {tr('Przetłumacz Agenta…')}
          </Button>
        )}
      </Popover>
    </Select>
  )
}
