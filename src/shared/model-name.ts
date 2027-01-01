/*
 * The readable name of a model id that an agent reports: claude-opus-5-6 is Opus 5.6, gpt-5.1-codex is GPT-5.1 Codex.
 * The vendor prefix and the date at the end are left out, and a context mark such as [1m] becomes (1M); an id of another
 * shape stays as it is. Two ids that would read the same in one list keep their ids.
 */
const word = (part: string): string => part.charAt(0).toUpperCase() + part.slice(1)

export function modelName(id: string): string {
  const mark = /\[([^\]]+)\]$/.exec(id)
  if (mark) {
    const base = id.slice(0, mark.index)
    const name = modelName(base)
    return name === base ? id : `${name} (${mark[1].toUpperCase()})`
  }
  const plain = id.replace(/-(?:20\d{6}|latest)$/, '')
  const claude = /^(?:claude-)?(fable|opus|sonnet|haiku)(?:-(\d{1,2})(?:[-.](\d{1,2}))?)?$/.exec(plain)
  if (claude) return [word(claude[1]), [claude[2], claude[3]].filter(Boolean).join('.')].filter(Boolean).join(' ')
  const older = /^claude-(\d)(?:-(\d))?-(opus|sonnet|haiku)$/.exec(plain)
  if (older) return `${word(older[3])} ${[older[1], older[2]].filter(Boolean).join('.')}`
  const gpt = /^gpt-(\d[\w.]*)((?:-[a-z]+)*)$/.exec(plain)
  if (gpt) return [`GPT-${gpt[1]}`, ...gpt[2].split('-').filter(Boolean).map(word)].join(' ')
  const other = /^(gemini|grok|composer)-(\d[\d.]*)((?:-[a-z]+)*)$/.exec(plain)
  if (other) return [word(other[1]), other[2], ...other[3].split('-').filter(Boolean).map(word)].join(' ')
  return id
}

export function shownModel(model: string | undefined, label: string | undefined, reported: string | undefined): string {
  if (!model) return reported ? modelName(reported) : ''
  const named = modelName(model)
  const full = reported ? modelName(reported) : ''
  if (/^(?:fable|opus|sonnet|haiku)$/.test(model) && full.startsWith(`${named} `)) return full
  return label && label !== model ? label : named
}

export function modelRows(models: ReadonlyArray<{ id: string; label: string }>): string[] {
  const names = models.map((m) => (m.label === m.id ? modelName(m.id) : m.label))
  return names.map((name, i) => (names.indexOf(name) === names.lastIndexOf(name) ? name : models[i].label))
}
