/*
 * Windows Subsystem for Linux: running a pane's shell and agent inside a WSL distribution instead of in Windows. The
 * module is pure: the folder of the pane as WSL sees it, the check of a distribution name and the command that opens
 * the pane. Skribly only opens `wsl.exe`; the agent has to be installed inside the distribution.
 */

export interface WslSetting {
  enabled: boolean
  distro?: string
}

const DISTRO = /^[A-Za-z0-9][\w.-]{0,63}$/

export const validDistro = (name: unknown): name is string => typeof name === 'string' && DISTRO.test(name)

export interface WslFolder {
  path: string
  distro?: string
}

function withoutFinalSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

export function wslFolder(winPath: string): WslFolder | undefined {
  const text = winPath.trim()
  const unc = /^\\\\(?:wsl\$|wsl\.localhost)\\([^\\]+)(?:\\(.*))?$/i.exec(text)
  if (unc) {
    const rest = (unc[2] || '').replace(/\\/g, '/')
    return { path: withoutFinalSlashes(`/${rest}`) || '/', distro: unc[1] }
  }
  const drive = /^([A-Za-z]):[\\/]?(.*)$/.exec(text)
  if (!drive) return undefined
  const rest = withoutFinalSlashes(drive[2].replace(/\\/g, '/'))
  return { path: `/mnt/${drive[1].toLowerCase()}${rest ? `/${rest}` : ''}` }
}

export function wslSpawn(setting: WslSetting, cwd: string): { file: string; args: string[] } | undefined {
  if (!setting.enabled) return undefined
  const folder = wslFolder(cwd)
  const distro = folder?.distro || (validDistro(setting.distro) ? setting.distro : undefined)
  if (distro !== undefined && !validDistro(distro)) return undefined
  return {
    file: 'wsl.exe',
    args: [...(distro ? ['-d', distro] : []), ...(folder ? ['--cd', folder.path] : ['--cd', '~'])]
  }
}
