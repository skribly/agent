/*
 * A menu or tray rebuild that throws when the display language changes must not stop the other listeners or leave a
 * rejected promise behind that nobody handles.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPreferredSystemLanguages: () => ['en-US'], getLocale: () => 'en-US', getPath: () => '/tmp' }
}))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ language: 'en' }) }))
vi.mock('../src/main/services/user-languages', () => ({ userLanguage: () => undefined, userLanguages: () => [] }))
vi.mock('../src/main/services/i18n', () => ({ i18nCache: () => ({}) }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('onUiLanguageChange', () => {
  const rejections: unknown[] = []
  const note = (reason: unknown) => rejections.push(reason)
  afterEach(() => process.off('unhandledRejection', note))

  it('tells every listener even when the first one throws, and rejects nothing', async () => {
    process.on('unhandledRejection', note)
    const { onUiLanguageChange, uiLanguageChanged } = await import('../src/main/services/ui-language')
    const second = vi.fn<() => void>()
    onUiLanguageChange(() => {
      throw new Error('menu gone')
    })
    onUiLanguageChange(second)
    uiLanguageChanged()
    await flush()
    expect(second).toHaveBeenCalledTimes(1)
    expect(rejections).toEqual([])
  })
})
