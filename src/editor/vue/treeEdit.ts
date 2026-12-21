import { defaultValue, defaultsOf, type Registry } from '../../core/registry.ts'
import { BehaviorFileError, parseBehaviorFile } from '../../core/validate.ts'
import { isComposite, type BehaviorTree, type BtNode, type CompositeNode, type Decorator, type Service } from '../../core/types.ts'
import { COMPARE_SIGNS, maxChildrenOf, minChildrenOf, nodeSpec, specOf } from './spec.ts'

export function findNode(root: BtNode, id: string): BtNode | null {
  if (root.id === id) return root
  if (!isComposite(root)) return null
  for (const child of root.children) {
    const found = findNode(child, id)
    if (found) return found
  }
  return null
}

export function parentOf(root: BtNode, id: string): CompositeNode | null {
  if (!isComposite(root)) return null
  if (root.children.some((c) => c.id === id)) return root
  for (const child of root.children) {
    const found = parentOf(child, id)
    if (found) return found
  }
  return null
}

function mapNode(root: BtNode, id: string, edit: (node: BtNode) => BtNode): BtNode {
  if (root.id === id) return edit(root)
  if (!isComposite(root)) return root
  return { ...root, children: root.children.map((c) => mapNode(c, id, edit)) }
}

export function allIds(root: BtNode): string[] {
  return [root.id, ...(isComposite(root) ? root.children.flatMap(allIds) : [])]
}

