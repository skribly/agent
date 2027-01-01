/*
 * The readable name of a model id that an agent reports: claude-opus-5-6 is Opus 5.6, gpt-5.1-codex is GPT-5.1 Codex.
 * The vendor prefix, the date at the end and the context mark [1m] are left out; an id of another shape stays as it is.
 */
const word = (part: string): string => part.charAt(0).toUpperCase() + part.slice(1)

export function modelName(id: string): string {
  const plain = id.replace(/\[[^\]]*\]$/, '').replace(/-(?:20\d{6}|latest)$/, '')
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
  if (full.startsWith(`${named} `)) return full
  return label && label !== model ? label : named
}
