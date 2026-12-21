import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { index: 'src/index.ts', three: 'src/three/index.ts' },
  format: ['esm'],
  dts: { entry: { index: 'src/index.ts', three: 'src/three/index.ts', editor: 'src/editor/index.ts' } },
  clean: true,
  external: ['three'],
})
