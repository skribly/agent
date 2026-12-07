/*
 * This test file verifies Docker output parsers, event handling, container problems, and alert classification.
 * It protects the Docker monitoring and alert behavior used by the application.
 *
 * A die 137 right after an OOM does not double the alert as a crash; a crash inside the cooldown is suppressed.
 */

import { describe, expect, it } from 'vitest'
import {
  AlertClassifier,
  composeProjectName,
  COMPOSE_FILE,
  diffSnapshots,
  isProblem,
  parseAgo,
  parseContexts,
  parseEvent,
  parseJsonLines,
  parseLabels,
  parsePorts,
  parsePs,
  parseStats,
  parseVersion,
  RestartTracker,
  summarizeInspect,
  type DockerEvent
} from '../src/shared/docker'

const psLine = (o: Record<string, unknown>) =>
  JSON.stringify({
    Command: '"docker-entrypoint.s…"',
    CreatedAt: '2026-10-29 10:00:00 +0100 CET',
    LocalVolumes: '0',
    Mounts: '',
    Networks: 'bridge',
    Size: '0B',
    ...o
  })

describe('parsowanie docker ps', () => {
  const out = [
    psLine({
      ID: 'a1b2c3d4e5f6a7b8c9d0',
      Names: 'api-django-api-1',
      Image: 'api-django-api:latest',
      State: 'running',
      Status: 'Up 2 hours (healthy)',
      Ports: '0.0.0.0:8000->8000/tcp, :::8000->8000/tcp',
      RunningFor: '3 hours ago',
      Labels:
        'com.docker.compose.project=api-django,com.docker.compose.service=api,com.docker.compose.project.working_dir=/home/u/api-django,com.docker.compose.project.config_files=/home/u/api-django/compose.yaml,/home/u/api-django/compose.override.yaml'
    }),
    psLine({
      ID: 'ffff00001111',
      Names: 'api-django-worker-1',
      Image: 'api-django-api:latest',
      State: 'restarting',
      Status: 'Restarting (1) 5 seconds ago',
      Ports: '',
      Labels: 'com.docker.compose.project=api-django,com.docker.compose.service=worker'
    }),
    psLine({
      ID: 'eeee00001111',
      Names: 'old-db',
      Image: 'postgres:13',
      State: 'exited',
      Status: 'Exited (137) 3 days ago',
      Ports: '',
      Labels: ''
    }),
    psLine({
      ID: 'dddd00001111',
      Names: 'crashy',
      Image: 'node:20',
      State: 'exited',
      Status: 'Exited (1) About a minute ago',
      Ports: '',
      Labels: ''
    }),
    psLine({
      ID: 'cccc00001111',
      Names: 'php',
      Image: 'php:8.3-fpm',
      State: 'running',
      Status: 'Up 5 minutes (unhealthy)',
      Ports: '9000/tcp',
      Labels: ''
    }),
    '{ uszkodzona linia',
    ''
  ].join('\n')
  const list = parsePs(out)

  it('czyta wszystkie poprawne linie', () => {
    expect(list.map((c) => c.name)).toEqual(['api-django-api-1', 'api-django-worker-1', 'old-db', 'crashy', 'php'])
  })

  it('skraca id, czyta etykiety compose i porty bez duplikatu IPv6', () => {
    const api = list[0]
    expect(api.id).toBe('a1b2c3d4e5f6')
    expect(api.project).toBe('api-django')
    expect(api.service).toBe('api')
    expect(api.workingDir).toBe('/home/u/api-django')
    expect(api.configFiles).toEqual(['/home/u/api-django/compose.yaml', '/home/u/api-django/compose.override.yaml'])
    expect(api.health).toBe('healthy')
    expect(api.ports).toEqual([{ ip: '0.0.0.0', hostPort: 8000, containerPort: 8000, proto: 'tcp' }])
  })

  it('czyta kod wyjścia, czas zakończenia i health', () => {
    expect(list[1]).toMatchObject({ state: 'restarting', exitCode: 1 })
    expect(list[2]).toMatchObject({ state: 'exited', exitCode: 137, finishedAgo: 3 * 86400 })
    expect(list[3]).toMatchObject({ exitCode: 1, finishedAgo: 60 })
    expect(list[4].health).toBe('unhealthy')
    expect(list[4].ports).toEqual([{ containerPort: 9000, proto: 'tcp' }])
  })

  it('wywodzi stan ze statusu, gdy brak pola State', () => {
    const [c] = parsePs(JSON.stringify({ ID: 'abc123abc123', Names: 'x', Image: 'y', Status: 'Up 3 minutes (Paused)' }))
    expect(c.state).toBe('paused')
  })

  it('isProblem: unhealthy, restartuje, świeża awaria — ale nie zatrzymanie (137) ani stara awaria', () => {
    expect(list.map(isProblem)).toEqual([false, true, false, true, true])
    expect(isProblem({ ...list[3], finishedAgo: 3 * 86400 })).toBe(false)
  })
})

