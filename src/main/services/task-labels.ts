/*
 * Stores the person's own labels of tasks in task-labels.json in the app's data folder (no secrets, no project folder, no
 * tracker). A task with no labels has no entry, and a damaged file reads as empty.
 */
import { cleanLabels, labelKey, type TaskLabels } from '@shared/task-labels'
import { readJson, writeJson } from '../store'

const FILE = 'task-labels'

export function taskLabels(): TaskLabels {
  const raw = readJson<unknown>(FILE, {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: TaskLabels = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const labels = Array.isArray(value) ? cleanLabels(value.map(String)) : []
    if (labels.length) out[key] = labels
  }
  return out
}

export function setTaskLabels(trackerId: string, key: string, labels: string[]): TaskLabels {
  const all = taskLabels()
  const clean = cleanLabels(labels)
  const id = labelKey(String(trackerId).slice(0, 80), String(key).slice(0, 200))
  if (clean.length) all[id] = clean
  else delete all[id]
  writeJson(FILE, all)
  return all
}
