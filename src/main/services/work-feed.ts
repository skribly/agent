/*
 * The door through which the parts that run agents tell the watch over sessions (session-watch.ts) what happens, without
 * knowing it: a headless run of a chat says when it starts (with its folder) and ends and passes on each line of its
 * JSON stream, and an ACP pane passes on each session/update. Nothing is kept here.
 */
import { EventEmitter } from 'node:events'

interface Feed {
  start: [id: string, cwd: string]
  line: [id: string, line: string]
  end: [id: string]
  acp: [id: string, update: unknown]
}

export const workFeed = new EventEmitter<Feed>()
