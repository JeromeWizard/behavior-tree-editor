import { describe, expect, test } from 'vitest'
import { BehaviorFileError, NpcBrain, parseBehaviorFile, type BehaviorFile } from '../src/index.ts'

const file = (root: unknown, extra: Record<string, unknown> = {}): BehaviorFile => parseBehaviorFile({ version: 1, trees: { t: { name: 'T', ...extra, root } } })
const at = (now: number) => ({ now, targets: [] })

describe('hostile files', () => {
  test('a Run Behavior fan-out is refused quickly instead of exhausting memory', () => {
    const runs = (tree: string) => ({ id: 'root', type: 'sequence', children: Array.from({ length: 16 }, (_, i) => ({ id: `s${i}`, type: 'sequence', children: Array.from({ length: 16 }, (_, j) => ({ id: `r${i}_${j}`, type: 'run_behavior', tree })) })) })
    const trees = { a: { name: 'A', root: runs('b') }, b: { name: 'B', root: runs('c') }, c: { name: 'C', root: runs('d') }, d: { name: 'D', root: runs('e') }, e: { name: 'E', root: { id: 'w', type: 'wait', min: 1, max: 1 } } }
    const start = Date.now()
    expect(() => parseBehaviorFile({ version: 1, trees })).toThrow(/nodes once Run Behavior is inlined/)
    expect(Date.now() - start).toBeLessThan(1000)
  })

  test('prototype names are refused with a BehaviorFileError', () => {
    expect(() => file({ id: 'x', type: 'constructor' })).toThrow(BehaviorFileError)
    expect(() => file({ id: 'x', type: 'wait', min: 1, max: 1, decorators: [{ type: 'toString' }] })).toThrow(BehaviorFileError)
    expect(() => file({ id: 'r', type: 'run_behavior', tree: 'constructor' })).toThrow(BehaviorFileError)
    expect(() => parseBehaviorFile(JSON.parse('{"version":1,"trees":{"__proto__":{"name":"P","root":{"id":"w","type":"wait","min":1,"max":1}}}}'))).toThrow(BehaviorFileError)
    const withPoint = file({ id: 'go', type: 'move_to', point: 'constructor', stop: 0, speed: 1, clip: 'walk' }, { points: ['constructor'] })
    expect(() => new NpcBrain({ file: withPoint, tree: 't', home: [0, 0, 0], points: {} })).toThrow(/needs the point/)
  })

  test('fields with a default can be left out', () => {
    const parsed = file({ id: 's', type: 'sequence', decorators: [{ type: 'has_target' }], children: [{ id: 'w', type: 'wait' }] })
    expect(parsed.trees.t!.root.decorators[0]).toMatchObject({ invert: false, abort: 'none' })
    expect(parsed.trees.t!.root.children![0]).toMatchObject({ min: 1, max: 2 })
  })

  test('the blackboard refuses values the validator refuses', () => {
    const brain = new NpcBrain({ file: file({ id: 'w', type: 'wait' }, { keys: [{ key: 'n', type: 'number', value: 0 }] }), tree: 't', home: [0, 0, 0] })
    expect(() => brain.set('n', Number.POSITIVE_INFINITY)).toThrow(/number/)
  })
})

describe('runtime semantics', () => {
  test('abort lower fires when the condition turns true, not on every tick while it stays true', () => {
    const brain = new NpcBrain({
      file: file(
        { id: 'root', type: 'selector', children: [{ id: 'hi', type: 'move_to', point: 'target', decorators: [{ type: 'blackboard', key: 'alert', compare: 'eq', value: true, abort: 'lower' }] }, { id: 'lo', type: 'wait', min: 1, max: 1 }] },
        { keys: [{ key: 'alert', type: 'bool', value: true }] },
      ),
      tree: 't',
      home: [0, 0, 0],
    })
    for (let t = 0; t <= 1100; t += 100) brain.tick(at(t))
    expect(brain.debug().results.lo?.status).toBe('success')
    brain.set('alert', false)
    brain.tick(at(1200))
    brain.set('alert', true)
    brain.tick(at(1300))
    expect(brain.debug().results.hi?.at).toBe(1300)
  })

  test('a move taken by the background branch makes the main move fail instead of succeed', () => {
    const brain = new NpcBrain({
      file: file(
        { id: 'par', type: 'parallel', children: [{ id: 'far', type: 'move_to', point: 'p', speed: 1 }, { id: 'roam', type: 'wander', radius: 2 }] },
        { points: ['p'] },
      ),
      tree: 't',
      home: [0, 0, 0],
      points: { p: [100, 0, 0] },
      random: () => 0.5,
    })
    brain.tick(at(0))
    brain.tick(at(100))
    expect(brain.debug().results.far?.status).not.toBe('success')
  })

  test('state() follows the route across waypoints between two ticks', () => {
    const brain = new NpcBrain({ file: file({ id: 'go', type: 'move_to', point: 'p', speed: 1 }, { points: ['p'] }), tree: 't', home: [0, 0, 0], points: { p: [2, 0, 2] }, route: () => [[2, 0, 0], [2, 0, 2]] })
    brain.tick(at(0))
    expect(brain.state(3000)).toMatchObject({ x: 2, z: 1, move: { x: 2, z: 2, ms: 1000 } })
  })
})

describe('editor edits', async () => {
  const { addChild, createNode, pasteNode } = await import('../src/editor/vue/treeEdit.ts')
  const { builtins } = await import('../src/index.ts')
  const tree = { name: 'T', points: [], keys: [], root: { id: 'root', type: 'selector', decorators: [] } }

  test('a Simple Parallel takes no third child and a pasted branch gets new ids', () => {
    const root = createNode(builtins, tree, 'parallel', 'parallel_1')
    expect(root.children!.map((c) => c.id)).toEqual(['wait_1', 'wait_2'])
    const withParallel = { ...tree, root }
    expect(pasteNode(builtins, withParallel, root.id, createNode(builtins, withParallel, 'wait', 'extra'))).toEqual({ error: 'parallel_1 already has 2 children.' })
    const host = { ...tree, root: createNode(builtins, tree, 'selector', 'root') }
    const pasted = pasteNode(builtins, host, 'root', root)
    if ('error' in pasted) throw new Error(pasted.error)
    const copy = pasted.tree.root.children!.at(-1)!
    expect([copy.id, ...copy.children!.map((c) => c.id)]).toEqual(['parallel_1', 'wait_2', 'wait_3'])
    expect(addChild(builtins, host, 'root', 'parallel').tree.root.children!.at(-1)!.children!.map((c) => c.id)).toEqual(['wait_2', 'wait_3'])
  })
})
