/*
 * Compatibility with the previous product name. Existing installs, projects and scripts use the old names, so they
 * are kept here as data, and on the main-process side only here. Do not remove them without a migration plan.
 *
 * Holds the former productName (the name of the data folder and of the entry in the system password store), the current
 * app folder in a project and in the home folder, the Windows folder of the command (already on the user's PATH), the
 * environment variable lookup (SKRIBLY_<name> first, then the former SKRYBA_<name>) and the same values under the former
 * variable names for skills and scripts from before the rename.
 */

export const LEGACY_PRODUCT_NAME = 'Skryba Agent Workflow'
export const LEGACY_DOT_DIR = '.skryba'
export const PROJECT_DIR = '.skribly'
export const LEGACY_CLI = 'skryba'
export const LEGACY_TRACKER_KIND = 'skryba'
export const LEGACY_PROTOCOL = 'skryba'
export const LEGACY_HOOK_MARK = '# skryba: usuwa stopki agentów'
export const LEGACY_HOOK_BACKUP_SUFFIX = '.przed-skryba'
export const LEGACY_DOCS_MARK = 'skryba:auto'
export const LEGACY_SHIM_MARK = LEGACY_PRODUCT_NAME
export const LEGACY_THEME_PREFIX = 'builtin:skryba-'
export const LEGACY_HEADER_TERMINAL = 'x-skryba-terminal'
export const LEGACY_HEADER_CWD = 'x-skryba-cwd'
export const LEGACY_WIN_SHIM_DIR = 'Skryba'

export const envValue = (name: string): string | undefined =>
  process.env[`SKRIBLY_${name}`] || process.env[`SKRYBA_${name}`]

export const withLegacyEnv = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).flatMap(([k, v]) =>
      k.startsWith('SKRIBLY_')
        ? [
            [k, v],
            [k.replace('SKRIBLY_', 'SKRYBA_'), v]
          ]
        : [[k, v]]
    )
  )
