/*
 * The shared demo cast of Skribly as the demo mode uses it: the people, projects and labels of demo-cast.json, the
 * Agent's copy of core's cast (scripts/demo-cast.mjs writes it, test/demo-cast.test.ts compares it with core). Every
 * app's screenshots show the same fictional people working on the same projects, so the tasks, comments, commits and
 * labels of src/renderer/src/lib/mock.ts name people and projects only through these helpers. castText picks the
 * Polish or the English text of an entry, the two languages the cast is written in; a demo in any other language
 * shows the English text, like the rest of the demo data.
 */
import cast from './demo-cast.json'

export type CastPersonKey = 'anna' | 'ben' | 'celina' | 'daniel' | 'ewa' | 'frank' | 'marta' | 'oliver'
export type CastProjectKey = 'website-refresh' | 'mobile-app' | 'team-handbook' | 'brand-refresh' | 'support-desk'
export type CastLabelKey = 'bug' | 'feature' | 'design' | 'docs' | 'accessibility' | 'urgent'
export type CastTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info'

export interface CastText {
  pl: string
  en: string
}

export interface CastPerson {
  key: CastPersonKey
  name: string
  email: string
  initials: string
  locale: 'pl' | 'en'
}

export interface CastProject {
  key: CastProjectKey
  organisation: string
  slug: string
  name: CastText
  lead: CastPersonKey
  members: CastPersonKey[]
}

export interface CastLabel {
  key: CastLabelKey
  name: CastText
  tone: CastTone
}

export const CAST_PEOPLE = cast.people as CastPerson[]
export const CAST_PROJECTS = cast.projects as CastProject[]
export const CAST_LABELS = cast.labels as CastLabel[]

function entry<T extends { key: string }>(list: T[], key: string, kind: string): T {
  const found = list.find((e) => e.key === key)
  if (!found) throw new Error(`The demo cast has no ${kind} "${key}".`)
  return found
}

export const castPerson = (key: CastPersonKey): CastPerson => entry(CAST_PEOPLE, key, 'person')
export const castProject = (key: CastProjectKey): CastProject => entry(CAST_PROJECTS, key, 'project')
export const castLabel = (key: CastLabelKey): CastLabel => entry(CAST_LABELS, key, 'label')

export const castText = (text: CastText, polish: boolean): string => (polish ? text.pl : text.en)

export const castHandle = (key: CastPersonKey): string => castPerson(key).email.split('@')[0].replace(/\./g, '-')
