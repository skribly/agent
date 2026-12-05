/*
 * Type tests of the plugin SDK (src/shared/plugin-sdk.ts): definePlugin returns the plugin as given, the context
 * offers only the brokered calls, handlers are keyed by the ids and events the manifest declares (an undeclared id
 * or event is a type error), and without a manifest any id and every known event is accepted. One runtime test calls
 * a sample plugin's activate with a fake context.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { TaskEvent } from '../src/shared/plugin-api'
import {
  definePlugin,
  type PluginContext,
  type PluginHandlers,
  type PluginModule,
  type PluginResponse
} from '../src/shared/plugin-sdk'

const manifest = {
  contributes: {
    commands: [{ id: 'sprint.refresh', title: 'Refresh the sprint' }],
    taskHooks: [{ event: 'done' }],
    statusItems: [{ id: 'sprint.days', title: 'Days left' }]
  }
} as const

const fakeContext = (lines: string[]): PluginContext => ({
  name: 'sprint-panel',
  apiVersion: '1.0.0',
  language: 'en',
  files: { read: async () => '{"days":3}', write: async () => undefined },
  net: { fetch: async () => ({ status: 200, headers: {}, text: '' }) },
  programs: { run: async () => ({ code: 0, stdout: '', stderr: '' }) },
  t: (key) => key,
  log: (_level, message) => void lines.push(message)
})

describe('plugin SDK', () => {
  it('types the handlers by the manifest and refuses undeclared ids and events', () => {
    const plugin = definePlugin(
      {
        activate: (context) => ({
          commands: { 'sprint.refresh': () => context.log('info', 'refreshed') },
          taskHooks: { done: (task) => context.log('info', task.title) },
          statusItems: { 'sprint.days': async () => (await context.files.read('data/sprint.json')).length.toString() }
        })
      },
      manifest
    )
    type Handlers = PluginHandlers<typeof manifest>
    expectTypeOf<keyof NonNullable<Handlers['commands']>>().toEqualTypeOf<'sprint.refresh'>()
    expectTypeOf<keyof NonNullable<Handlers['taskHooks']>>().toEqualTypeOf<'done'>()
    expectTypeOf<keyof NonNullable<Handlers['pipelineSteps']>>().toEqualTypeOf<string>()
    expectTypeOf(plugin).toEqualTypeOf<PluginModule<typeof manifest>>()
    definePlugin(
      {
        activate: () => ({
          // @ts-expect-error
          commands: { 'sprint.other': () => undefined }
        })
      },
      manifest
    )
    definePlugin(
      {
        activate: () => ({
          // @ts-expect-error
          taskHooks: { started: () => undefined }
        })
      },
      manifest
    )
  })

  it('accepts any id and every known event without a manifest', () => {
    type Handlers = PluginHandlers
    expectTypeOf<keyof NonNullable<Handlers['commands']>>().toEqualTypeOf<string>()
    expectTypeOf<keyof NonNullable<Handlers['taskHooks']>>().toEqualTypeOf<TaskEvent>()
  })

  it('offers only brokered calls on the context', () => {
    expectTypeOf<keyof PluginContext>().toEqualTypeOf<
      'name' | 'apiVersion' | 'language' | 'files' | 'net' | 'programs' | 't' | 'log'
    >()
    expectTypeOf<ReturnType<PluginContext['net']['fetch']>>().toEqualTypeOf<Promise<PluginResponse>>()
  })

  it('runs a sample plugin with a fake context', async () => {
    const lines: string[] = []
    const plugin = definePlugin(
      { activate: (context) => ({ commands: { 'sprint.refresh': () => context.log('info', 'refreshed') } }) },
      manifest
    )
    const handlers = await plugin.activate(fakeContext(lines))
    await handlers.commands?.['sprint.refresh']?.()
    expect(lines).toEqual(['refreshed'])
  })
})
