import { builtins } from './builtins.ts'
import { decoratorFields, serviceFields, type Field, type Fields, type Registry, type TreeScope } from './registry.ts'
import { BUILT_IN_POINTS, isComposite, type BbValue, type BehaviorFile, type BehaviorTree, type BlackboardKey, type BtNode, type Decorator, type KeyType, type Service } from './types.ts'

export const LIMITS = { trees: 100, points: 32, keys: 32, nodes: 500, inlinedNodes: 2000, depth: 16, children: 16, decorators: 8, services: 4, name: 60, text: 200, clip: 100, number: 1_000_000_000, subtreeDepth: 4, pos: 1_000_000 }
export const SUBTREE_SEPARATOR = '/'
const KEY = /^[a-z0-9_]+$/
const KEY_TYPES: readonly string[] = ['number', 'bool', 'text']

export class BehaviorFileError extends Error {
  constructor(
    readonly path: string,
    readonly problem: string,
    readonly tree?: string,
    readonly node?: string,
  ) {
    super(`${path}: ${problem}`)
    this.name = 'BehaviorFileError'
  }
}

type Json = Record<string, unknown>

function fail(path: string, problem: string): never {
  throw new BehaviorFileError(path, problem)
}

function objectAt(value: unknown, path: string, allowed?: readonly string[]): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'expected an object')
  const unknownKey = allowed && Object.keys(value).find((k) => !allowed.includes(k))
  if (unknownKey) fail(`${path}.${unknownKey}`, 'unknown field')
  return value as Json
}

function arrayAt(value: unknown, path: string, max: number, min = 0): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail(path, `expected an array of ${min} to ${max} entries`)
  return value
}

export function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

function keyAt(value: unknown, path: string): string {
  if (typeof value !== 'string' || !KEY.test(value) || value === '__proto__') fail(path, `expected a key matching ${KEY}, other than __proto__`)
  return value
}

export function valueMatches(type: KeyType, value: unknown): value is BbValue {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMITS.number
  if (type === 'bool') return typeof value === 'boolean'
  return typeof value === 'string' && value.length <= LIMITS.text
}

function pointAt(value: unknown, path: string, scope: TreeScope): string {
  if (typeof value !== 'string' || ![...BUILT_IN_POINTS, ...scope.points].includes(value)) fail(path, 'expected home, target or a point of the tree')
  return value
}

function fieldsAt(fields: Fields, json: Json, path: string, scope: TreeScope): Json {
  const out: Json = {}
  let keyType: KeyType | undefined
  for (const [name, field] of Object.entries(fields)) {
    const at = `${path}.${name}`
    const value = json[name] === undefined && 'default' in field ? clone(field.default) : json[name]
    out[name] = fieldAt(field, value, at, scope, keyType)
    if (field.kind === 'key') keyType = scope.keys.find((k) => k.key === value)!.type
  }
  return out
}

const clone = <T>(value: T): T => (Array.isArray(value) ? ([...value] as T) : value)

function fieldAt(field: Field, value: unknown, path: string, scope: TreeScope, keyType: KeyType | undefined): unknown {
  switch (field.kind) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max) fail(path, `expected a number from ${field.min} to ${field.max}`)
      if (field.integer && !Number.isInteger(value)) fail(path, 'expected a whole number')
      return value
    case 'choice':
      if (typeof value !== 'string' || !field.options.includes(value)) fail(path, `expected one of ${field.options.join(', ')}`)
      return value
    case 'bool':
      if (typeof value !== 'boolean') fail(path, 'expected true or false')
      return value
    case 'text':
      if (typeof value !== 'string' || value.length > field.maxLength) fail(path, `expected a text of at most ${field.maxLength} characters`)
      return value
    case 'clip':
      if (typeof value !== 'string' || value.length > LIMITS.clip) fail(path, `expected a clip name of at most ${LIMITS.clip} characters`)
      return value
    case 'lines':
      return arrayAt(value, path, field.maxLines, 1).map((line, i) => {
        if (typeof line !== 'string' || line.trim() === '' || line.length > field.maxLength) fail(`${path}[${i}]`, `expected 1 to ${field.maxLength} characters`)
        return line
      })
    case 'point':
      return pointAt(value, path, scope)
    case 'points':
      return arrayAt(value, path, field.max, 1).map((p, i) => pointAt(p, `${path}[${i}]`, scope))
    case 'key': {
      const key = scope.keys.find((k) => k.key === value)
      if (!key) fail(path, 'expected a blackboard key of the tree')
      if (field.types && !field.types.includes(key.type)) fail(path, `expected a ${field.types.join(' or ')} key`)
      return value
    }
    case 'value':
      if (!keyType) fail(path, 'a value field needs a key field before it')
      if (!valueMatches(keyType, value)) fail(path, `expected a ${keyType} value`)
      return value
    case 'tree':
      return keyAt(value, path)
  }
}

