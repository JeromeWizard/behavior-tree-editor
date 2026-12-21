import { defineCondition, defineService, defineTask, type Field, type Registry, type TaskApi } from './registry.ts'
import type { BbValue, Status, Vec3 } from './types.ts'

const speed = (value: number): Field => ({ kind: 'number', min: 0.1, max: 30, default: value, label: 'Speed (m/s)' })
const clip = (value: string): Field => ({ kind: 'text', maxLength: 40, default: value, label: 'Clip' })
const point = (value: string): Field => ({ kind: 'point', default: value, label: 'Point' })
const MOVEMENT = 'Movement'
const ACTION = 'Action'
const BLACKBOARD = 'Blackboard'

const distance2d = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2])

function short(from: Vec3, to: Vec3, stop: number): Vec3 {
  const d = distance2d(from, to)
  if (d <= stop) return [...from]
  const k = (d - stop) / d
  return [from[0] + (to[0] - from[0]) * k, to[1], from[2] + (to[2] - from[2]) * k]
}

function follow(npc: TaskApi, p: { point: string; distance: number; speed: number; clip: string }): Status {
  const to = npc.resolve(p.point)
  if (!to) return 'failure'
  if (distance2d(npc.position, to) <= p.distance) {
    if (npc.moving) npc.stopMoving()
    npc.face(to)
    return 'running'
  }
  const goal = npc.memory.goal as Vec3 | undefined
  if (!npc.moving || !goal || distance2d(goal, to) > 0.5) {
    npc.memory.goal = to
    npc.moveTo(short(npc.position, to, p.distance), p.speed, p.clip)
  }
  return 'running'
}

const moving = (npc: TaskApi) => (npc.moving ? 'running' : 'success')

const COMPARE = {
  eq: (a: BbValue, b: BbValue) => a === b,
  ne: (a: BbValue, b: BbValue) => a !== b,
  lt: (a: BbValue, b: BbValue) => (a as number) < (b as number),
  le: (a: BbValue, b: BbValue) => (a as number) <= (b as number),
  gt: (a: BbValue, b: BbValue) => (a as number) > (b as number),
  ge: (a: BbValue, b: BbValue) => (a as number) >= (b as number),
}

const keyTypeOf = (scope: { keys: readonly { key: string; type: string }[] }, key: string) => scope.keys.find((k) => k.key === key)?.type

