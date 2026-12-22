import type { BbValue, BlackboardKey, BtNode, KeyType, Status, Target, Vec3 } from './types.ts'

export type Field = (
  | { kind: 'number'; min: number; max: number; integer?: boolean; default: number }
  | { kind: 'choice'; options: readonly string[]; default: string }
  | { kind: 'bool'; default: boolean }
  | { kind: 'text'; maxLength: number; default: string }
  | { kind: 'clip'; default: string }
  | { kind: 'lines'; maxLines: number; maxLength: number; default: string[] }
  | { kind: 'point'; default: string }
  | { kind: 'points'; max: number; default: string[] }
  | { kind: 'key'; types?: readonly KeyType[] }
  | { kind: 'value' }
  | { kind: 'tree' }
) & { label?: string }

export type Fields = Record<string, Field>

export interface TreeScope {
  points: readonly string[]
  keys: readonly BlackboardKey[]
}

export interface NpcApi {
  readonly now: number
  readonly hour: number
  readonly position: Vec3
  readonly home: Vec3
  readonly target: Target | null
  readonly targets: readonly Target[]
  readonly moving: boolean
  random(): number
  resolve(point: string): Vec3 | null
  setTarget(id: string | null): void
  moveTo(to: Vec3, speed: number, clip?: string): Status
  stopMoving(): void
  face(to: Vec3): void
  play(clip: string, loop?: boolean): void
  say(text: string | null, seconds?: number): void
  get(key: string): BbValue | undefined
  set(key: string, value: BbValue): void
}

export interface TaskApi extends NpcApi {
  readonly memory: Record<string, unknown>
  readonly store: Record<string, unknown>
  waitFor(ms: number): void
}

export interface CompositeApi {
  readonly childCount: number
  readonly memory: Record<string, unknown>
  random(): number
  tick(index: number): Status
  stop(index: number): void
}

type Params = Record<string, any>

interface NodeDef<P> {
  label: string
  category?: string
  description?: string
  fields: Fields
  validate?(params: P, scope: TreeScope): string | null
}

export interface CompositeDef<P extends Params = Params> extends NodeDef<P> {
  minChildren?: number
  maxChildren?: number
  validateChildren?(children: readonly BtNode[]): string | null
  run?(ctx: CompositeApi, params: P): Status
}

export interface TaskDef<P extends Params = Params> extends NodeDef<P> {
  start(npc: TaskApi, params: P): Status
  update?(npc: TaskApi, params: P): Status
  stop?(npc: TaskApi, params: P): void
}

export interface ConditionDef<P extends Params = Params> extends NodeDef<P> {
  kind: 'condition'
  check(npc: NpcApi, params: P): boolean
}

export interface FlowDef extends NodeDef<Params> {
  kind: 'flow'
}

export type DecoratorDef = ConditionDef | FlowDef

export interface ServiceDef<P extends Params = Params> extends NodeDef<P> {
  tick(npc: NpcApi, params: P): void
}

export interface Registry {
  composites: Record<string, CompositeDef>
  tasks: Record<string, TaskDef>
  decorators: Record<string, DecoratorDef>
  services: Record<string, ServiceDef>
}

export const defineComposite = <P extends Params>(def: CompositeDef<P> & { run(ctx: CompositeApi, params: P): Status }): CompositeDef => def as unknown as CompositeDef
export const defineTask = <P extends Params>(def: TaskDef<P>): TaskDef => def as unknown as TaskDef
export const defineCondition = <P extends Params>(def: Omit<ConditionDef<P>, 'kind'>): DecoratorDef => ({ ...def, kind: 'condition' }) as unknown as DecoratorDef
export const defineService = <P extends Params>(def: ServiceDef<P>): ServiceDef => def as unknown as ServiceDef

export const CONDITION_FIELDS: Fields = {
  invert: { kind: 'bool', default: false, label: 'Inverse condition' },
  abort: { kind: 'choice', options: ['none', 'self', 'lower', 'both'], default: 'none', label: 'Observer aborts' },
}

export const SERVICE_FIELDS: Fields = {
  interval: { kind: 'number', min: 0.05, max: 60, default: 0.5, label: 'Interval (s)' },
}

export function decoratorFields(def: DecoratorDef): Fields {
  return def.kind === 'condition' ? { ...def.fields, ...CONDITION_FIELDS } : def.fields
}

export function serviceFields(def: ServiceDef): Fields {
  return { ...def.fields, ...SERVICE_FIELDS }
}

export function defaultValue(type: KeyType): BbValue {
  return type === 'number' ? 0 : type === 'bool' ? false : ''
}

export function defaultsOf(fields: Fields, scope: TreeScope): Params {
  const params: Params = {}
  let keyType: KeyType | undefined
  for (const [name, field] of Object.entries(fields)) {
    if (field.kind === 'key') {
      const key = scope.keys.find((k) => !field.types || field.types.includes(k.type))
      params[name] = key?.key ?? ''
      keyType = key?.type
    } else if (field.kind === 'value') params[name] = defaultValue(keyType ?? 'number')
    else if (field.kind === 'tree') params[name] = ''
    else params[name] = Array.isArray(field.default) ? [...field.default] : field.default
  }
  return params
}
