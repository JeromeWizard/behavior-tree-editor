// @vitest-environment node
import { expect, test } from 'vitest'
import { NpcBrain, parseBehaviorFile } from '../src/index.ts'

test('the runtime runs in Node, with no DOM', () => {
  expect(typeof (globalThis as Record<string, unknown>).window).toBe('undefined')
  expect(typeof (globalThis as Record<string, unknown>).document).toBe('undefined')
  const file = parseBehaviorFile({
    version: 1,
    trees: { guard: { name: 'Guard', points: ['gate'], root: { id: 'p', type: 'patrol', points: ['home', 'gate'], speed: 2, clip: 'walk' } } },
  })
  const brain = new NpcBrain({ file, tree: 'guard', home: [0, 0, 0], points: { gate: [4, 0, 0] } })
  for (let now = 0; now <= 2100; now += 100) brain.tick({ now })
  expect(brain.state().x).toBe(4)
})
