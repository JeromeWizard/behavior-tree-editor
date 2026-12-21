import type { NpcDebug } from '../../core/brain.ts'
import { SUBTREE_SEPARATOR } from '../../core/validate.ts'

type Result = { status: 'success' | 'failure'; at: number }

export interface DebugEntry extends NpcDebug {
  now: number
  clip?: string
  say?: string | null
}

export interface DebugView {
  now: number
  active: Set<string>
  results: Map<string, Result>
  entry: DebugEntry
}

function shownId(id: string): string {
  return id.split(SUBTREE_SEPARATOR)[0]!
}

export function debugView(entry: DebugEntry): DebugView {
  const results = new Map(Object.entries(entry.results).filter(([id]) => shownId(id) === id))
  return { now: entry.now, active: new Set(entry.active.map(shownId)), results, entry }
}
