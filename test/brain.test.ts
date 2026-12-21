import { describe, expect, test } from 'vitest'
import { NpcBrain, createRegistry, defineComposite, defineTask, parseBehaviorFile, type BehaviorFile, type Target, type Vec3 } from '../src/index.ts'

function fileOf(root: unknown, extra: Record<string, unknown> = {}): BehaviorFile {
  return parseBehaviorFile({ version: 1, trees: { t: { name: 'T', points: [], ...extra, root } } })
}

function brainOf(root: unknown, options: { points?: Record<string, Vec3>; extra?: Record<string, unknown>; random?: () => number } = {}) {
  const file = fileOf(root, { points: Object.keys(options.points ?? {}), ...options.extra })
  return new NpcBrain({ file, tree: 't', home: [0, 0, 0], points: options.points, random: options.random ?? (() => 0.5) })
}

const at = (now: number, targets: Target[] = [], hour?: number) => ({ now, targets, hour })

describe('validation', () => {
  test('refuses fields out of range, unknown fields and misplaced aborts', () => {
    expect(() => fileOf({ id: 'w', type: 'wait', min: 0, max: 99999 })).toThrow(/from 0 to 3600/)
    expect(() => fileOf({ id: 'w', type: 'wait', min: 1, max: 1, speed: 2 })).toThrow(/unknown field/)
    expect(() => fileOf({ id: 's', type: 'sequence', children: [{ id: 'w', type: 'wait', min: 1, max: 1, decorators: [{ type: 'has_target', invert: false, abort: 'lower' }] }] })).toThrow(/under a selector/)
    expect(() => fileOf({ id: 'w', type: 'wait', min: 2, max: 1 })).toThrow(/max must be at least min/)
  })

  test('names the tree and node of an error', () => {
    try {
      fileOf({ id: 's', type: 'sequence', children: [{ id: 'bad', type: 'face', point: 'nowhere' }] })
      expect.unreachable()
    } catch (error) {
      expect(error).toMatchObject({ tree: 't', node: 'bad', path: 'trees.t.root.children[0].point' })
    }
  })

  test('refuses a Run Behavior loop', () => {
    const run = (tree: string) => ({ id: 'r', type: 'run_behavior', tree })
    expect(() => parseBehaviorFile({ version: 1, trees: { a: { name: 'A', root: run('b') }, b: { name: 'B', root: run('a') } } })).toThrow(/loops/)
  })

  test('a brain refuses a tree whose points are not placed', () => {
    const file = fileOf({ id: 'go', type: 'move_to', point: 'door', stop: 0, speed: 2, clip: 'walk' }, { points: ['door'] })
    expect(() => new NpcBrain({ file, tree: 't', home: [0, 0, 0] })).toThrow(/needs the point "door"/)
  })
})