describe('pomocnicze parsery', () => {
  it('parseLabels skleja wartości z przecinkiem', () => {
    expect(parseLabels('a=1,b=/x/y.yml,/x/z.yml,c=3')).toEqual({ a: '1', b: '/x/y.yml,/x/z.yml', c: '3' })
    expect(
      parseLabels('com.docker.compose.service=app,desktop.docker.io/binds/0/SourceKind=hostFile')[
        'com.docker.compose.service'
      ]
    ).toBe('app')
  })
  it('parsePorts — zakresy i adresy IPv6', () => {
    expect(parsePorts('[::]:5432->5432/tcp, 0.0.0.0:8000-8001->8000-8001/tcp, 53/udp')).toEqual([
      { ip: '[::]', hostPort: 5432, containerPort: 5432, proto: 'tcp' },
      { ip: '0.0.0.0', hostPort: 8000, containerPort: 8000, proto: 'tcp' },
      { containerPort: 53, proto: 'udp' }
    ])
  })
  it('parseAgo', () => {
    expect(parseAgo('Less than a second ago')).toBe(0)
    expect(parseAgo('About an hour ago')).toBe(3600)
    expect(parseAgo('12 minutes ago')).toBe(720)
    expect(parseAgo('2 weeks ago')).toBe(1209600)
    expect(parseAgo('nie wiadomo')).toBeUndefined()
  })
  it('parseStats', () => {
    const [s] = parseStats(
      JSON.stringify({
        BlockIO: '0B / 0B',
        CPUPerc: '12.34%',
        Container: 'a1b2c3d4e5f6',
        ID: 'a1b2c3d4e5f6',
        MemPerc: '1.50%',
        MemUsage: '120MiB / 7.66GiB',
        Name: 'api',
        NetIO: '1kB / 2kB',
        PIDs: '7'
      })
    )
    expect(s).toEqual({
      id: 'a1b2c3d4e5f6',
      name: 'api',
      cpu: 12.34,
      memUsage: '120MiB / 7.66GiB',
      memPerc: 1.5,
      netIO: '1kB / 2kB',
      blockIO: '0B / 0B',
      pids: 7
    })
  })
  it('parseVersion bez demona', () => {
    expect(parseVersion('{"Client":{"Version":"27.3.1","Context":"orbstack"},"Server":null}\n')).toEqual({
      client: '27.3.1',
      server: undefined,
      context: 'orbstack',
      os: undefined
    })
    expect(
      parseVersion(
        '{"Client":{"Version":"27.3.1"},"Server":{"Version":"27.3.1","Os":"linux","Platform":{"Name":"Docker Desktop 4.36.0"}}}'
      ).server
    ).toBe('27.3.1')
  })
  it('parseContexts', () => {
    const out = parseContexts(
      '{"Current":true,"Description":"","DockerEndpoint":"unix:///x.sock","Name":"orbstack"}\n{"Current":false,"DockerEndpoint":"ssh://a@b","Name":"ci"}'
    )
    expect(out.map((c) => [c.name, c.current])).toEqual([
      ['orbstack', true],
      ['ci', false]
    ])
  })
  it('parseJsonLines pomija śmieci', () => {
    expect(parseJsonLines('{"a":1}\nWARNING: x\n{"b":2}')).toEqual([{ a: 1 }, { b: 2 }])
  })
  it('nazwa projektu compose i wzorzec plików', () => {
    expect(composeProjectName('services:\n  web: {}\n', '/home/u/Tablica React')).toBe('tablicareact')
    expect(composeProjectName('name: "moj-tablica"\nservices: {}', '/x/y')).toBe('moj-tablica')
    expect(
      [
        'docker-compose.yml',
        'compose.yaml',
        'docker-compose.dev.yml',
        'compose.override.yaml',
        'compose.json',
        'dockerfile'
      ].map((f) => COMPOSE_FILE.test(f))
    ).toEqual([true, true, true, true, false, false])
  })
  it('summarizeInspect nie ujawnia wartości zmiennych', () => {
    const text = summarizeInspect([
      {
        Name: '/api',
        Config: { Image: 'api', Env: ['SECRET_KEY=tajne', 'DEBUG=1'], Cmd: ['gunicorn'] },
        State: { Status: 'exited', ExitCode: 1, OOMKilled: true },
        RestartCount: 4,
        HostConfig: { RestartPolicy: { Name: 'always' } }
      }
    ])
    expect(text).toContain('SECRET_KEY, DEBUG')
    expect(text).not.toContain('tajne')
    expect(text).toContain('OOMKilled: tak')
    expect(text).toContain('Liczba restartów: 4, polityka: always')
  })
})

