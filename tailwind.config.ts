import type { Config } from 'tailwindcss'

const token = (name: string) => `rgb(var(--cc-${name}) / <alpha-value>)`

export default {
  content: ['./src/editor/vue/**/*.{vue,ts}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: token('ink-950'), 900: token('ink-900'), 800: token('ink-800'), 700: token('ink-700'), 600: token('ink-600'), 500: token('ink-500') },
        line: token('line'),
        fog: token('fog'),
        mist: token('mist'),
        sun: { DEFAULT: token('sun'), edge: token('sun-edge') },
        pool: { DEFAULT: token('pool'), edge: token('pool-edge') },
        mint: { DEFAULT: token('mint'), edge: token('mint-edge') },
        coral: { DEFAULT: token('coral'), edge: token('coral-edge') },
        grape: { DEFAULT: token('grape'), edge: token('grape-edge') },
      },
      fontFamily: {
        display: ['var(--cc-font-display)'],
        sans: ['var(--cc-font-sans)'],
        mono: ['var(--cc-font-mono)'],
      },
    },
  },
} satisfies Config
