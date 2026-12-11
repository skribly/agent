/*
 * Owner smoke script for W3-A-T18: exercises startAgentSession, updateAgentPlan, postAgentActivity (including
 * a STATE.md handoff), and finishAgentSession against a local Skribly Tracker instance.
 *
 * Usage:
 *   TRACKER_URL=http://127.0.0.1:8100 TRACKER_TOKEN='1|...' TRACKER_ISSUE=DOCS-1 node scripts/smoke-tracker-session.mjs
 */
const baseUrl = (process.env.TRACKER_URL || 'http://127.0.0.1:8100').replace(/\/+$/, '')
const token = process.env.TRACKER_TOKEN || ''
const issue = process.env.TRACKER_ISSUE || ''

if (!token || !issue) {
  process.stderr.write('Set TRACKER_TOKEN and TRACKER_ISSUE to run the Tracker agent-session smoke check.\n')
  process.exit(1)
}

async function req(method, route, body) {
  const res = await fetch(`${baseUrl}/api/v1${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json'
    },
    body: JSON.stringify(body)
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${route} -> HTTP ${res.status}: ${text}`)
  return JSON.parse(text).data
}

const started = await req('POST', `/issues/${encodeURIComponent(issue)}/agent-sessions`, {
  agent: 'claude-code',
  plan: [{ title: 'Inspect issue context', state: 'doing' }]
})
process.stdout.write(`Started session: ${started.id} ${started.state}\n`)

await req('PUT', `/agent-sessions/${encodeURIComponent(started.id)}/plan`, {
  plan: [
    { title: 'Inspect issue context', state: 'done' },
    { title: 'Publish handoff summary', state: 'doing' }
  ]
})

await req('POST', `/agent-sessions/${encodeURIComponent(started.id)}/activity`, {
  kind: 'handoff',
  text: '# STATE.md\n\nSmoke verification completed cleanly.\n'
})

const finished = await req('POST', `/agent-sessions/${encodeURIComponent(started.id)}/finish`, {
  outcome: 'completed'
})
process.stdout.write(`Finished session: ${finished.id} ${finished.state} ${finished.outcome}\n`)
