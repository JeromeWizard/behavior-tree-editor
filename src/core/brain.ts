import { builtins } from './builtins.ts'
import type { CompositeApi, ConditionDef, NpcApi, Registry, TaskApi } from './registry.ts'
import { inlineSubtrees, own, valueMatches } from './validate.ts'
import { isComposite, type BbValue, type BehaviorFile, type BehaviorTree, type BtNode, type CompositeNode, type Decorator, type Status, type Target, type Vec3 } from './types.ts'

export interface TickInput {
  now: number
  hour?: number
  targets?: readonly Target[]
}

export interface NpcState {
  x: number
  y: number
  z: number
  ry: number
  clip: string
  clipLoop: boolean
  clipSeq: number
  move: { x: number; y: number; z: number; ms: number } | null
  say: string | null
}

export interface NpcDebug {
  active: string[]
  results: Record<string, { status: 'success' | 'failure'; at: number }>
  values: Record<string, BbValue>
  target: string | null
}

export interface BrainOptions {
  file: BehaviorFile
  tree: string
  home: Vec3
  yaw?: number
  points?: Record<string, Vec3>
  registry?: Registry
  random?: () => number
  route?: (from: Vec3, to: Vec3) => Vec3[]
  idleClip?: string
}

interface Memory {
  running: boolean
  started: boolean
  cooldownUntil: number
  loops: number
  index: number
  chosen: number
  until: number
  serviceAt: number[]
  scratch: Record<string, unknown>
  api: TaskApi | null
  compositeApi: CompositeApi | null
  ownedMove: boolean
}

const ARRIVED = 0.05

interface Leg {
  from: Vec3
  to: Vec3
  start: number
  end: number
}

export class NpcBrain {
  readonly tree: BehaviorTree
  private readonly registry: Registry
  private readonly home: Vec3
  private readonly points: Record<string, Vec3>
  private readonly random: () => number
  private readonly route: (from: Vec3, to: Vec3) => Vec3[]
  private readonly idleClip: string
  private readonly memory = new Map<string, Memory>()
  private readonly stores = new Map<string, Record<string, unknown>>()
  private readonly values = new Map<string, BbValue>()
  private readonly results = new Map<string, { status: 'success' | 'failure'; at: number }>()
  private input: Required<TickInput> = { now: 0, hour: Number.NaN, targets: [] }
  private position: Vec3
  private ry: number
  private clip: string
  private clipLoop = true
  private clipSeq = 0
  private moveClip: string | null = null
  private moveOwner: string | null = null
  private clipOwner: string | null = null
  private move: Leg | null = null
  private legs: Leg[] = []
  private sayText: string | null = null
  private sayUntil = 0
  private targetId: string | null = null
  private changed = true
  private readonly api: NpcApi

  constructor(options: BrainOptions) {
    this.tree = inlineSubtrees(options.file, options.tree)
    const missing = this.tree.points.find((p) => !own(options.points ?? {}, p))
    if (missing) throw new Error(`tree "${options.tree}" needs the point "${missing}"`)
    this.registry = options.registry ?? builtins
    this.home = [...options.home]
    this.points = options.points ?? {}
    this.random = options.random ?? Math.random
    this.route = options.route ?? ((_, to) => [to])
    this.idleClip = options.idleClip ?? 'idle'
    this.clip = this.idleClip
    this.position = [...options.home]
    this.ry = options.yaw ?? 0
    for (const k of this.tree.keys) this.values.set(k.key, k.value)
    this.api = this.createApi()
  }

  tick(input: TickInput): boolean {
    this.input = { now: input.now, hour: input.hour ?? Number.NaN, targets: input.targets ?? [] }
    this.advanceMove()
    if (this.sayText !== null && input.now >= this.sayUntil) this.setSay(null)
    this.run(this.tree.root)
    const changed = this.changed
    this.changed = false
    return changed
  }

  state(now = this.input.now): NpcState {
    const [x, y, z] = this.positionAt(now)
    const leg = this.legAt(now)
    const move = leg ? { x: leg.to[0], y: leg.to[1], z: leg.to[2], ms: Math.max(0, leg.end - now) } : null
    return { x, y, z, ry: this.ry, clip: this.clip, clipLoop: this.clipLoop, clipSeq: this.clipSeq, move, say: this.sayText }
  }

