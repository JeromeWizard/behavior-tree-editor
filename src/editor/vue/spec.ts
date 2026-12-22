import { decoratorFields, serviceFields, type Field, type Fields, type Registry } from '../../core/registry.ts'
import { LIMITS } from '../../core/validate.ts'
import type { BtNode, KeyType } from '../../core/types.ts'

export const KEY_PATTERN = /^[a-z0-9_]+$/
export const KEY_TYPES: readonly KeyType[] = ['number', 'bool', 'text']
export const COMPARES = ['eq', 'ne', 'lt', 'le', 'gt', 'ge'] as const
export const COMPARE_SIGNS: Record<string, string> = { eq: '=', ne: '≠', lt: '<', le: '≤', gt: '>', ge: '≥' }
export const MAX_TREES = LIMITS.trees
export const MAX_POINTS = LIMITS.points
export const MAX_KEYS = LIMITS.keys
export const MAX_DECORATORS = LIMITS.decorators
export const MAX_SERVICES = LIMITS.services
export const MAX_TEXT = LIMITS.text
export const MAX_CLIP = LIMITS.clip
export const MAX_NUMBER = LIMITS.number
export const MAX_NAME = LIMITS.name

export type NodeGroup = 'composite' | 'task' | 'decorator' | 'service'
export type FieldSpec = Field & { key: string; label: string; step: number | 'any' }

export interface NodeSpec {
  type: string
  label: string
  group: NodeGroup
  hint: string
  fields: FieldSpec[]
}

const humanize = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ')

function fieldSpecs(fields: Fields): FieldSpec[] {
  return Object.entries(fields).map(([key, field]) => ({ ...field, key, label: field.label ?? humanize(key), step: field.kind === 'number' && field.integer ? 1 : 'any' }))
}

export function groupOf(registry: Registry, type: string): NodeGroup | null {
  if (Object.hasOwn(registry.composites, type)) return 'composite'
  if (Object.hasOwn(registry.tasks, type)) return 'task'
  return null
}

export function specOf(registry: Registry, group: NodeGroup, type: string): NodeSpec | null {
  const table = group === 'composite' ? registry.composites : group === 'task' ? registry.tasks : group === 'decorator' ? registry.decorators : registry.services
  if (!Object.hasOwn(table, type)) return null
  const def = table[type]!
  const fields = group === 'decorator' ? decoratorFields(registry.decorators[type]!) : group === 'service' ? serviceFields(registry.services[type]!) : def.fields
  return { type, label: def.label, group, hint: def.description ?? '', fields: fieldSpecs(fields) }
}

export function nodeSpec(registry: Registry, node: BtNode): NodeSpec | null {
  const group = groupOf(registry, node.type)
  return group ? specOf(registry, group, node.type) : null
}

export function maxChildrenOf(registry: Registry, type: string): number {
  return Math.min(LIMITS.children, registry.composites[type]?.maxChildren ?? LIMITS.children)
}

export function minChildrenOf(registry: Registry, type: string): number {
  return Math.max(1, registry.composites[type]?.minChildren ?? 1)
}

export function comparesFor(type: KeyType): readonly string[] {
  return type === 'number' ? COMPARES : ['eq', 'ne']
}
