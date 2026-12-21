import { defaultsOf, type Registry, type TreeScope } from '../core/registry.ts'
import type { BehaviorTree, BtNode } from '../core/types.ts'

export const CARD_WIDTH = 210
const GAP_X = 240
const GAP_Y = 170

const childrenOf = (node: BtNode): BtNode[] => (Array.isArray(node.children) ? node.children : [])
const hasChildren = (node: BtNode | null): node is BtNode & { children: BtNode[] } => Array.isArray(node?.children)
const COMPOSITE_ONLY = 'Only a composite has children.'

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

export function allNodes(root: BtNode, collapsed: ReadonlySet<string> = new Set()): BtNode[] {
  return [root, ...(collapsed.has(root.id) ? [] : childrenOf(root).flatMap((c) => allNodes(c, collapsed)))]
}

export function freeId(root: BtNode, base: string): string {
  const taken = new Set(allNodes(root).map((n) => n.id))
  for (let n = 1; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`
}

export function createNode(registry: Registry, type: string, root: BtNode | null, scope: TreeScope): BtNode {
  const id = root ? freeId(root, type) : `${type}_1`
  const composite = registry.composites[type]
  if (composite) {
    const node = { id, type, ...defaultsOf(composite.fields, scope), decorators: [], services: [], children: [] as BtNode[] } as unknown as BtNode
    for (let i = 0; i < (composite.minChildren ?? 1); i++) {
      const wait = createNode(registry, 'wait', null, scope)
      renameAll(wait, { ...node, children: [...(root ? [root] : []), ...node.children!] })
      node.children!.push(wait)
    }
    return node
  }
  return { id, type, ...defaultsOf(registry.tasks[type]!.fields, scope), decorators: [] } as unknown as BtNode
}

export function newTree(registry: Registry, name: string): BehaviorTree {
  return { name, points: [], keys: [], root: createNode(registry, 'selector', null, { points: [], keys: [] }) }
}

export type MaxChildren = (type: string) => number

export function attach(root: BtNode, node: BtNode, parentId: string, index?: number, maxChildren: MaxChildren = () => 16): string | null {
  const parent = findNode(root, parentId)
  if (!hasChildren(parent)) return COMPOSITE_ONLY
  const children = childrenOf(parent)
  const max = maxChildren(parent.type)
  if (children.length >= max) return `This composite has at most ${max} children.`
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

export function move(root: BtNode, id: string, parentId: string, maxChildren?: MaxChildren): string | null {
  const node = findNode(root, id)
  if (!node) return null
  if (findNode(node, parentId)) return 'A node cannot go under itself.'
  if (parentOf(root, id)?.id === parentId) return null
  const target = findNode(root, parentId)
  if (!hasChildren(target)) return COMPOSITE_ONLY
  return detach(root, id) ?? attach(root, node, parentId, undefined, maxChildren)
}

export function sortByX(root: BtNode, positions: ReadonlyMap<string, [number, number]>, collapsed: ReadonlySet<string> = new Set()): void {
  for (const node of allNodes(root, collapsed)) {
    if (!node.children || collapsed.has(node.id)) continue
    node.children.sort((a, b) => (positions.get(a.id)?.[0] ?? 0) - (positions.get(b.id)?.[0] ?? 0))
  }
}

export function layout(root: BtNode, collapsed: ReadonlySet<string> = new Set()): Map<string, [number, number]> {
  const auto = new Map<string, [number, number]>()
  let column = 0
  const place = (node: BtNode, depth: number): number => {
    const children = collapsed.has(node.id) ? [] : childrenOf(node)
    const x = children.length === 0 ? column++ * GAP_X : children.map((c) => place(c, depth + 1)).reduce((a, b) => a + b, 0) / children.length
    auto.set(node.id, [x, depth * GAP_Y])
    return x
  }
  place(root, 0)
  return new Map(allNodes(root, collapsed).map((n) => [n.id, n.pos ?? auto.get(n.id)!]))
}

export function withPositions(root: BtNode, collapsed: ReadonlySet<string> = new Set()): void {
  const positions = layout(root, collapsed)
  for (const node of allNodes(root, collapsed)) node.pos ??= positions.get(node.id)!
}

export function renameAll(node: BtNode, root: BtNode): void {
  const taken = new Set(allNodes(root).map((n) => n.id))
  for (const n of allNodes(node)) {
    const base = n.id.replace(/_\d+$/, '')
    let k = 1
    while (taken.has(`${base}_${k}`)) k++
    n.id = `${base}_${k}`
    taken.add(n.id)
  }
}