  debug(): NpcDebug {
    return {
      active: [...this.memory].filter(([, m]) => m.running).map(([id]) => id),
      results: Object.fromEntries(this.results),
      values: Object.fromEntries(this.values),
      target: this.targetId,
    }
  }

  get(key: string): BbValue | undefined {
    return this.values.get(key)
  }

  set(key: string, value: BbValue): void {
    const declared = this.tree.keys.find((k) => k.key === key)
    if (!declared) throw new Error(`the tree has no blackboard key "${key}"`)
    if (!valueMatches(declared.type, value)) throw new Error(`"${key}" is a ${declared.type} key: ${String(value)} does not fit`)
    this.values.set(key, value)
  }

  private mem(node: BtNode): Memory {
    let m = this.memory.get(node.id)
    if (!m) {
      m = { running: false, started: false, cooldownUntil: 0, loops: 0, index: 0, chosen: -1, until: 0, serviceAt: [], scratch: {}, api: null, compositeApi: null, ownedMove: false }
      this.memory.set(node.id, m)
    }
    return m
  }

  private run(node: BtNode): Status {
    const m = this.mem(node)
    const now = this.input.now
    if (!m.running) {
      if (!this.canEnter(node) || !node.decorators.every((d) => d.type !== 'chance' || this.random() * 100 < (d.percent as number))) return 'failure'
      m.running = true
      m.loops = 0
      m.serviceAt = isComposite(node) ? node.services.map(() => now) : []
    } else if (node.decorators.some((d) => (d.abort === 'self' || d.abort === 'both') && !this.check(d))) {
      this.deactivate(node, true)
      this.results.set(node.id, { status: 'failure', at: now })
      return 'failure'
    }
    let status: Status
    if (isComposite(node)) {
      this.runServices(node, m)
      status = this.runComposite(node, m)
    } else status = this.runTask(node, m)
    if (status === 'running') return status
    this.results.set(node.id, { status, at: now })
    const loop = node.decorators.find((d) => d.type === 'loop')
    if (status === 'success' && loop && (loop.count === 0 || ++m.loops < (loop.count as number))) {
      this.restart(node)
      return 'running'
    }
    this.deactivate(node, true)
    return status
  }

  private canEnter(node: BtNode): boolean {
    if (this.input.now < this.mem(node).cooldownUntil) return false
    return node.decorators.every((d) => d.abort === undefined || this.check(d))
  }

  private check(d: Decorator): boolean {
    const def = this.registry.decorators[d.type] as ConditionDef
    return def.check(this.api, d) !== d.invert
  }

  private runComposite(node: CompositeNode, m: Memory): Status {
    if (node.type === 'parallel') return this.runParallel(node, m)
    const custom = this.registry.composites[node.type]?.run
    if (custom) {
      m.compositeApi ??= this.compositeApi(node, m)
      return custom(m.compositeApi, node)
    }
    if (node.type === 'random') {
      if (m.chosen < 0) m.chosen = this.pickWeighted(node.children)
      return this.run(node.children[m.chosen]!)
    }
    if (node.type === 'selector') this.checkLowerAborts(node, m)
    while (m.index < node.children.length) {
      const status = this.run(node.children[m.index]!)
      if (status === 'running') return status
      if (status === (node.type === 'selector' ? 'success' : 'failure')) return status
      if (node.type === 'selector') this.watched(m)[node.children[m.index]!.id] = this.canEnter(node.children[m.index]!)
      m.index++
    }
    return node.type === 'selector' ? 'failure' : 'success'
  }

  private runParallel(node: CompositeNode, m: Memory): Status {
    const [main, background] = node.children as [BtNode, BtNode]
    let result = m.scratch.main as Status | undefined
    if (!result) {
      const status = this.run(main)
      if (status === 'running') {
        this.run(background)
        return 'running'
      }
      if (node.finish === 'immediate' || !this.mem(background).running) {
        this.deactivate(background, true)
        return status
      }
      m.scratch.main = result = status
    }
    return this.run(background) === 'running' ? 'running' : result
  }

  private compositeApi(node: CompositeNode, m: Memory): CompositeApi {
    const child = (index: number): BtNode => {
      const found = node.children[index]
      if (!found) throw new Error(`${node.id} has no child ${index}`)
      return found
    }
    return {
      childCount: node.children.length,
      get memory() {
        return m.scratch
      },
      random: () => this.random(),
      tick: (index) => this.run(child(index)),
      stop: (index) => this.deactivate(child(index), true),
    }
  }

