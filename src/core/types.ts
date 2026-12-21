export type Vec3 = [number, number, number]
export type Status = 'success' | 'failure' | 'running'
export type Abort = 'none' | 'self' | 'lower' | 'both'
export type KeyType = 'number' | 'bool' | 'text'
export type BbValue = number | boolean | string
export type CompositeType = 'selector' | 'sequence' | 'random'

export interface BlackboardKey {
  key: string
  type: KeyType
  value: BbValue
}

export interface Decorator {
  type: string
  [param: string]: unknown
}

export interface Service {
  type: string
  interval: number
  [param: string]: unknown
}

export interface BtNode {
  id: string
  type: string
  decorators: Decorator[]
  weight?: number
  pos?: [number, number]
  services?: Service[]
  children?: BtNode[]
  [param: string]: unknown
}

export interface CompositeNode extends BtNode {
  type: CompositeType
  services: Service[]
  children: BtNode[]
}

export interface BehaviorTree {
  name: string
  points: string[]
  keys: BlackboardKey[]
  root: BtNode
}

export interface BehaviorFile {
  version: 1
  trees: Record<string, BehaviorTree>
}

export interface Target {
  id: string
  x: number
  y: number
  z: number
}

export const COMPOSITES: readonly CompositeType[] = ['selector', 'sequence', 'random']
export const BUILT_IN_POINTS: readonly string[] = ['home', 'target']

export function isComposite(node: BtNode): node is CompositeNode {
  return (COMPOSITES as readonly string[]).includes(node.type)
}