const line = (action: string, attrs: Record<string, string> = {}, t = 1_700_000_000) =>
  JSON.stringify({
    status: action,
    id: 'a1b2c3d4e5f6deadbeef',
    from: 'node:20',
    Type: 'container',
    Action: action,
    Actor: {
      ID: 'a1b2c3d4e5f6deadbeef',
      Attributes: { name: 'web', image: 'node:20', 'com.docker.compose.project': 'tablica', ...attrs }
    },
    scope: 'local',
    time: t,
    timeNano: t * 1e9
  })

describe('zdarzenia docker events', () => {
  it('parseEvent czyta akcję, kod wyjścia, projekt i czas', () => {
    expect(parseEvent(line('die', { exitCode: '2' }))).toEqual({
      action: 'die',
      id: 'a1b2c3d4e5f6',
      name: 'web',
      image: 'node:20',
      exitCode: 2,
      project: 'tablica',
      time: 1_700_000_000_000
    })
    expect(parseEvent(line('health_status: unhealthy'))?.action).toBe('health_status: unhealthy')
    expect(parseEvent('nie json')).toBeUndefined()
    expect(parseEvent(JSON.stringify({ Type: 'network', Action: 'connect', Actor: { ID: 'x' } }))).toBeUndefined()
  })
})

const ev = (action: string, time: number, extra: Partial<DockerEvent> = {}): DockerEvent => ({
  action,
  id: 'abc',
  name: 'worker',
  time,
  ...extra
})