  private watched(m: Memory): Record<string, boolean> {
    return (m.scratch.watch ??= {}) as Record<string, boolean>
  }

  private checkLowerAborts(node: CompositeNode, m: Memory): void {
    const watch = this.watched(m)
    for (let j = 0; j < m.index && j < node.children.length; j++) {
      const child = node.children[j]!
      if (!child.decorators.some((d) => d.abort === 'lower' || d.abort === 'both')) continue
      const pass = this.canEnter(child)
      const was = watch[child.id]
      watch[child.id] = pass
      if (!pass || was !== false) continue
      const running = node.children[m.index]
      if (running) this.deactivate(running, true)
      m.index = j
      return
    }
  }

  private pickWeighted(children: readonly BtNode[]): number {
    let roll = this.random() * children.reduce((sum, c) => sum + (c.weight ?? 1), 0)
    for (let i = 0; i < children.length; i++) {
      roll -= children[i]!.weight ?? 1
      if (roll < 0) return i
    }
    return children.length - 1
  }

  private restart(node: BtNode): void {
    const m = this.mem(node)
    if (isComposite(node)) for (const child of node.children) this.deactivate(child, false)
    else this.stopTask(node, m)
    m.index = 0
    m.chosen = -1
    m.scratch = {}
  }

  private deactivate(node: BtNode, finished: boolean): void {
    const m = this.memory.get(node.id)
    if (!m) return
    if (isComposite(node)) for (const child of node.children) this.deactivate(child, finished)
    if (m.running) {
      this.stopTask(node, m)
      const cooldown = node.decorators.find((d) => d.type === 'cooldown')
      if (finished && cooldown) m.cooldownUntil = this.input.now + (cooldown.seconds as number) * 1000
    }
    m.running = false
    m.index = 0
    m.chosen = -1
    m.loops = 0
    m.scratch = {}
  }

  private stopTask(node: BtNode, m: Memory): void {
    if (isComposite(node) || !m.started) return
    m.started = false
    m.ownedMove = false
    if (this.moveOwner === node.id) this.stopMoving()
    this.registry.tasks[node.type]!.stop?.(m.api!, node)
    if (this.clipOwner === node.id && this.clip !== this.idleClip) this.play(this.idleClip, true)
    if (this.clipOwner === node.id) this.clipOwner = null
    m.scratch = {}
  }

  private runServices(node: CompositeNode, m: Memory): void {
    node.services.forEach((service, i) => {
      if (this.input.now < (m.serviceAt[i] ?? 0)) return
      m.serviceAt[i] = this.input.now + service.interval * 1000
      this.registry.services[service.type]!.tick(this.api, service)
    })
  }

  private runTask(node: BtNode, m: Memory): Status {
    const def = this.registry.tasks[node.type]!
    m.api ??= this.taskApi(node, m)
    if (!m.started) {
      m.started = true
      m.until = 0
      return def.start(m.api, node)
    }
    if (def.update) return def.update(m.api, node)
    if (m.api.moving || this.input.now < m.until) return 'running'
    return m.ownedMove && this.moveOwner !== node.id ? 'failure' : 'success'
  }

  private createApi(): NpcApi {
    const brain = this
    return {
      get now() {
        return brain.input.now
      },
      get hour() {
        if (Number.isNaN(brain.input.hour)) throw new Error('this tree reads the hour: pass hour to tick()')
        return brain.input.hour
      },
      get position() {
        return brain.positionAt(brain.input.now)
      },
      get home() {
        return [...brain.home] as Vec3
      },
      get target() {
        return brain.target()
      },
      get targets() {
        return brain.input.targets
      },
      get moving() {
        return brain.move !== null
      },
      random: () => this.random(),
      resolve: (point) => this.resolve(point),
      setTarget: (id) => {
        this.targetId = id
      },
      moveTo: (to, speed, clip) => this.moveTo(to, speed, clip),
      stopMoving: () => this.stopMoving(),
      face: (to) => this.face(to),
      play: (clip, loop = false) => this.play(clip, loop),
      say: (text, seconds = 2) => {
        this.setSay(text)
        this.sayUntil = this.input.now + seconds * 1000
      },
      get: (key) => this.values.get(key),
      set: (key, value) => this.set(key, value),
    }
  }

