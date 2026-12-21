import { defineConfig } from 'vite'
import { editorConfig } from './vite.shared.ts'

export default defineConfig({ ...editorConfig, root: 'example' })