describe('klasyfikacja alertów', () => {
  it('die z kodem ≠ 0 to awaria, z kodem 0 nie', () => {
    const c = new AlertClassifier()
    expect(c.handle(ev('die', 1000, { exitCode: 0 }))).toEqual([])
    const [a] = c.handle(ev('die', 1_000_000, { exitCode: 3 }))
    expect(a).toMatchObject({ kind: 'crash', containerId: 'abc', container: 'worker', exitCode: 3 })
  })

  it('zatrzymanie przez użytkownika (kill → die 137) to nie awaria', () => {
    const c = new AlertClassifier()
    c.handle(ev('kill', 1000))
    expect(c.handle(ev('die', 1500, { exitCode: 137 }))).toEqual([])
  })

  it('OOM i unhealthy, healthy bez alertu', () => {
    const c = new AlertClassifier()
    expect(c.handle(ev('oom', 1000))[0].kind).toBe('oom')
    expect(c.handle(ev('die', 1100, { exitCode: 137 }))).toEqual([])
    expect(c.handle(ev('health_status: healthy', 2000))).toEqual([])
    expect(c.handle(ev('health_status: unhealthy', 3000))[0].kind).toBe('unhealthy')
  })

  it('pętla restartów: 3 zakończenia w 2 minuty, potem cisza (cooldown)', () => {
    const c = new AlertClassifier()
    const t0 = 10_000_000
    expect(c.handle(ev('die', t0, { exitCode: 1 })).map((a) => a.kind)).toEqual(['crash'])
    expect(c.handle(ev('start', t0 + 1000))).toEqual([])
    expect(c.handle(ev('die', t0 + 20_000, { exitCode: 1 }))).toEqual([])
    expect(c.handle(ev('die', t0 + 40_000, { exitCode: 1 })).map((a) => a.kind)).toEqual(['restart-loop'])
    expect(c.handle(ev('die', t0 + 60_000, { exitCode: 1 }))).toEqual([])
  })

  it('zakończenia rozłożone w czasie to nie pętla', () => {
    const c = new AlertClassifier()
    const kinds = [0, 70_000, 140_000, 210_000].flatMap((dt) =>
      c.handle(ev('die', 50_000_000 + dt, { exitCode: 1 })).map((a) => a.kind)
    )
    expect(kinds).not.toContain('restart-loop')
  })

  it('RestartTracker liczy w oknie', () => {
    const r = new RestartTracker(60_000)
    expect([r.record('a', 0), r.record('a', 30_000), r.record('a', 59_000), r.record('a', 61_000)]).toEqual([
      1, 2, 3, 3
    ])
    expect(r.count('b', 0)).toBe(0)
  })

  it('diffSnapshots: running → exited(1) to awaria, exited(0) i nowe kontenery nie', () => {
    const base = parsePs(
      [
        psLine({ ID: 'aaaaaaaaaaaa', Names: 'a', Image: 'x', State: 'running', Status: 'Up 1 hour', Labels: '' }),
        psLine({ ID: 'bbbbbbbbbbbb', Names: 'b', Image: 'x', State: 'running', Status: 'Up 1 hour', Labels: '' }),
        psLine({
          ID: 'cccccccccccc',
          Names: 'c',
          Image: 'x',
          State: 'running',
          Status: 'Up 1 hour (healthy)',
          Labels: ''
        })
      ].join('\n')
    )
    const next = parsePs(
      [
        psLine({
          ID: 'aaaaaaaaaaaa',
          Names: 'a',
          Image: 'x',
          State: 'exited',
          Status: 'Exited (1) 2 seconds ago',
          Labels: ''
        }),
        psLine({
          ID: 'bbbbbbbbbbbb',
          Names: 'b',
          Image: 'x',
          State: 'exited',
          Status: 'Exited (0) 2 seconds ago',
          Labels: ''
        }),
        psLine({
          ID: 'cccccccccccc',
          Names: 'c',
          Image: 'x',
          State: 'running',
          Status: 'Up 1 hour (unhealthy)',
          Labels: ''
        }),
        psLine({
          ID: 'dddddddddddd',
          Names: 'd',
          Image: 'x',
          State: 'exited',
          Status: 'Exited (1) 2 seconds ago',
          Labels: ''
        })
      ].join('\n')
    )
    const alerts = diffSnapshots(base, next, new AlertClassifier(), 5_000_000)
    expect(alerts.map((a) => [a.container, a.kind])).toEqual([
      ['a', 'crash'],
      ['c', 'unhealthy']
    ])
  })
})
