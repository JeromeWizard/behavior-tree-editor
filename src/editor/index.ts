import { defineCustomElement } from 'vue'
import BehaviorTreeEditor from './vue/BehaviorTreeEditor.vue'
import css from './vue/style.css?inline'
import type { NpcDebug } from '../core/brain.ts'
import type { Registry } from '../core/registry.ts'
import type { BehaviorFileError } from '../core/validate.ts'
import type { BehaviorFile, Vec3 } from '../core/types.ts'

export interface EditorNpc {
  id: string
  position: Vec3
  group?: string
  color?: string
  tree?: string
  points?: Record<string, Vec3>
  character?: string
  idleClip?: string
}

export interface EditorMap {
  image?: string
  bounds?: [number, number, number, number]
  marks?: Array<{ x: number; z: number; label?: string; color?: string }>
}

export interface DebugEntry extends NpcDebug {
  now: number
  clip?: string
  say?: string | null
}

export interface ChangeDetail {
  value: BehaviorFile
  valid: boolean
  error: BehaviorFileError | null
}

export interface NpcTreeEditor extends HTMLElement {
  registry: Registry
  value: BehaviorFile
  tree: string
  npcs: EditorNpc[]
  map: EditorMap | null
  debug: Record<string, DebugEntry> | null
  assets: string
  loader: { loadAsync(url: string): Promise<unknown> } | undefined
  confirmLeave(): Promise<boolean>
}

export const NpcTreeEditor = defineCustomElement(BehaviorTreeEditor, { styles: [css] }) as unknown as { new (): NpcTreeEditor; prototype: NpcTreeEditor }

if (!customElements.get('npc-tree-editor')) customElements.define('npc-tree-editor', NpcTreeEditor)

declare global {
  interface HTMLElementTagNameMap {
    'npc-tree-editor': NpcTreeEditor
  }
  interface HTMLElementEventMap {
    'npc-change': CustomEvent<ChangeDetail>
    'npc-save': CustomEvent<{ value: BehaviorFile; npcs: EditorNpc[] }>
    'npcs-change': CustomEvent<{ npcs: EditorNpc[] }>
    'tree-change': CustomEvent<{ key: string }>
  }
}
