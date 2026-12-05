/*
 * Tests for technology detection on fixture projects written to temporary folders: one per ecosystem (Node with
 * React and TypeScript, Laravel, Django with poetry and with requirements.txt, Go, Rust, Rails, Spring, .NET), a
 * project with nothing recognisable, a broken manifest, and the evidence string that names the file and entry.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { detectTechnologies, pythonPackages } from '../src/main/services/tech-detect'

let root: string
const put = (file: string, text = '') => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}
const ids = () =>
  detectTechnologies(root)
    .map((t) => t.id)
    .toSorted()

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-tech-'))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('detectTechnologies', () => {
  it('finds Node, React, Vite, Tailwind and TypeScript from package.json and tsconfig', () => {
    put(
      'package.json',
      JSON.stringify({
        dependencies: { react: '^19', 'react-dom': '^19' },
        devDependencies: { vite: '^7', tailwindcss: '^4', typescript: '^5' }
      })
    )
    expect(ids()).toEqual(['node', 'react', 'tailwind', 'typescript', 'vite'])
    expect(detectTechnologies(root).find((t) => t.id === 'react')).toEqual({
      id: 'react',
      name: 'React',
      evidence: 'package.json: react'
    })
  })

  it('finds Electron, Next, Nest and Angular by their scoped or plain package names', () => {
    put(
      'package.json',
      JSON.stringify({
        dependencies: { next: '1', '@nestjs/core': '1', '@angular/core': '1' },
        peerDependencies: { electron: '1' }
      })
    )
    expect(ids()).toEqual(['angular', 'electron', 'nest', 'next', 'node'])
  })

  it('takes TypeScript from tsconfig.json alone', () => {
    put('tsconfig.json', '{}')
    expect(ids()).toEqual(['typescript'])
  })

  it('finds PHP and Laravel from composer.json, Symfony from require-dev', () => {
    put(
      'composer.json',
      JSON.stringify({
        require: { php: '^8.3', 'laravel/framework': '^12' },
        'require-dev': { 'symfony/framework-bundle': '^7' }
      })
    )
    expect(ids()).toEqual(['laravel', 'php', 'symfony'])
    expect(detectTechnologies(root).find((t) => t.id === 'laravel')?.evidence).toBe('composer.json: laravel/framework')
  })

  it('finds Laravel from artisan and bootstrap when composer.json is missing', () => {
    put('artisan')
    put('bootstrap/app.php')
    expect(ids()).toEqual(['laravel'])
  })

  it('finds Python, Django and pytest from a poetry pyproject', () => {
    put(
      'pyproject.toml',
      '[tool.poetry]\nname = "x"\n\n[tool.poetry.dependencies]\npython = "^3.12"\nDjango = "^5"\n\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n'
    )
    expect(ids()).toEqual(['django', 'pytest', 'python'])
  })

  it('finds FastAPI from a PEP 621 dependency list and Flask from requirements.txt', () => {
    put('pyproject.toml', '[project]\nname = "x"\ndependencies = [\n  "fastapi>=0.115",\n  "uvicorn[standard]",\n]\n')
    put('requirements.txt', '# comment\n-r base.txt\nflask==3.0\n')
    expect(ids()).toEqual(['fastapi', 'flask', 'python'])
    expect(pythonPackages(undefined, 'Flask==3\n  # x\n--index-url y\nrequests>=2')).toEqual(['flask', 'requests'])
  })

  it('finds Go, Rust, Ruby with Rails, Java with Spring, .NET and Docker from their marker files', () => {
    put('go.mod', 'module example.com/x\n\ngo 1.23\n')
    put('Cargo.toml', '[package]\nname = "x"\n')
    put('Gemfile', "source 'https://rubygems.org'\ngem 'rails', '~> 8'\n")
    put('pom.xml', '<project><parent><artifactId>spring-boot-starter-parent</artifactId></parent></project>')
    put('App.csproj', '<Project/>')
    put('Dockerfile', 'FROM node')
    expect(ids()).toEqual(['docker', 'dotnet', 'go', 'java', 'rails', 'ruby', 'rust', 'spring'])
  })

  it('returns nothing for an empty or unrecognisable project and for a folder that does not exist', () => {
    put('README.md', '# nothing')
    expect(ids()).toEqual([])
    expect(detectTechnologies(path.join(root, 'missing'))).toEqual([])
  })

  it('survives a broken manifest and still reports the ecosystem', () => {
    put('package.json', '{ not json')
    put('composer.json', '[]')
    expect(ids()).toEqual(['node', 'php'])
  })

  it('lists each technology once with the first evidence', () => {
    put('package.json', JSON.stringify({ devDependencies: { typescript: '5' } }))
    put('tsconfig.json', '{}')
    expect(detectTechnologies(root).filter((t) => t.id === 'typescript')).toEqual([
      { id: 'typescript', name: 'TypeScript', evidence: 'package.json: typescript' }
    ])
  })
})
