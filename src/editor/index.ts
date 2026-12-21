import { NpcTreeEditor, type ChangeDetail } from './element.ts'

export { NpcTreeEditor, type ChangeDetail } from './element.ts'

if (!customElements.get('npc-tree-editor')) customElements.define('npc-tree-editor', NpcTreeEditor)

declare global {
  interface HTMLElementTagNameMap {
    'npc-tree-editor': NpcTreeEditor
  }
  interface HTMLElementEventMap {
    'npc-change': CustomEvent<ChangeDetail>
    'tree-change': CustomEvent<{ key: string }>
  }
}