function typedAt(table: Record<string, { fields: Fields; validate?(p: any, s: TreeScope): string | null }>, fieldsOf: (type: string) => Fields, raw: unknown, path: string, extra: readonly string[], scope: TreeScope): Json {
  const type = (raw as Json | null)?.type
  if (typeof type !== 'string' || !own(table, type)) fail(`${path}.type`, `unknown type ${JSON.stringify(type)}`)
  const fields = fieldsOf(type)
  const json = objectAt(raw, path, ['type', ...extra, ...Object.keys(fields)])
  const params = { ...json, type, ...fieldsAt(fields, json, path, scope) }
  const problem = table[type]!.validate?.(params, scope)
  if (problem) fail(path, problem)
  return params
}

interface Walk extends TreeScope {
  ids: Set<string>
  registry: Registry
}

function nodeAt(raw: unknown, path: string, walk: Walk, parent: string | null, depth: number): BtNode {
  const id = typeof (raw as Json | null)?.id === 'string' ? ((raw as Json).id as string) : undefined
  try {
    return nodeFields(raw, path, walk, parent, depth)
  } catch (error) {
    if (error instanceof BehaviorFileError && error.node === undefined && id) throw new BehaviorFileError(error.path, error.problem, undefined, id)
    throw error
  }
}

function nodeFields(raw: unknown, path: string, walk: Walk, parent: string | null, depth: number): BtNode {
  if (depth > LIMITS.depth) fail(path, `at most ${LIMITS.depth} levels`)
  const { registry } = walk
  const type = (raw as Json | null)?.type
  const compositeDef = typeof type === 'string' ? own(registry.composites, type) : undefined
  const json = compositeDef
    ? typedAt(registry.composites, (t) => registry.composites[t]!.fields, raw, path, ['id', 'decorators', 'weight', 'pos', 'services', 'children'], walk)
    : typedAt(registry.tasks, (t) => registry.tasks[t]!.fields, raw, path, ['id', 'decorators', 'weight', 'pos'], walk)
  const id = keyAt(json.id, `${path}.id`)
  if (walk.ids.has(id)) fail(`${path}.id`, `"${id}" is used by another node`)
  walk.ids.add(id)
  if (walk.ids.size > LIMITS.nodes) fail(path, `at most ${LIMITS.nodes} nodes`)
  if (json.pos !== undefined && (!Array.isArray(json.pos) || json.pos.length !== 2 || !json.pos.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= LIMITS.pos))) fail(`${path}.pos`, 'expected [x, y]')
  const decorators = arrayAt(json.decorators ?? [], `${path}.decorators`, LIMITS.decorators).map((raw, i) => {
    const at = `${path}.decorators[${i}]`
    const d = typedAt(registry.decorators, (t) => decoratorFields(registry.decorators[t]!), raw, at, [], walk)
    if ((d.abort === 'lower' || d.abort === 'both') && parent !== 'selector') fail(`${at}.abort`, 'lower priority aborts only work under a selector')
    return d as Decorator
  })
  if (json.weight !== undefined && parent !== 'random') fail(`${path}.weight`, 'weight only exists under a random composite')
  const weight = json.weight === undefined ? 1 : (fieldAt({ kind: 'number', min: 1, max: 100, default: 1 }, json.weight, `${path}.weight`, walk, undefined) as number)
  const node: BtNode = { ...json, id, type: type as string, decorators, ...(parent === 'random' ? { weight } : {}) }
  if (compositeDef) {
    node.services = arrayAt(json.services ?? [], `${path}.services`, LIMITS.services).map((s, i) => typedAt(registry.services, (t) => serviceFields(registry.services[t]!), s, `${path}.services[${i}]`, [], walk) as Service)
    const max = Math.min(compositeDef.maxChildren ?? LIMITS.children, LIMITS.children)
    node.children = arrayAt(json.children, `${path}.children`, max, compositeDef.minChildren ?? 1).map((c, i) => nodeAt(c, `${path}.children[${i}]`, walk, type as string, depth + 1))
    const problem = compositeDef.validateChildren?.(node.children)
    if (problem) fail(`${path}.children`, problem)
  }
  return node
}

function treeAt(raw: unknown, path: string, registry: Registry): BehaviorTree {
  const json = objectAt(raw, path, ['name', 'points', 'keys', 'root'])
  if (typeof json.name !== 'string' || json.name.trim() === '' || json.name.length > LIMITS.name) fail(`${path}.name`, `expected 1 to ${LIMITS.name} characters`)
  const points = arrayAt(json.points ?? [], `${path}.points`, LIMITS.points).map((p, i) => {
    const key = keyAt(p, `${path}.points[${i}]`)
    if (BUILT_IN_POINTS.includes(key)) fail(`${path}.points[${i}]`, `"${key}" is built in`)
    return key
  })
  if (new Set(points).size !== points.length) fail(`${path}.points`, 'a point is listed twice')
  const keys = arrayAt(json.keys ?? [], `${path}.keys`, LIMITS.keys).map((raw, i): BlackboardKey => {
    const k = objectAt(raw, `${path}.keys[${i}]`, ['key', 'type', 'value'])
    const key = keyAt(k.key, `${path}.keys[${i}].key`)
    if (BUILT_IN_POINTS.includes(key) || points.includes(key)) fail(`${path}.keys[${i}].key`, `"${key}" is already a point`)
    if (typeof k.type !== 'string' || !KEY_TYPES.includes(k.type)) fail(`${path}.keys[${i}].type`, 'expected number, bool or text')
    if (!valueMatches(k.type as KeyType, k.value)) fail(`${path}.keys[${i}].value`, `expected a ${k.type} value`)
    return { key, type: k.type as KeyType, value: k.value }
  })
  if (new Set(keys.map((k) => k.key)).size !== keys.length) fail(`${path}.keys`, 'a key is listed twice')
  return { name: json.name, points, keys, root: nodeAt(json.root, `${path}.root`, { points, keys, ids: new Set(), registry }, null, 1) }
}

