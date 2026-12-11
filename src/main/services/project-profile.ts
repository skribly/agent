/*
 * Reads and writes the project profile `.skribly/project.json` of a project folder (shared/project-profile.ts holds the
 * schema and the edit). Reading never follows a symbolic link: a `.skribly` folder or a profile file that is a link is
 * reported and left alone, as in a cloned repository it could point at any file of the person. A save changes only the
 * commands and the base branch, writes through a temporary file renamed into place, and creates the file with the
 * folder name when the project has no profile yet. The detection itself is agent-skills' `project` command
 * (skills-cli.ts), which merges its findings with what a person set by hand.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  PROFILE_FILE,
  WORKFLOW_FILE,
  applyProfileEdit,
  profileProblems,
  stringifyProfile,
  type ProfileEdit,
  type ProfileView,
  type ProjectProfile
} from '@shared/project-profile'

const LINKED = 'Plik profilu albo folder .skribly jest dowiązaniem; aplikacja go nie czyta ani nie zapisuje.'

const isLink = (file: string): boolean => {
  try {
    return fs.lstatSync(file).isSymbolicLink()
  } catch {
    return false
  }
}

export const linked = (root: string): boolean =>
  isLink(path.join(root, '.skribly')) || isLink(path.join(root, PROFILE_FILE))

const workflowExists = (root: string): boolean => {
  try {
    return !isLink(path.join(root, '.tasks')) && fs.lstatSync(path.join(root, WORKFLOW_FILE)).isFile()
  } catch {
    return false
  }
}

export function readProfileView(root: string): ProfileView {
  const file = path.join(root, PROFILE_FILE)
  const base = { file, workflow: workflowExists(root) }
  if (linked(root)) return { ...base, exists: true, problems: [LINKED] }
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { ...base, exists: false, problems: [] }
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ...base, exists: true, problems: ['Plik profilu nie jest poprawnym JSON-em.'] }
  }
  const bad = profileProblems(data)
  return {
    ...base,
    exists: true,
    profile: bad.includes('profile') ? undefined : (data as ProjectProfile),
    problems: bad.map((field) => `Pole ${field} nie pasuje do schematu profilu.`)
  }
}

export function saveProfileEdit(root: string, edit: ProfileEdit, now = new Date()): ProfileView {
  if (linked(root)) throw new Error(LINKED)
  const view = readProfileView(root)
  if (view.exists && (!view.profile || view.problems.length))
    throw new Error('Plik profilu ma błędy; popraw go albo wykryj profil ponownie, zanim go zmienisz.')
  const current: ProjectProfile = view.profile ?? { version: 1, name: path.basename(root) }
  const next = applyProfileEdit(current, edit, now)
  const dir = path.join(root, '.skribly')
  fs.mkdirSync(dir, { recursive: true })
  const temp = path.join(dir, `.project.json.${process.pid}.tmp`)
  fs.writeFileSync(temp, stringifyProfile(next))
  fs.renameSync(temp, view.file)
  return readProfileView(root)
}
