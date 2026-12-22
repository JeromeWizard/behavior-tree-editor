import { defineConfig } from 'vite'
import behaviorTreeEditor from './vite/index.js'
import { editorConfig } from './vite.shared.ts'

export default defineConfig({ ...editorConfig, plugins: [...editorConfig.plugins!, behaviorTreeEditor()], root: 'example' })