function subtreesOf(node: BtNode): string[] {
  if (node.type === 'run_behavior') return [node.tree as string]
  return isComposite(node) ? node.children.flatMap(subtreesOf) : []
}

function checkSubtrees(trees: Record<string, BehaviorTree>): void {
  const size = new Map<string, number>()
  const depth = new Map<string, number>()
  const visiting = new Set<string>()
  const visit = (key: string, chain: string[]): void => {
    if (size.has(key)) return
    if (visiting.has(key)) fail(`trees.${chain[0] ?? key}`, `Run Behavior loops: ${[...chain, key].join(' -> ')}`)
    visiting.add(key)
    const tree = trees[key]!
    const calls = new Map<string, number>()
    const nodes = (node: BtNode): number => {
      if (node.type === 'run_behavior') calls.set(node.tree as string, (calls.get(node.tree as string) ?? 0) + 1)
      return 1 + (isComposite(node) ? node.children.reduce((sum, c) => sum + nodes(c), 0) : 0)
    }
    let total = nodes(tree.root)
    let deepest = 1
    for (const [subKey, count] of calls) {
      const sub = own(trees, subKey) ?? fail(`trees.${key}`, `no tree "${subKey}"`)
      const point = sub.points.find((p) => !tree.points.includes(p))
      if (point) fail(`trees.${key}`, `"${subKey}" uses the point ${point}, missing here`)
      const bbKey = sub.keys.find((k) => tree.keys.find((c) => c.key === k.key)?.type !== k.type)
      if (bbKey) fail(`trees.${key}`, `"${subKey}" uses the ${bbKey.type} key ${bbKey.key}, missing here or of another type`)
      visit(subKey, [...chain, key])
      total += count * size.get(subKey)!
      deepest = Math.max(deepest, 1 + depth.get(subKey)!)
    }
    if (deepest > LIMITS.subtreeDepth + 1) fail(`trees.${key}`, `Run Behavior goes at most ${LIMITS.subtreeDepth} trees deep`)
    if (total > LIMITS.inlinedNodes) fail(`trees.${key}`, `${total} nodes once Run Behavior is inlined, at most ${LIMITS.inlinedNodes}`)
    visiting.delete(key)
    size.set(key, total)
    depth.set(key, deepest)
  }
  for (const key of Object.keys(trees)) {
    try {
      visit(key, [])
    } catch (error) {
      if (error instanceof BehaviorFileError) throw new BehaviorFileError(error.path, error.problem, error.tree ?? key)
      throw error
    }
  }
}

export function parseBehaviorFile(raw: unknown, registry: Registry = builtins): BehaviorFile {
  const json = objectAt(raw, 'root', ['version', 'trees'])
  if (json.version !== 1) fail('version', 'expected 1')
  const treeJson = objectAt(json.trees, 'trees')
  if (Object.keys(treeJson).length > LIMITS.trees) fail('trees', `at most ${LIMITS.trees} trees`)
  const trees: Record<string, BehaviorTree> = {}
  for (const [key, t] of Object.entries(treeJson)) {
    try {
      trees[keyAt(key, `trees.${key}`)] = treeAt(t, `trees.${key}`, registry)
    } catch (error) {
      if (error instanceof BehaviorFileError) throw new BehaviorFileError(error.path, error.problem, key, error.node)
      throw error
    }
  }
  checkSubtrees(trees)
  return { version: 1, trees }
}

function prefixIds(node: BtNode, prefix: string): BtNode {
  const id = `${prefix}${node.id}`
  return isComposite(node) ? { ...node, id, children: node.children.map((c) => prefixIds(c, prefix)) } : { ...node, id }
}

export function inlineSubtrees(file: BehaviorFile, key: string): BehaviorTree {
  const tree = own(file.trees, key) ?? fail('trees', `no tree "${key}"`)
  const expand = (node: BtNode): BtNode => {
    if (node.type === 'run_behavior') {
      const sub = expand(file.trees[node.tree as string]!.root)
      return { id: node.id, type: 'sequence', decorators: node.decorators, weight: node.weight, services: [], children: [prefixIds(sub, `${node.id}${SUBTREE_SEPARATOR}`)] }
    }
    return isComposite(node) ? { ...node, children: node.children.map(expand) } : node
  }
  return { ...tree, root: expand(tree.root) }
}
