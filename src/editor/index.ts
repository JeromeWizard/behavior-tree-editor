import { NpcTreeEditor } from './element.ts'

export { NpcTreeEditor, type ChangeDetail } from './element.ts'

if (!customElements.get('npc-tree-editor')) customElements.define('npc-tree-editor', NpcTreeEditor)

declare global {
  interface HTMLElementTagNameMap {
    'npc-tree-editor': NpcTreeEditor
  }
}
