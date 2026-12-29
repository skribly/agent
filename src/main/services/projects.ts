/*
 * Manages the projects known to the Skribly application.
 * It reads and writes project configuration, discovers project paths, and provides project lookup helpers.
 * Project conventions are detected from the repository: base branch, commit pattern from the history, check commands from
 * package.json, composer.json or pyproject. The person corrects them in the project settings; detection only suggests.
 * Labels and the visual regression pages and widths are cleaned on every update. Adding the folder of an archived
 * project again brings that project back.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Project, ProjectConfig } from '@shared/types'
import { parseRepos } from '@shared/project-repos'
import { sanitizeLabels } from '@shared/labels'
import { cleanVisualPages, cleanVisualWidths } from '@shared/visual-pages'
import { readJson, writeJson } from '../store'
import { git } from './git'

const COLORS = ['#B45309', '#2563EB', '#059669', '#9333EA', '#DC2626', '#0891B2', '#CA8A04', '#DB2777']

const listeners = new Set<() => void>()

export function onProjectsChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const saveProjects = (projects: Project[]): void => {
  writeJson('projects', projects)
  listeners.forEach((listener) => listener())
}

export const listProjects = (): Project[] => readJson<Project[]>('projects', [])

export function getProject(id: string): Project {
  const project = listProjects().find((p) => p.id === id)
  if (!project) throw new Error('Nie ma takiego projektu.')
  return project
}

export async function addProject(dir: string): Promise<Project> {
  const full = path.resolve(dir)
  if (!fs.statSync(full).isDirectory()) throw new Error('To nie jest katalog.')
  const all = listProjects()
  const existing = all.find((p) => p.path === full)
  if (existing) return existing.archived ? updateProject(existing.id, { archived: false }) : existing
  const project: Project = {
    id: randomUUID(),
    name: path.basename(full),
    path: full,
    color: COLORS[all.length % COLORS.length],
    addedAt: new Date().toISOString(),
    config: {}
  }
  project.config = await detectConfig(project)
  saveProjects([...all, project])
  return project
}

export function updateProject(
  id: string,
  patch: Partial<Pick<Project, 'name' | 'color' | 'pinned' | 'archived' | 'config'>>
): Project {
  const all = listProjects()
  const index = all.findIndex((p) => p.id === id)
  if (index < 0) throw new Error('Nie ma takiego projektu.')
  const config = { ...all[index].config, ...patch.config }
  if (patch.config?.labels) config.labels = sanitizeLabels(patch.config.labels)
  if (patch.config?.visualPages) config.visualPages = cleanVisualPages(patch.config.visualPages)
  if (patch.config?.visualWidths) config.visualWidths = cleanVisualWidths(patch.config.visualWidths)
  if (patch.config && 'repos' in patch.config) {
    const repos = parseRepos(patch.config.repos)
    if (repos.length) config.repos = repos
    else delete config.repos
  }
  all[index] = { ...all[index], ...patch, config }
  if (all[index].archived !== true) delete all[index].archived
  saveProjects(all)
  return all[index]
}

export function removeProject(id: string): void {
  saveProjects(listProjects().filter((p) => p.id !== id))
}

export async function detectConfig(project: Pick<Project, 'path'>): Promise<ProjectConfig> {
  const config: ProjectConfig = { commitLanguage: 'auto' }
  const branches = await git(project.path, ['branch', '--list', '--format=%(refname:short)']).catch(() => '')
  const names = branches.split('\n').map((b) => b.trim())
  config.baseBranch = ['develop', 'main', 'master'].find((b) => names.includes(b)) || names[0] || 'main'
  const checks: string[] = []
  const pkgFile = path.join(project.path, 'package.json')
  if (fs.existsSync(pkgFile)) {
    try {
      const scripts = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).scripts || {}
      for (const name of ['lint', 'typecheck', 'test']) if (scripts[name]) checks.push(`npm run ${name}`)
      const dev = scripts.dev || scripts.start || ''
      const port = /--port[ =](\d+)/.exec(dev)?.[1]
      config.devUrl = `http://localhost:${port || (/vite/.test(dev) ? '5173' : /next/.test(dev) ? '3000' : '3000')}`
    } catch {}
  }
  if (fs.existsSync(path.join(project.path, 'composer.json'))) checks.push('composer test')
  if (fs.existsSync(path.join(project.path, 'manage.py'))) checks.push('python manage.py test')
  if (fs.existsSync(path.join(project.path, 'pyproject.toml')) && !checks.length) checks.push('pytest')
  config.checks = checks
  config.branchTemplate = 'feature/{key}-{slug}'
  return config
}
