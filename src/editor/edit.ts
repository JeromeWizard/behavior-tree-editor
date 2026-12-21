import { defaultsOf, type Registry, type TreeScope } from '../core/registry.ts'
import { COMPOSITES, type BehaviorTree, type BtNode, type CompositeType } from '../core/types.ts'

export const CARD_WIDTH = 210
const GAP_X = 240
const GAP_Y = 170

const childrenOf = (node: BtNode): BtNode[] => (Array.isArray(node.children) ? node.children : [])
export const isCompositeType = (type: string): type is CompositeType => (COMPOSITES as readonly string[]).includes(type)

export function findNode(root: BtNode, id: string): BtNode | null {
  if (root.id === id) return root
  for (const child of childrenOf(root)) {
    const found = findNode(child, id)
    if (found) return found
  }
  return null
}

export function parentOf(root: BtNode, id: string): BtNode | null {
  for (const child of childrenOf(root)) {
    if (child.id === id) return root
    const found = parentOf(child, id)
    if (found) return found
  }
  return null
}

export function allNodes(root: BtNode): BtNode[] {
  return [root, ...childrenOf(root).flatMap(allNodes)]
}

export function freeId(root: BtNode, base: string): string {
  const taken = new Set(allNodes(root).map((n) => n.id))
  for (let n = 1; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`
}

export function createNode(registry: Registry, type: string, root: BtNode | null, scope: TreeScope): BtNode {
  const id = root ? freeId(root, type) : `${type}_1`
  if (isCompositeType(type)) return { id, type, decorators: [], services: [], children: [createNode(registry, 'wait', root, scope)] } as unknown as BtNode
  return { id, type, ...defaultsOf(registry.tasks[type]!.fields, scope), decorators: [] } as unknown as BtNode
}

export function newTree(registry: Registry, name: string): BehaviorTree {
  return { name, points: [], keys: [], root: createNode(registry, 'selector', null, { points: [], keys: [] }) }
}

export function attach(root: BtNode, node: BtNode, parentId: string, index?: number): string | null {
  const parent = findNode(root, parentId)
  if (!parent || !isCompositeType(parent.type)) return 'Only a composite (Selector, Sequence, Random) has children.'
  const children = childrenOf(parent)
  if (children.length >= 16) return 'A composite has at most 16 children.'
  children.splice(index ?? children.length, 0, node)
  parent.children = children
  return null
}

export function detach(root: BtNode, id: string): string | null {
  const parent = parentOf(root, id)
  if (!parent) return 'The root cannot be removed.'
  const children = childrenOf(parent)
  if (children.length === 1) return 'A composite keeps at least one child: add another one first.'
  parent.children = children.filter((c) => c.id !== id)
  if (parent.type !== 'random') for (const c of parent.children) delete (c as Partial<BtNode>).weight
  return null
}

export function move(root: BtNode, id: string, parentId: string): string | null {
  const node = findNode(root, id)
  if (!node) return null
  if (findNode(node, parentId)) return 'A node cannot go under itself.'
  if (parentOf(root, id)?.id === parentId) return null
  const target = findNode(root, parentId)
  if (!target || !isCompositeType(target.type)) return 'Only a composite (Selector, Sequence, Random) has children.'
  return detach(root, id) ?? attach(root, node, parentId)
}

export function sortByX(root: BtNode, positions: ReadonlyMap<string, [number, number]>): void {
  for (const node of allNodes(root)) {
    if (!node.children) continue
    node.children.sort((a, b) => (positions.get(a.id)?.[0] ?? 0) - (positions.get(b.id)?.[0] ?? 0))
  }
}

export function layout(root: BtNode): Map<string, [number, number]> {
  const auto = new Map<string, [number, number]>()
  let column = 0
  const place = (node: BtNode, depth: number): number => {
    const children = childrenOf(node)
    const x = children.length === 0 ? column++ * GAP_X : children.map((c) => place(c, depth + 1)).reduce((a, b) => a + b, 0) / children.length
    auto.set(node.id, [x, depth * GAP_Y])
    return x
  }
  place(root, 0)
  return new Map(allNodes(root).map((n) => [n.id, n.pos ?? auto.get(n.id)!]))
}

export function withPositions(root: BtNode): void {
  const positions = layout(root)
  for (const node of allNodes(root)) node.pos ??= positions.get(node.id)!
}
