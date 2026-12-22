import { defineConfig } from 'vite'
import { editorConfig } from './vite.shared.ts'

export default defineConfig({
  ...editorConfig,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: { entry: 'src/editor/index.ts', formats: ['es'], fileName: () => 'editor.js' },
    rollupOptions: { external: /^three($|\/)/, output: { chunkFileNames: 'editor-[name].js' } },
  },
})
