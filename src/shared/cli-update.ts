/*
 * How the app tells that a newer version of an agent's CLI exists, and which command updates it.
 * The version check only covers agents installed with npm (the public registry); a brew or curl install has no
 * comparable public number here. The update command is the agent's own when it has one (claude update), otherwise
 * the install command again, or brew upgrade for a brew install.
 */

export interface AgentCliUpdate {
  current: string
  latest: string
  command: string
}

export const npmPackageOf = (install: string): string | undefined => {
  const match = /^\s*npm install -g (@?[\w.-]+(?:\/[\w.-]+)?)/.exec(install)
  return match?.[1]
}

export const updateCommandOf = (install: string, command?: string): string => {
  if (command === 'claude') return 'claude update'
  const brew = /^\s*brew install (\S+)/.exec(install)
  if (brew) return `brew upgrade ${brew[1]}`
  return install.trim()
}

export const versionParts = (value: string): number[] | undefined => {
  const match = /(\d+(?:\.\d+){0,3})/.exec(value)
  if (!match) return undefined
  return match[1].split('.').map((n) => Number(n))
}

export const isNewer = (current: string, latest: string): boolean => {
  const have = versionParts(current)
  const want = versionParts(latest)
  if (!have || !want) return false
  const n = Math.max(have.length, want.length)
  for (let i = 0; i < n; i++) {
    const a = have[i] ?? 0
    const b = want[i] ?? 0
    if (b > a) return true
    if (b < a) return false
  }
  return false
}