export const builtins: Registry = {
  composites: {
    selector: { label: 'Selector', category: 'Composites', description: 'Runs its children left to right until one succeeds.', fields: {} },
    sequence: { label: 'Sequence', category: 'Composites', description: 'Runs its children left to right until one fails.', fields: {} },
    random: { label: 'Random', category: 'Composites', description: 'Runs one child picked by weight.', fields: {} },
    parallel: {
      label: 'Simple Parallel',
      category: 'Composites',
      description: 'Runs a main task (left) and, while it runs, a background branch (right) again and again. Its result is the main task result.',
      fields: { finish: { kind: 'choice', options: ['immediate', 'delayed'], default: 'immediate', label: 'Finish mode' } },
      minChildren: 2,
      maxChildren: 2,
      validateChildren: (children) => (Array.isArray(children[0]?.children) ? 'the main child of a Simple Parallel must be a task' : null),
    },
  },
  tasks: {
    move_to: defineTask<{ point: string; stop: number; speed: number; clip: string }>({
      label: 'Move To',
      category: MOVEMENT,
      description: 'Walks to a point in a straight line (or along the route() you give the brain).',
      fields: { point: point('home'), stop: { kind: 'number', min: 0, max: 50, default: 0, label: 'Stop distance (m)' }, speed: speed(2.5), clip: clip('walk') },
      start(npc, p) {
        const to = npc.resolve(p.point)
        return to ? npc.moveTo(short(npc.position, to, p.stop), p.speed, p.clip) : 'failure'
      },
      update: moving,
    }),
    wander: defineTask<{ radius: number; speed: number; clip: string }>({
      label: 'Wander',
      category: MOVEMENT,
      description: 'Walks to a random spot within a radius of home.',
      fields: { radius: { kind: 'number', min: 0.5, max: 200, default: 5, label: 'Radius (m)' }, speed: speed(1.5), clip: clip('walk') },
      start(npc, p) {
        const r = p.radius * Math.sqrt(npc.random())
        const a = npc.random() * Math.PI * 2
        const [x, y, z] = npc.home
        return npc.moveTo([x + Math.sin(a) * r, y, z + Math.cos(a) * r], p.speed, p.clip)
      },
      update: moving,
    }),
    patrol: defineTask<{ points: string[]; speed: number; clip: string }>({
      label: 'Patrol',
      category: MOVEMENT,
      description: 'Walks to the next point of the list on each run, then starts the list again.',
      fields: { points: { kind: 'points', max: 16, default: ['home'], label: 'Points' }, speed: speed(2), clip: clip('walk') },
      start(npc, p) {
        const index = (npc.store.index as number | undefined) ?? 0
        npc.store.index = (index + 1) % p.points.length
        const to = npc.resolve(p.points[index]!)
        return to ? npc.moveTo(to, p.speed, p.clip) : 'failure'
      },
      update: moving,
    }),
    follow: defineTask<{ point: string; distance: number; speed: number; clip: string }>({
      label: 'Follow',
      category: MOVEMENT,
      description: 'Keeps within a distance of a point that moves (usually target). Runs until aborted; fails when the point is gone.',
      fields: { point: point('target'), distance: { kind: 'number', min: 0.5, max: 50, default: 1.5, label: 'Distance (m)' }, speed: speed(3.5), clip: clip('run') },
      start: follow,
      update: follow,
    }),
    flee: defineTask<{ point: string; distance: number; speed: number; clip: string }>({
      label: 'Flee',
      category: MOVEMENT,
      description: 'Runs straight away from a point until it is a distance away. Fails when the point is gone.',
      fields: { point: point('target'), distance: { kind: 'number', min: 1, max: 200, default: 8, label: 'Distance (m)' }, speed: speed(4), clip: clip('run') },
      start(npc, p) {
        const from = npc.resolve(p.point)
        if (!from) return 'failure'
        const d = distance2d(npc.position, from)
        if (d >= p.distance) return 'success'
        const a = d < 0.01 ? npc.random() * Math.PI * 2 : Math.atan2(npc.position[0] - from[0], npc.position[2] - from[2])
        return npc.moveTo([from[0] + Math.sin(a) * p.distance, npc.position[1], from[2] + Math.cos(a) * p.distance], p.speed, p.clip)
      },
      update: moving,
    }),
    wait: defineTask<{ min: number; max: number }>({
      label: 'Wait',
      category: ACTION,
      description: 'Waits a random time between min and max.',
      fields: { min: { kind: 'number', min: 0, max: 3600, default: 1, label: 'Min (s)' }, max: { kind: 'number', min: 0, max: 3600, default: 2, label: 'Max (s)' } },
      validate: (p) => (p.min > p.max ? 'max must be at least min' : null),
      start(npc, p) {
        npc.waitFor((p.min + npc.random() * (p.max - p.min)) * 1000)
        return 'running'
      },
    }),
    face: defineTask<{ point: string }>({
      label: 'Face',
      category: ACTION,
      description: 'Turns towards a point at once.',
      fields: { point: point('target') },
      start(npc, p) {
        const to = npc.resolve(p.point)
        if (!to) return 'failure'
        npc.face(to)
        return 'success'
      },
    }),
    play_animation: defineTask<{ clip: string; seconds: number; loop: boolean }>({
      label: 'Play Animation',
      category: ACTION,
      description: 'Plays a clip of your model for a time, looping or once.',
      fields: { clip: clip('wave'), seconds: { kind: 'number', min: 0.1, max: 3600, default: 2, label: 'Duration (s)' }, loop: { kind: 'bool', default: false, label: 'Loop' } },
      start(npc, p) {
        npc.play(p.clip, p.loop)
        npc.waitFor(p.seconds * 1000)
        return 'running'
      },
    }),
    say: defineTask<{ lines: string[]; seconds: number }>({
      label: 'Say',
      category: ACTION,
      description: 'Shows one line, picked at random, in a speech bubble.',
      fields: { lines: { kind: 'lines', maxLines: 20, maxLength: 200, default: ['Hello!'], label: 'Lines' }, seconds: { kind: 'number', min: 0.5, max: 60, default: 2, label: 'Duration (s)' } },
      start(npc, p) {
        npc.say(p.lines[Math.floor(npc.random() * p.lines.length)] ?? p.lines[0]!, p.seconds)
        npc.waitFor(p.seconds * 1000)
        return 'running'
      },
    }),
    set_value: defineTask<{ key: string; op: 'set' | 'add'; value: BbValue }>({
      label: 'Set Value',
      category: BLACKBOARD,
      description: 'Sets a blackboard key, or adds to a number key.',
      fields: { key: { kind: 'key' }, op: { kind: 'choice', options: ['set', 'add'], default: 'set' }, value: { kind: 'value' } },
      validate: (p, scope) => (p.op === 'add' && keyTypeOf(scope, p.key) !== 'number' ? 'add only works on a number key' : null),
      start(npc, p) {
        const current = npc.get(p.key)
        npc.set(p.key, p.op === 'add' ? (current as number) + (p.value as number) : p.value)
        return 'success'
      },
    }),
    run_behavior: defineTask<{ tree: string }>({
      label: 'Run Behavior',
      category: BLACKBOARD,
      description: 'Runs another tree here. It reads the points and keys of this tree.',
      fields: { tree: { kind: 'tree' } },
      start() {
        throw new Error('Run Behavior must be inlined before the brain runs it')
      },
    }),
  },
  decorators: {
    has_target: defineCondition({
      label: 'Has Target',
      description: 'Passes while a target is perceived.',
      fields: {},
      check: (npc) => npc.target !== null,
    }),
    blackboard: defineCondition<{ key: string; compare: keyof typeof COMPARE; value: BbValue }>({
      label: 'Blackboard',
      description: 'Compares a blackboard key with a value.',
      fields: { key: { kind: 'key' }, compare: { kind: 'choice', options: Object.keys(COMPARE), default: 'eq' }, value: { kind: 'value' } },
      validate: (p, scope) => (keyTypeOf(scope, p.key) !== 'number' && p.compare !== 'eq' && p.compare !== 'ne' ? 'only number keys compare with lt, le, gt or ge' : null),
      check: (npc, p) => {
        const current = npc.get(p.key)
        return current !== undefined && COMPARE[p.compare](current, p.value)
      },
    }),
    time_of_day: defineCondition<{ from: number; to: number }>({
      label: 'Time of Day',
      description: 'Passes when the hour you pass to tick() is in [from, to), across midnight when from > to.',
      fields: { from: { kind: 'number', min: 0, max: 23, integer: true, default: 8, label: 'From (h)' }, to: { kind: 'number', min: 0, max: 23, integer: true, default: 18, label: 'To (h)' } },
      validate: (p) => (p.from === p.to ? 'from and to must differ' : null),
      check: (npc, p) => (p.from < p.to ? npc.hour >= p.from && npc.hour < p.to : npc.hour >= p.from || npc.hour < p.to),
    }),
    chance: { kind: 'flow', label: 'Chance', description: 'Rolled once when the node starts.', fields: { percent: { kind: 'number', min: 1, max: 99, integer: true, default: 50, label: 'Percent' } } },
    cooldown: { kind: 'flow', label: 'Cooldown', description: 'The node fails for this time after it ends.', fields: { seconds: { kind: 'number', min: 0.1, max: 86400, default: 5, label: 'Seconds' } } },
    loop: { kind: 'flow', label: 'Loop', description: 'Runs the node again while it succeeds, count times (0 = forever).', fields: { count: { kind: 'number', min: 0, max: 1000, integer: true, default: 3, label: 'Count' } } },
  },
  services: {
    perceive: defineService<{ radius: number; keep: number }>({
      label: 'Perceive',
      description: 'Sets target to the nearest target within the radius. The current one is kept up to radius + keep.',
      fields: { radius: { kind: 'number', min: 0.5, max: 500, default: 6, label: 'Radius (m)' }, keep: { kind: 'number', min: 0, max: 100, default: 2, label: 'Keep margin (m)' } },
      tick(npc, p) {
        let nearest: string | null = null
        let best = p.radius
        let keep = false
        for (const t of npc.targets) {
          const d = Math.hypot(t.x - npc.position[0], t.z - npc.position[2])
          if (t.id === npc.target?.id && d <= p.radius + p.keep) keep = true
          if (d <= best) {
            best = d
            nearest = t.id
          }
        }
        if (!keep) npc.setTarget(nearest)
      },
    }),
  },
}

const GROUPS = ['composites', 'tasks', 'decorators', 'services'] as const

export function createRegistry(extra: Partial<Registry> = {}): Registry {
  const merged: Registry = { composites: { ...builtins.composites }, tasks: { ...builtins.tasks }, decorators: { ...builtins.decorators }, services: { ...builtins.services } }
  for (const group of GROUPS) {
    for (const [type, def] of Object.entries(extra[group] ?? {})) {
      if (!/^[a-z0-9_]+$/.test(type)) throw new Error(`node type "${type}" must match /^[a-z0-9_]+$/`)
      if (GROUPS.some((g) => type in merged[g])) throw new Error(`node type "${type}" already exists`)
      if (group === 'composites' && !(def as { run?: unknown }).run) throw new Error(`composite "${type}" needs a run() function`)
      ;(merged[group] as Record<string, unknown>)[type] = def
    }
  }
  return merged
}
