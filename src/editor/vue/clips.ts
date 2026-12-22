import { CUBE_CLIPS, clipsOf, type Character } from '../../characters.ts'
import { type Registry } from '../../core/registry.ts'
import type { BehaviorTree, BtNode } from '../../core/types.ts'
import { nodeSpec, specOf, type NodeSpec } from './spec.ts'
import type { EditorNpc } from './useBehaviorEditor.ts'

export function npcClips(npc: EditorNpc, characters: readonly Character[]): string[] {
  if (!npc.character) return [...CUBE_CLIPS]
  const character = characters.find((c) => c.id === npc.character)
  return character ? clipsOf(character) : []
}

export function usedClips(registry: Registry, trees: Record<string, BehaviorTree>, key: string): string[] {
  const clips = new Set<string>()
  const visited = new Set<string>()
  const read = (spec: NodeSpec | null, values: Record<string, unknown>): void => {
    for (const field of spec?.fields ?? []) {
      const value = values[field.key]
      if (field.kind === 'clip' && typeof value === 'string' && value) clips.add(value)
      if (field.kind === 'tree' && typeof value === 'string') visitTree(value)
    }
  }
  const visitNode = (node: BtNode): void => {
    read(nodeSpec(registry, node), node)
    for (const d of node.decorators) read(specOf(registry, 'decorator', d.type), d)
    for (const s of node.services ?? []) read(specOf(registry, 'service', s.type), s)
    node.children?.forEach(visitNode)
  }
  const visitTree = (name: string): void => {
    if (visited.has(name) || !Object.hasOwn(trees, name)) return
    visited.add(name)
    visitNode(trees[name]!.root)
  }
  visitTree(key)
  return [...clips]
}
