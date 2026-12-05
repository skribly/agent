/*
 * Tests of the task stages: size parsing from STATE.md, the model suggestion by size, settings normalisation and the
 * stage instructions (read-only stages say so, no tracker text, drafts land in drafts/, the end-to-end stage installs
 * and commits nothing).
 */
import { describe, expect, it } from 'vitest'
import {
  DRAFT_FILES,
  normalizeStageModels,
  parseTaskSize,
  stageDef,
  stagePrompt,
  stageSize,
  suggestModel,
  validEffort,
  validModel
} from '../src/shared/task-stages'

describe('parseTaskSize', () => {
  it('reads Polish and English words', () => {
    expect(parseTaskSize('Etap: analiza\nRozmiar: duży\n')).toBe('large')
    expect(parseTaskSize('Rozmiar: małe.')).toBe('small')
    expect(parseTaskSize('rozmiar: Medium')).toBe('medium')
    expect(parseTaskSize('Rozmiar: średni')).toBe('medium')
  })
  it('gives nothing for a placeholder or a missing line', () => {
    expect(parseTaskSize('Rozmiar: ?')).toBeUndefined()
    expect(parseTaskSize('Etap: analiza')).toBeUndefined()
    expect(parseTaskSize(null)).toBeUndefined()
  })
})

describe('suggestModel', () => {
  const plans = normalizeStageModels({
    claude: {
      mode: 'size',
      small: { model: 'haiku', effort: 'low' },
      medium: { model: 'sonnet' },
      large: { model: 'opus', effort: 'high' }
    },
    codex: { mode: 'always', always: { model: 'gpt-5-codex' } },
    gemini: { mode: 'none', large: { model: 'pro' } }
  })
  it('uses large for plan, review and estimate', () => {
    for (const stage of ['plan', 'review', 'estimate'] as const)
      expect(suggestModel(plans, 'claude', stage, 'small')).toEqual({ size: 'large', model: 'opus', effort: 'high' })
  })
  it('uses the recorded size for start and implement, medium when none', () => {
    expect(suggestModel(plans, 'claude', 'start', 'small').model).toBe('haiku')
    expect(suggestModel(plans, 'claude', 'implement').model).toBe('sonnet')
    expect(stageSize('implement')).toBe('medium')
  })
  it('uses small for the text drafts', () => {
    expect(suggestModel(plans, 'claude', 'comment', 'large').model).toBe('haiku')
    expect(suggestModel(plans, 'claude', 'mr').size).toBe('small')
  })
  it('honours always and none', () => {
    expect(suggestModel(plans, 'codex', 'plan').model).toBe('gpt-5-codex')
    expect(suggestModel(plans, 'gemini', 'plan')).toEqual({ size: 'large' })
    expect(suggestModel(plans, 'cursor', 'plan')).toEqual({ size: 'large' })
  })
})

describe('normalizeStageModels', () => {
  it('drops names that could not be a model or an effort', () => {
    const out = normalizeStageModels({
      claude: { mode: 'size', small: { model: 'a b; rm -rf /', effort: 'HIGH' }, large: { model: 'opus' } },
      'bad agent!': { mode: 'size' },
      x: 'nope'
    })
    expect(out).toEqual({ claude: { mode: 'size', large: { model: 'opus' } } })
    expect(normalizeStageModels(null)).toEqual({})
  })
  it('checks single values', () => {
    expect(validModel('claude-opus-5-5[1m]')).toBe(true)
    expect(validModel('--dangerously')).toBe(false)
    expect(validModel('a\nb')).toBe(false)
    expect(validEffort('xhigh')).toBe(true)
    expect(validEffort('-x')).toBe(false)
  })
})

describe('stagePrompt', () => {
  const ctx = { key: 'SKLEP-1', rel: '.skribly/tasks/SKLEP-1', baseBranch: 'develop' }
  it('marks read-only stages and names their draft file', () => {
    for (const stage of ['estimate', 'comment', 'mr'] as const) {
      const text = stagePrompt(stage, ctx)
      expect(text).toContain('Tylko odczyt')
      expect(text).toContain(`${ctx.rel}/${DRAFT_FILES[stage]}`)
    }
  })
  it('keeps the binding notes rule in stages that may write', () => {
    for (const stage of ['plan', 'implement', 'review'] as const)
      expect(stagePrompt(stage, ctx)).toContain('Notatki od osoby (wiążące)')
    expect(stagePrompt('review', ctx)).toContain('względem develop')
  })
  it('drafts end-to-end tests from the criteria without installing or committing anything', () => {
    const text = stagePrompt('e2e', ctx)
    expect(text).toContain(`${ctx.rel}/${DRAFT_FILES.e2e}`)
    expect(text).toContain(`${ctx.rel}/drafts/e2e/`)
    expect(text).toContain('kryteriów akceptacji')
    expect(text).toContain('| Kryterium | Test | Wynik | Zrzut |')
    expect(text).toContain('Niczego nie instaluj')
    expect(text).toContain('Nie commituj')
    expect(text).toContain('Notatki od osoby (wiążące)')
    expect(stageDef('e2e')).toMatchObject({ readOnly: false, sizing: 'task', draft: 'e2e' })
    expect(stageSize('e2e', 'small')).toBe('small')
  })
  it('keeps a commit template on one short line', () => {
    const text = stagePrompt('mr', { ...ctx, commitTemplate: `feat: {opis}\n${'x'.repeat(300)}` })
    expect(text).not.toContain('\n')
    expect(text.length).toBeLessThan(900)
  })
})
