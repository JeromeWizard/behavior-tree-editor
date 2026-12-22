import type { Plugin } from 'vite'

export interface BehaviorTreeEditorOptions {
  folder?: string
}

export default function behaviorTreeEditor(options?: BehaviorTreeEditorOptions): Plugin