describe('runtime', () => {
  test('a sequence walks to a point, waits, then starts over', () => {
    const brain = brainOf(
      { id: 's', type: 'sequence', children: [{ id: 'go', type: 'move_to', point: 'p', stop: 0, speed: 2.5, clip: 'walk' }, { id: 'w', type: 'wait', min: 1, max: 1 }] },
      { points: { p: [5, 0, 0] } },
    )
    expect(brain.tick(at(0))).toBe(true)
    expect(brain.state(0)).toMatchObject({ clip: 'walk', move: { x: 5, ms: 2000 }, ry: Math.PI / 2 })
    expect(brain.state(1000).x).toBe(2.5)
    brain.tick(at(2000))
    expect(brain.state()).toMatchObject({ x: 5, move: null, clip: 'idle' })
    expect(brain.debug().active).toEqual(['s', 'w'])
    brain.tick(at(3000))
    expect(brain.debug().results.s?.status).toBe('success')
  })

  const greeter = {
    id: 'root',
    type: 'selector',
    services: [{ type: 'perceive', radius: 5, keep: 2, interval: 0.25 }],
    children: [
      { id: 'greet', type: 'sequence', decorators: [{ type: 'has_target', invert: false, abort: 'both' }], children: [{ id: 'look', type: 'face', point: 'target' }, { id: 'hi', type: 'say', lines: ['Hi!'], seconds: 3 }] },
      { id: 'sit', type: 'play_animation', clip: 'sit', seconds: 60, loop: true },
    ],
  }

  test('a target coming close aborts the lower branch, leaving aborts the greeting', () => {
    const brain = brainOf(greeter)
    brain.tick(at(0))
    expect(brain.state().clip).toBe('sit')
    brain.tick(at(500, [{ id: 'a', x: 0, y: 0, z: 10 }]))
    expect(brain.state().clip).toBe('sit')
    brain.tick(at(1000, [{ id: 'a', x: 0, y: 0, z: -3 }]))
    expect(brain.state()).toMatchObject({ say: 'Hi!', clip: 'idle', ry: Math.PI })
    brain.tick(at(1500, [{ id: 'a', x: 0, y: 0, z: -30 }]))
    brain.tick(at(1600, [{ id: 'a', x: 0, y: 0, z: -30 }]))
    expect(brain.debug().results.greet?.status).toBe('failure')
    expect(brain.state().clip).toBe('sit')
  })

  test('patrol goes through its points one run after the other', () => {
    const brain = brainOf({ id: 'p', type: 'patrol', points: ['a', 'b'], speed: 10, clip: 'walk' }, { points: { a: [10, 0, 0], b: [0, 0, 10] } })
    brain.tick(at(0))
    expect(brain.state().move).toMatchObject({ x: 10, z: 0 })
    brain.tick(at(1000))
    brain.tick(at(1100))
    expect(brain.state().move).toMatchObject({ x: 0, z: 10 })
  })

  test('follow keeps its distance from a moving target and flee runs away from it', () => {
    const seq = brainOf({
      id: 'root',
      type: 'sequence',
      services: [{ type: 'perceive', radius: 50, keep: 0, interval: 0.1 }],
      children: [{ id: 'f', type: 'follow', point: 'target', distance: 2, speed: 4, clip: 'run' }],
    })
    seq.tick(at(0, [{ id: 'a', x: 10, y: 0, z: 0 }]))
    expect(seq.state()).toMatchObject({ clip: 'run', move: { x: 8 } })
    seq.tick(at(1000, [{ id: 'a', x: 10, y: 0, z: 10 }]))
    expect(seq.state().move).toMatchObject({ z: expect.closeTo(8.28, 1) })
    seq.tick(at(10_000, [{ id: 'a', x: 10, y: 0, z: 10 }]))
    seq.tick(at(10_100, [{ id: 'a', x: 10, y: 0, z: 10 }]))
    expect(seq.state()).toMatchObject({ move: null, clip: 'idle' })

    const flee = brainOf({ id: 'root', type: 'sequence', services: [{ type: 'perceive', radius: 50, keep: 0, interval: 0.1 }], children: [{ id: 'run', type: 'flee', point: 'target', distance: 8, speed: 4, clip: 'run' }] })
    flee.tick(at(0, [{ id: 'a', x: 3, y: 0, z: 0 }]))
    expect(flee.state().move).toMatchObject({ x: -5 })
  })

  test('cooldown, chance and loop decorators', () => {
    const brain = brainOf({
      id: 'root',
      type: 'selector',
      children: [
        { id: 'hop', type: 'set_value', key: 'n', op: 'add', value: 1, decorators: [{ type: 'cooldown', seconds: 10 }] },
        { id: 'never', type: 'set_value', key: 'n', op: 'add', value: 100, decorators: [{ type: 'chance', percent: 10 }] },
        { id: 'w', type: 'wait', min: 1, max: 1 },
      ],
    }, { extra: { keys: [{ key: 'n', type: 'number', value: 0 }] } })
    for (let t = 0; t <= 9000; t += 1000) brain.tick(at(t))
    expect(brain.get('n')).toBe(1)
    brain.tick(at(10_000))
    brain.tick(at(11_000))
    expect(brain.get('n')).toBe(2)

    const looped = brainOf({ id: 'l', type: 'set_value', key: 'n', op: 'add', value: 1, decorators: [{ type: 'loop', count: 3 }] }, { extra: { keys: [{ key: 'n', type: 'number', value: 0 }] } })
    for (let t = 0; t < 3; t++) looped.tick(at(t * 100))
    expect(looped.get('n')).toBe(3)
  })

  test('a blackboard condition with abort self stops its node when the value changes', () => {
    const brain = brainOf(
      { id: 'root', type: 'selector', children: [{ id: 'dance', type: 'play_animation', clip: 'dance', seconds: 60, loop: true, decorators: [{ type: 'blackboard', key: 'party', compare: 'eq', value: true, invert: false, abort: 'self' }] }, { id: 'w', type: 'wait', min: 60, max: 60 }] },
      { extra: { keys: [{ key: 'party', type: 'bool', value: true }] } },
    )
    brain.tick(at(0))
    expect(brain.state().clip).toBe('dance')
    brain.set('party', false)
    brain.tick(at(100))
    expect(brain.state().clip).toBe('idle')
    expect(brain.debug().active).toEqual(['root', 'w'])
  })

  test('time of day needs the hour and wraps past midnight', () => {
    const root = { id: 'root', type: 'selector', children: [{ id: 'night', type: 'say', lines: ['Zzz'], seconds: 1, decorators: [{ type: 'time_of_day', from: 22, to: 6, invert: false, abort: 'none' }] }, { id: 'w', type: 'wait', min: 1, max: 1 }] }
    expect(() => brainOf(root).tick(at(0))).toThrow(/pass hour/)
    const brain = brainOf(root)
    brain.tick(at(0, [], 3))
    expect(brain.state().say).toBe('Zzz')
  })

  test('Run Behavior runs another tree with the caller blackboard', () => {
    const file = parseBehaviorFile({
      version: 1,
      trees: {
        main: { name: 'Main', keys: [{ key: 'n', type: 'number', value: 0 }], root: { id: 'r', type: 'run_behavior', tree: 'bump' } },
        bump: { name: 'Bump', keys: [{ key: 'n', type: 'number', value: 0 }], root: { id: 'add', type: 'set_value', key: 'n', op: 'add', value: 5 } },
      },
    })
    const brain = new NpcBrain({ file, tree: 'main', home: [0, 0, 0] })
    brain.tick(at(0))
    expect(brain.get('n')).toBe(5)
    expect(brain.debug().results['r/add']?.status).toBe('success')
  })

  test('a route() hook walks the NPC through waypoints', () => {
    const file = fileOf({ id: 'go', type: 'move_to', point: 'p', stop: 0, speed: 1, clip: 'walk' }, { points: ['p'] })
    const brain = new NpcBrain({ file, tree: 't', home: [0, 0, 0], points: { p: [2, 0, 2] }, route: () => [[2, 0, 0], [2, 0, 2]] })
    brain.tick(at(0))
    expect(brain.state().move).toMatchObject({ x: 2, z: 0 })
    brain.tick(at(2000))
    expect(brain.state().move).toMatchObject({ x: 2, z: 2, ms: 2000 })
  })
})

