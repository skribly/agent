/* The readable names of model ids (src/shared/model-name.ts) in the model menu. */
import { describe, expect, it } from 'vitest'
import { modelName, shownModel } from '../src/shared/model-name'

describe('modelName', () => {
  it.each([
    ['claude-opus-5-6', 'Opus 5.6'],
    ['claude-sonnet-5-6-20261001', 'Sonnet 5.6'],
    ['claude-fable-5-2[1m]', 'Fable 5.2'],
    ['claude-3-5-haiku-20241022', 'Haiku 3.5'],
    ['opus', 'Opus'],
    ['gpt-5.1-codex', 'GPT-5.1 Codex'],
    ['gemini-3-pro', 'Gemini 3 Pro'],
    ['vendor/some-model:free', 'vendor/some-model:free']
  ])('%s is %s', (id, name) => expect(modelName(id)).toBe(name))
})

describe('shownModel', () => {
  it('adds the version that the agent reports to a chosen family', () => {
    expect(shownModel('opus', 'Opus', 'claude-opus-5-6')).toBe('Opus 5.6')
  })
  it('keeps the chosen model while the agent still reports the one before', () => {
    expect(shownModel('haiku', 'Haiku', 'claude-opus-5-6')).toBe('Haiku')
  })
  it('prefers the label of the list and is empty without a model', () => {
    expect(shownModel('auto', 'Auto (recommended)', undefined)).toBe('Auto (recommended)')
    expect(shownModel(undefined, undefined, undefined)).toBe('')
  })
})