function freeId(taken: ReadonlySet<string>, base: string): string {
  for (let n = 1; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`
}

export function isUnder(root: BtNode, ancestorId: string, id: string): boolean {
  const ancestor = findNode(root, ancestorId)
  return ancestor !== null && findNode(ancestor, id) !== null
}

function defaultsFor(fields: { key: string }[], tree: BehaviorTree) {
  return defaultsOf(Object.fromEntries(fields.map((f) => [f.key, f])) as never, tree)
}

export function createNode(registry: Registry, tree: BehaviorTree, type: string, id: string, taken: Set<string> = new Set(allIds(tree.root))): BtNode {
  const spec = nodeSpec(registry, { id, type, decorators: [] })!
  const params = defaultsFor(spec.fields, tree)
  if (spec.group !== 'composite') return { id, type, decorators: [], ...params }
  taken.add(id)
  const children = Array.from({ length: minChildrenOf(registry, type) }, () => {
    const childId = freeId(taken, 'wait')
    taken.add(childId)
    return createNode(registry, tree, 'wait', childId, taken)
  })
  return { id, type, decorators: [], services: [], ...params, children }
}

export function createDecorator(registry: Registry, type: string, tree: BehaviorTree): Decorator {
  return { type, ...defaultsFor(specOf(registry, 'decorator', type)!.fields, tree) }
}

export function createService(registry: Registry, type: string, tree: BehaviorTree): Service {
  return { type, ...defaultsFor(specOf(registry, 'service', type)!.fields, tree) } as Service
}

export function updateNode(tree: BehaviorTree, id: string, edit: (node: BtNode) => BtNode): BehaviorTree {
  return { ...tree, root: mapNode(tree.root, id, edit) }
}

export function addChild(registry: Registry, tree: BehaviorTree, parentId: string, type: string, pos?: [number, number]): { tree: BehaviorTree; id: string } {
  const taken = new Set(allIds(tree.root))
  const id = freeId(taken, type)
  const parent = findNode(tree.root, parentId)
  const at = pos ?? (parent && isComposite(parent) ? besideSiblings(parent) : undefined)
  const node = createNode(registry, tree, type, id, taken)
  if (at) {
    node.pos = at
    node.children?.forEach((c, i) => (c.pos = [at[0] + i * (NODE_WIDTH + GAP_X), at[1] + HEADER_H + GAP_Y]))
  }
  const next = updateNode(tree, parentId, (p) => (isComposite(p) ? { ...p, children: byPosition([...p.children, fitToParent(node, p.type)]) } : p))
  return { tree: next, id }
}

function byPosition(children: BtNode[]): BtNode[] {
  return children.every((c) => c.pos) ? [...children].sort((a, b) => a.pos![0] - b.pos![0]) : children
}

function besideSiblings(parent: CompositeNode): [number, number] | undefined {
  if (!parent.pos) return undefined
  const placed = parent.children.filter((c) => c.pos)
  if (placed.length === 0) return [parent.pos[0], parent.pos[1] + nodeHeight(parent) + GAP_Y]
  const right = placed.reduce((a, b) => (b.pos![0] > a.pos![0] ? b : a))
  return [right.pos![0] + NODE_WIDTH + GAP_X, right.pos![1]]
}

function shifted(node: BtNode, dx: number): BtNode {
  const moved = node.pos ? { ...node, pos: [node.pos[0] + dx, node.pos[1]] as [number, number] } : node
  return isComposite(moved) ? { ...moved, children: moved.children.map((c) => shifted(c, dx)) } : moved
}

export function removeNode(registry: Registry, tree: BehaviorTree, id: string): BehaviorTree {
  const parent = parentOf(tree.root, id)
  if (!parent || parent.children.length <= minChildrenOf(registry, parent.type)) return tree
  return updateNode(tree, parent.id, (p) => ({ ...p, children: (p as CompositeNode).children.filter((c) => c.id !== id) }))
}

export function moveNode(tree: BehaviorTree, id: string, delta: -1 | 1): BehaviorTree {
  const parent = parentOf(tree.root, id)
  if (!parent) return tree
  const from = parent.children.findIndex((c) => c.id === id)
  const to = from + delta
  if (to < 0 || to >= parent.children.length) return tree
  const children = [...parent.children]
  const [a, b] = [children[from]!, children[to]!]
  const dx = a.pos && b.pos ? b.pos[0] - a.pos[0] : 0
  ;[children[from], children[to]] = [shifted(b, -dx), shifted(a, dx)]
  return updateNode(tree, parent.id, (p) => ({ ...p, children }))
}

function fitToParent(child: BtNode, type: string): BtNode {
  const { weight, ...rest } = child
  const decorators = child.decorators.map((d) => (type !== 'selector' && (d.abort === 'lower' || d.abort === 'both') ? { ...d, abort: d.abort === 'both' ? 'self' : 'none' } : d))
  return { ...(type === 'random' ? { weight: weight ?? 1 } : {}), ...rest, decorators }
}

export function setCompositeType(registry: Registry, tree: BehaviorTree, id: string, type: string): BehaviorTree {
  const params = defaultsOf(registry.composites[type]?.fields ?? {}, tree)
  return updateNode(tree, id, (node) => {
    if (!isComposite(node)) return node
    const { decorators, services, children, pos, weight } = node
    return { id: node.id, type, decorators, services, ...params, ...(pos ? { pos } : {}), ...(weight !== undefined ? { weight } : {}), children: children.map((c) => fitToParent(c, type)) }
  })
}

export type EditResult = { tree: BehaviorTree } | { error: string }

export function reparentNode(registry: Registry, tree: BehaviorTree, id: string, parentId: string): EditResult {
  const node = findNode(tree.root, id)
  const target = findNode(tree.root, parentId)
  const from = parentOf(tree.root, id)
  if (!node || !from) return { error: 'The root has no parent.' }
  if (!target || !isComposite(target)) return { error: 'Only a composite takes children.' }
  if (isUnder(tree.root, id, parentId)) return { error: 'A node cannot go under itself.' }
  if (from.id === parentId) return { tree }
  if (from.children.length <= minChildrenOf(registry, from.type)) return { error: `${from.id} would be left with too few children.` }
  const max = maxChildrenOf(registry, target.type)
  if (target.children.length >= max) return { error: `${parentId} already has ${max} children.` }
  const without = updateNode(tree, from.id, (p) => ({ ...p, children: (p as CompositeNode).children.filter((c) => c.id !== id) }))
  return { tree: updateNode(without, parentId, (p) => ({ ...p, children: [...(p as CompositeNode).children, fitToParent(node, p.type)] })) }
}

export function sortChildren(tree: BehaviorTree, parentId: string, xOf: (id: string) => number): BehaviorTree {
  return updateNode(tree, parentId, (p) => {
    if (!isComposite(p)) return p
    const children = [...p.children].sort((a, b) => xOf(a.id) - xOf(b.id))
    return children.every((c, i) => c === p.children[i]) ? p : { ...p, children }
  })
}

export function setPositions(tree: BehaviorTree, positions: ReadonlyMap<string, [number, number]>): BehaviorTree {
  const place = (node: BtNode): BtNode => {
    const pos = positions.get(node.id)
    const placed = pos ? { ...node, pos } : node
    return isComposite(placed) ? { ...placed, children: placed.children.map(place) } : placed
  }
  return { ...tree, root: place(tree.root) }
}

function freshCopy(tree: BehaviorTree, node: BtNode, offset: [number, number]): BtNode {
  const taken = new Set(allIds(tree.root))
  const copy = (n: BtNode): BtNode => {
    const id = taken.has(n.id) ? freeId(taken, n.id.replace(/_\d+$/, '')) : n.id
    taken.add(id)
    const pos: [number, number] | undefined = n.pos ? [n.pos[0] + offset[0], n.pos[1] + offset[1]] : undefined
    const base = { ...structuredClone(n), id, ...(pos ? { pos } : {}) }
    return isComposite(n) ? { ...base, children: n.children.map(copy) } : base
  }
  return copy(node)
}

export const PASTE_OFFSET: [number, number] = [40, 40]

export function pasteNode(registry: Registry, tree: BehaviorTree, parentId: string, node: BtNode, offset: [number, number] = PASTE_OFFSET): EditResult & { id?: string } {
  const parent = findNode(tree.root, parentId)
  if (!parent || !isComposite(parent)) return { error: 'Paste under a composite: select one first.' }
  const max = maxChildrenOf(registry, parent.type)
  if (parent.children.length >= max) return { error: `${parentId} already has ${max} children.` }
  const copy = fitToParent(freshCopy(tree, node, offset), parent.type)
  return { tree: updateNode(tree, parentId, (p) => ({ ...p, children: byPosition([...(p as CompositeNode).children, copy]) })), id: copy.id }
}

function replacePoint(root: BtNode, from: string, to: string): BtNode {
  const own: BtNode = { ...root }
  if (own.point === from) own.point = to
  if (Array.isArray(own.points)) own.points = own.points.map((p) => (p === from ? to : p))
  return isComposite(own) ? { ...own, children: own.children.map((c) => replacePoint(c, from, to)) } : own
}

function replaceKey(root: BtNode, from: string, to: string): BtNode {
  const own = root.key === from ? { ...root, key: to } : root
  const node = { ...own, decorators: own.decorators.map((d) => (d.key === from ? { ...d, key: to } : d)) }
  return isComposite(node) ? { ...node, children: node.children.map((c) => replaceKey(c, from, to)) } : node
}

export function renameKey(tree: BehaviorTree, from: string, to: string): BehaviorTree {
  return { ...tree, keys: tree.keys.map((k) => (k.key === from ? { ...k, key: to } : k)), root: replaceKey(tree.root, from, to) }
}

export function renamePoint(tree: BehaviorTree, from: string, to: string): BehaviorTree {
  return { ...tree, points: tree.points.map((p) => (p === from ? to : p)), root: replacePoint(tree.root, from, to) }
}

export function removePoint(tree: BehaviorTree, key: string): BehaviorTree {
  return { ...tree, points: tree.points.filter((p) => p !== key), root: replacePoint(tree.root, key, 'home') }
}

export const NODE_WIDTH = 220
export const HEADER_H = 58
const DECORATOR_H = 26
const SERVICE_H = 24
const GAP_X = 28
export const GAP_Y = 54

export interface NodeBox {
  node: BtNode
  order: number
  x: number
  y: number
  height: number
  parentId: string | null
  hidden: number
}

function countNodes(node: BtNode): number {
  return 1 + (isComposite(node) ? node.children.reduce((n, c) => n + countNodes(c), 0) : 0)
}

function nodeHeight(node: BtNode): number {
  return HEADER_H + node.decorators.length * DECORATOR_H + (isComposite(node) ? node.services.length * SERVICE_H : 0)
}

export function layoutTree(root: BtNode, collapsed: ReadonlySet<string> = new Set()): NodeBox[] {
  const boxes: NodeBox[] = []
  let nextLeafX = 0
  let order = 0
  function place(node: BtNode, y: number, parentId: string | null): number {
    const folded = isComposite(node) && collapsed.has(node.id)
    const box: NodeBox = { node, order: order++, x: 0, y, height: nodeHeight(node), parentId, hidden: folded ? countNodes(node) - 1 : 0 }
    boxes.push(box)
    const childY = y + box.height + GAP_Y
    if (folded) order += box.hidden
    if (!isComposite(node) || node.children.length === 0 || folded) {
      box.x = nextLeafX
      nextLeafX += NODE_WIDTH + GAP_X
      return box.x
    }
    const xs = node.children.map((c) => place(c, childY, node.id))
    box.x = (xs[0]! + xs[xs.length - 1]!) / 2
    return box.x
  }
  place(root, 0, null)
  const auto = new Map(boxes.map((b) => [b.node.id, { x: b.x, y: b.y }]))
  const byId = new Map(boxes.map((b) => [b.node.id, b]))
  for (const box of boxes) {
    if (box.node.pos) {
      ;[box.x, box.y] = box.node.pos
      continue
    }
    const parent = box.parentId ? byId.get(box.parentId) : undefined
    if (!parent) continue
    const own = auto.get(box.node.id)!
    const parentAuto = auto.get(parent.node.id)!
    box.x = parent.x + own.x - parentAuto.x
    box.y = parent.y + own.y - parentAuto.y
  }
  return boxes
}

const PROBE = '__probe'

export function nodeProblems(registry: Registry, tree: BehaviorTree, trees: Readonly<Record<string, BehaviorTree>>): Map<string, string> {
  const problems = new Map<string, string>()
  const others = Object.fromEntries(Object.entries(trees).filter(([k]) => k !== PROBE))
  let probes = 0
  const probe = (): BtNode => ({ id: `${PROBE}_${++probes}`, type: 'wait', decorators: [], min: 0, max: 0 })
  const visit = (node: BtNode, parent: CompositeNode | null): void => {
    const shallow = isComposite(node) ? { ...node, children: Array.from({ length: minChildrenOf(registry, node.type) }, probe) } : node
    const wrapper: BtNode = parent
      ? { ...parent, id: `${PROBE}_parent`, decorators: [], services: [], children: parent.children.map((c) => (c === node ? shallow : probe())) }
      : { id: `${PROBE}_parent`, type: 'sequence', decorators: [], services: [], children: [shallow] }
    try {
      parseBehaviorFile(JSON.parse(JSON.stringify({ version: 1, trees: { ...others, [PROBE]: { name: 'probe', points: tree.points, keys: tree.keys, root: wrapper } } })), registry)
    } catch (error) {
      if (!(error instanceof BehaviorFileError)) problems.set(node.id, String(error))
      else if (error.tree === PROBE) problems.set(node.id, error.problem)
    }
    if (isComposite(node)) node.children.forEach((c) => visit(c, node))
  }
  visit(tree.root, null)
  return problems
}

const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value))

export function describeNode(registry: Registry, node: BtNode): string {
  const p = node as Record<string, any>
  switch (node.type) {
    case 'move_to':
      return `${p.point} · ${p.speed} m/s`
    case 'wander':
      return `${p.radius} m · ${p.speed} m/s`
    case 'patrol':
      return (p.points as string[]).join(' → ')
    case 'follow':
    case 'flee':
      return `${p.point} · ${p.distance} m`
    case 'wait':
      return p.min === p.max ? `${p.min} s` : `${p.min}–${p.max} s`
    case 'face':
      return p.point
    case 'play_animation':
      return `${p.clip} · ${p.seconds} s`
    case 'say':
      return `“${p.lines[0]}”${p.lines.length > 1 ? ` +${p.lines.length - 1}` : ''}`
    case 'set_value':
      return `${p.key || '?'} ${p.op === 'add' ? '+=' : '='} ${JSON.stringify(p.value)}`
    case 'run_behavior':
      return p.tree ? `runs ${p.tree}` : 'choose a tree'
  }
  const spec = nodeSpec(registry, node)
  if (!spec) return node.type
  const params = spec.fields.map((f) => show(p[f.key])).filter((v) => v !== '' && v !== undefined)
  return params.length ? params.join(' · ') : spec.hint
}

const aborts = (d: Decorator) => (d.abort && d.abort !== 'none' ? ` · aborts ${d.abort}` : '')

export function describeDecorator(registry: Registry, d: Decorator): string {
  switch (d.type) {
    case 'has_target':
      return `${d.invert ? 'No target' : 'Has target'}${aborts(d)}`
    case 'time_of_day':
      return `${d.invert ? 'Not ' : ''}${d.from}h–${d.to}h${aborts(d)}`
    case 'blackboard':
      return `${d.invert ? 'Not ' : ''}${d.key || '?'} ${COMPARE_SIGNS[d.compare as string] ?? d.compare} ${JSON.stringify(d.value)}${aborts(d)}`
    case 'chance':
      return `Chance ${d.percent} %`
    case 'cooldown':
      return `Cooldown ${d.seconds} s`
    case 'loop':
      return d.count === 0 ? 'Loop forever' : `Loop × ${d.count}`
  }
  return `${d.invert ? 'Not ' : ''}${specOf(registry, 'decorator', d.type)?.label ?? d.type}${aborts(d)}`
}

export function describeService(registry: Registry, s: Service): string {
  if (s.type === 'perceive') return `Perceive players · ${s.radius} m every ${s.interval} s`
  return `${specOf(registry, 'service', s.type)?.label ?? s.type} · every ${s.interval} s`
}

export function areaRadii(root: BtNode): number[] {
  const own = typeof root.radius === 'number' && !isComposite(root) ? [root.radius] : []
  return [...own, ...(isComposite(root) ? root.children.flatMap(areaRadii) : [])]
}

export { defaultValue }
