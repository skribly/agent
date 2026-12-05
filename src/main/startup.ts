/*
 * The order of the app's start, apart from Electron so tests can drive it with fakes. The login shell's environment
 * (env.ts, at most 5 s) is read beside the main window instead of before it, so the window paints at once. One shared
 * promise, `ready`, settles when that environment is merged into PATH and the work that needs it is done (restoring
 * panes, among others); the interface's requests and everything else that spawns wait for it through afterReady, so
 * nothing starts with the short PATH an app opened from Finder or the Dock gets. `ready` never rejects: a shell that
 * fails or never answers leaves the PATH the app was started with.
 */

export interface StartupSteps {
  shellEnv: () => Promise<void>
  openWindow: (ready: Promise<void>) => void
  withPath: () => Promise<unknown> | unknown
}

export function startup(steps: StartupSteps): Promise<void> {
  const env = steps.shellEnv().catch(() => undefined)
  const ready = env
    .then(() => steps.withPath())
    .then(
      () => undefined,
      () => undefined
    )
  steps.openWindow(ready)
  return ready
}

export const afterReady =
  <A extends unknown[], R>(ready: Promise<void>, run: (...args: A) => R) =>
  async (...args: A): Promise<Awaited<R>> => {
    await ready
    return await run(...args)
  }