  private taskApi(node: BtNode, m: Memory): TaskApi {
    let store = this.stores.get(node.id)
    if (!store) this.stores.set(node.id, (store = {}))
    const api = Object.create(this.api) as TaskApi
    Object.defineProperty(api, 'memory', { get: () => m.scratch })
    Object.defineProperty(api, 'store', { value: store })
    Object.defineProperty(api, 'waitFor', { value: (ms: number) => (m.until = this.input.now + ms) })
    Object.defineProperty(api, 'moving', { get: () => this.move !== null && this.moveOwner === node.id })
    Object.defineProperty(api, 'moveTo', {
      value: (to: Vec3, speed: number, clip?: string) => {
        const status = this.moveTo(to, speed, clip, node.id)
        if (status === 'running') m.ownedMove = true
        if (status === 'running' && clip) this.clipOwner = node.id
        return status
      },
    })
    Object.defineProperty(api, 'stopMoving', { value: () => this.moveOwner === node.id && this.stopMoving() })
    Object.defineProperty(api, 'play', {
      value: (clip: string, loop = false) => {
        this.play(clip, loop)
        this.clipOwner = node.id
      },
    })
    return api
  }

  private target(): Target | null {
    if (this.targetId === null) return null
    const found = this.input.targets.find((t) => t.id === this.targetId)
    if (!found) this.targetId = null
    return found ?? null
  }

  private resolve(point: string): Vec3 | null {
    if (point === 'home') return [...this.home]
    if (point === 'target') {
      const t = this.target()
      return t ? [t.x, t.y, t.z] : null
    }
    const p = own(this.points, point)
    return p ? [...p] : null
  }

  private moveTo(to: Vec3, speed: number, clip?: string, owner: string | null = null): Status {
    const now = this.input.now
    const from = this.positionAt(now)
    if (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < ARRIVED) {
      if (this.moveOwner === null || this.moveOwner === owner) this.stopMoving()
      return 'success'
    }
    this.position = from
    let start = now
    let previous = from
    const legs = this.route(from, to).map((point): Leg => {
      const end = start + (Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2]) / speed) * 1000
      const leg = { from: previous, to: [...point] as Vec3, start, end }
      previous = leg.to
      start = end
      return leg
    })
    const first = legs.shift()
    if (!first) throw new Error('route() returned no point')
    this.move = first
    this.legs = legs
    this.moveOwner = owner
    this.face(first.to)
    if (clip) {
      this.moveClip = clip
      if (this.clip !== clip) this.play(clip, true)
    }
    this.changed = true
    return 'running'
  }

  private advanceMove(): void {
    while (this.move && this.input.now >= this.move.end) {
      this.position = [...this.move.to]
      this.move = this.legs.shift() ?? null
      if (this.move) this.face(this.move.to)
      else if (this.moveClip && this.clip === this.moveClip) this.play(this.idleClip, true)
      this.changed = true
    }
  }

  private stopMoving(): void {
    if (!this.move) return
    this.position = this.positionAt(this.input.now)
    this.move = null
    this.legs = []
    this.moveOwner = null
    if (this.moveClip && this.clip === this.moveClip) this.play(this.idleClip, true)
    this.moveClip = null
    this.changed = true
  }

  private face(to: Vec3): void {
    const [x, , z] = this.positionAt(this.input.now)
    if (Math.hypot(to[0] - x, to[2] - z) < 0.01) return
    const ry = Math.atan2(to[0] - x, to[2] - z)
    if (ry === this.ry) return
    this.ry = ry
    this.changed = true
  }

  private play(clip: string, loop: boolean): void {
    this.clip = clip
    this.clipLoop = loop
    this.clipSeq++
    this.changed = true
  }

  private setSay(text: string | null): void {
    if (text === this.sayText) return
    this.sayText = text
    this.changed = true
  }

  private legAt(now: number): Leg | null {
    if (!this.move) return null
    return [this.move, ...this.legs].find((leg) => now < leg.end) ?? this.legs.at(-1) ?? this.move
  }

  private positionAt(now: number): Vec3 {
    const leg = this.legAt(now)
    if (!leg) return [...this.position]
    const { from, to, start, end } = leg
    const t = Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)))
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t]
  }
}