describe('custom nodes', () => {
  test('a task defined with defineTask is validated and run like a built-in one', () => {
    const registry = createRegistry({
      tasks: {
        shout: defineTask<{ word: string; times: number }>({
          label: 'Shout',
          fields: { word: { kind: 'text', maxLength: 20, default: 'hey' }, times: { kind: 'number', min: 1, max: 5, integer: true, default: 1 } },
          start(npc, p) {
            npc.say(Array(p.times).fill(p.word.toUpperCase()).join(' '), 1)
            return 'success'
          },
        }),
      },
    })
    expect(() => parseBehaviorFile({ version: 1, trees: { t: { name: 'T', root: { id: 's', type: 'shout', word: 'hey', times: 9 } } } }, registry)).toThrow(/from 1 to 5/)
    const file = parseBehaviorFile({ version: 1, trees: { t: { name: 'T', root: { id: 's', type: 'shout', word: 'hey', times: 2 } } } }, registry)
    const brain = new NpcBrain({ file, tree: 't', home: [0, 0, 0], registry })
    brain.tick(at(0))
    expect(brain.state().say).toBe('HEY HEY')
    expect(() => createRegistry({ tasks: { wait: defineTask({ label: 'x', fields: {}, start: () => 'success' }) } })).toThrow(/already exists/)
  })
})

