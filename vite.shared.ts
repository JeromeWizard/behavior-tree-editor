import vue from '@vitejs/plugin-vue'
import tailwindcss from 'tailwindcss'
import type { UserConfig } from 'vite'
import tailwindConfig from './tailwind.config.ts'

export const editorConfig: UserConfig = {
  plugins: [vue()],
  css: { postcss: { plugins: [tailwindcss(tailwindConfig)] } },
}
