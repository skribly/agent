/*
 * This component lays out Git commits into lanes and renders their history graph.
 * It displays branch relationships, commit metadata, and optional selection state.
 *
 * Lane layout like git log --graph: each lane waits for a specific commit, a commit takes the lane that
 * waits for it, and its first parent inherits that lane. Lanes never shift, so lines stay straight.
 */
import type { GitCommit } from '@shared/types'
import { ago } from '../lib/format'
import { onActivate } from './ui'

const COLORS = ['#B45309', '#2563EB', '#059669', '#9333EA', '#DC2626', '#0891B2', '#CA8A04', '#DB2777']
const W = 14
const H = 28

export interface GraphRow {
  commit: GitCommit
  lane: number
  through: number[]
  incoming: number[]
  outgoing: number[]
}

export function layout(commits: GitCommit[]): { rows: GraphRow[]; width: number } {
  const lanes: Array<string | null> = []
  const rows: GraphRow[] = []
  let width = 1
  for (const commit of commits) {
    const before = [...lanes]
    let lane = lanes.indexOf(commit.hash)
    if (lane < 0) {
      lane = lanes.indexOf(null)
      if (lane < 0) lane = lanes.push(null) - 1
    }
    const incoming = before.map((h, j) => (h === commit.hash ? j : -1)).filter((j) => j >= 0)
    for (const j of incoming) lanes[j] = null
    const outgoing: number[] = []
    commit.parents.forEach((parent, i) => {
      let k = lanes.indexOf(parent)
      if (k < 0) {
        if (i === 0) k = lane
        else {
          k = lanes.indexOf(null)
          if (k < 0 || k === lane) k = lanes.push(null) - 1
        }
        lanes[k] = parent
      }
      outgoing.push(k)
    })
    const through = before.map((h, j) => (h !== null && h !== commit.hash ? j : -1)).filter((j) => j >= 0)
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop()
    width = Math.max(width, lanes.length, lane + 1, ...outgoing.map((k) => k + 1))
    rows.push({ commit, lane, through, incoming, outgoing })
  }
  return { rows, width }
}

const x = (lane: number) => lane * W + W / 2

export function GitGraph({
  commits,
  onSelect,
  selected
}: {
  commits: GitCommit[]
  onSelect?: (c: GitCommit) => void
  selected?: string
}) {
  const { rows, width } = layout(commits)
  const svgWidth = Math.min(width, 12) * W + 4
  return (
    <div>
      {rows.map((row) => (
        <div
          key={row.commit.hash}
          className={`graph-row ${selected === row.commit.hash ? 'list-item active' : ''}`}
          role="treeitem"
          aria-selected={selected === row.commit.hash}
          tabIndex={0}
          onClick={() => onSelect?.(row.commit)}
          onKeyDown={onActivate(() => onSelect?.(row.commit))}
        >
          <svg width={svgWidth} height={H} style={{ flex: 'none' }}>
            {row.through.map((j) => (
              <line
                key={`t${j}`}
                x1={x(j)}
                y1={0}
                x2={x(j)}
                y2={H}
                stroke={COLORS[j % COLORS.length]}
                strokeWidth={2}
              />
            ))}
            {row.incoming.map((j) => (
              <path
                key={`i${j}`}
                d={`M${x(j)} 0 C ${x(j)} ${H / 2}, ${x(row.lane)} ${H / 4}, ${x(row.lane)} ${H / 2}`}
                fill="none"
                stroke={COLORS[j % COLORS.length]}
                strokeWidth={2}
              />
            ))}
            {row.outgoing.map((k) => (
              <path
                key={`o${k}`}
                d={`M${x(row.lane)} ${H / 2} C ${x(row.lane)} ${(H * 3) / 4}, ${x(k)} ${H / 2}, ${x(k)} ${H}`}
                fill="none"
                stroke={COLORS[k % COLORS.length]}
                strokeWidth={2}
              />
            ))}
            <circle
              cx={x(row.lane)}
              cy={H / 2}
              r={row.commit.parents.length > 1 ? 3.5 : 4.5}
              fill={row.commit.parents.length > 1 ? 'var(--bg)' : COLORS[row.lane % COLORS.length]}
              stroke={COLORS[row.lane % COLORS.length]}
              strokeWidth={2}
            />
          </svg>
          <div className="row grow" style={{ minWidth: 0, gap: 6 }}>
            {row.commit.refs.map((r) => (
              <span key={r} className={`ref ${r.startsWith('tag:') ? 'tag' : r.includes('/') ? 'remote' : ''}`}>
                {r.replace('tag: ', '')}
              </span>
            ))}
            <span className="ellipsis grow">{row.commit.subject}</span>
            <span className="muted tiny" style={{ flex: 'none' }}>
              {row.commit.author} · {ago(row.commit.date)}
            </span>
            <code className="muted tiny" style={{ flex: 'none', width: 56, textAlign: 'end' }}>
              {row.commit.hash.slice(0, 7)}
            </code>
          </div>
        </div>
      ))}
    </div>
  )
}