describe('Simple Parallel', () => {
  const walkAndTalk = (finish: string) => ({
    id: 'par',
    type: 'parallel',
    finish,
    children: [
      { id: 'go', type: 'move_to', point: 'p', stop: 0, speed: 1, clip: 'walk' },
      { id: 'talk', type: 'sequence', children: [{ id: 'hi', type: 'say', lines: ['Hi'], seconds: 1.5 }, { id: 'nod', type: 'play_animation', clip: 'nod', seconds: 1, loop: false }] },
    ],
  })

  test('the background branch runs again and again while the main task walks, and does not stop the walk', () => {
    const brain = brainOf({ id: 'root', type: 'sequence', children: [walkAndTalk('immediate'), { id: 'w', type: 'wait', min: 60, max: 60 }] }, { points: { p: [4, 0, 0] } })
    brain.tick(at(0))
    expect(brain.state()).toMatchObject({ say: 'Hi', clip: 'walk', move: { x: 4 } })
    brain.tick(at(1500))
    brain.tick(at(1600))
    expect(brain.state(1600)).toMatchObject({ clip: 'nod', move: { x: 4 } })
    brain.tick(at(2600))
    brain.tick(at(2700))
    expect(brain.debug().active).toContain('hi')
    brain.tick(at(4000))
    expect(brain.state()).toMatchObject({ x: 4, move: null })
    expect(brain.debug().results.par?.status).toBe('success')
    expect(brain.debug().active).toEqual(['root', 'w'])
  })

  test('delayed waits for the background branch to end', () => {
    const brain = brainOf({ id: 'root', type: 'sequence', children: [walkAndTalk('delayed'), { id: 'w', type: 'wait', min: 60, max: 60 }] }, { points: { p: [1, 0, 0] } })
    brain.tick(at(0))
    brain.tick(at(1000))
    expect(brain.debug().active).toContain('par')
    brain.tick(at(1500))
    brain.tick(at(2500))
    expect(brain.debug().results.par?.status).toBe('success')
    expect(brain.debug().active).toEqual(['root', 'w'])
  })

  test('refuses a composite as main child and a third child', () => {
    const wait = { id: 'w', type: 'wait', min: 1, max: 1 }
    expect(() => fileOf({ id: 'par', type: 'parallel', finish: 'immediate', children: [{ id: 's', type: 'sequence', children: [wait] }, { ...wait, id: 'w2' }] })).toThrow(/must be a task/)
    expect(() => fileOf({ id: 'par', type: 'parallel', finish: 'immediate', children: [wait, { ...wait, id: 'w2' }, { ...wait, id: 'w3' }] })).toThrow(/2 to 2 entries/)
  })
})

describe('custom composites', () => {
  test('a composite defined with defineComposite runs its children through ctx', () => {
    const registry = createRegistry({
      composites: {
        backwards: defineComposite({
          label: 'Backwards Sequence',
          fields: {},
          run(ctx) {
            let index = (ctx.memory.index as number | undefined) ?? ctx.childCount - 1
            while (index >= 0) {
              const status = ctx.tick(index)
              if (status !== 'success') return status
              ctx.memory.index = --index
            }
            return 'success'
          },
        }),
      },
    })
    const set = (id: string, value: string) => ({ id, type: 'set_value', key: 'last', op: 'set', value })
    const file = parseBehaviorFile({ version: 1, trees: { t: { name: 'T', keys: [{ key: 'last', type: 'text', value: '' }], root: { id: 'b', type: 'backwards', children: [set('first', 'first'), set('second', 'second')] } } } }, registry)
    const brain = new NpcBrain({ file, tree: 't', home: [0, 0, 0], registry })
    brain.tick(at(0))
    expect(brain.get('last')).toBe('first')
    expect(brain.debug().results.second?.at).toBe(0)
    expect(() => createRegistry({ composites: { bad: { label: 'Bad', fields: {} } } })).toThrow(/needs a run/)
  })
})
