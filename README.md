# behavior-tree-editor

Behavior trees for video game NPCs, in the spirit of Unreal Engine: composites, tasks, decorators with observer aborts, services, a typed blackboard, sub-trees and live debugging.

- **Runtime**: pure TypeScript, no dependency. It runs in the browser or in Node (an authoritative game server, for example).
- **Three.js adapter**: shows an NPC on an `Object3D` and plays its clips through an `AnimationMixer`.
- **Visual editor**: a Web Component, `<npc-tree-editor>`, that works with any framework or none.

The runtime simulates the NPC: it computes its position, yaw, clip and speech bubble. Your game reads that state and shows it. On a server, send the state to the clients and let them show it.

## Install

```bash
npm install behavior-tree-editor
```

npm installs `three` with it, as a peer dependency: the Three.js adapter and the 3D preview of the editor use it, the runtime does not.

**With an AI coding agent** (Claude Code, Cursor...), install the package, then ask:

> Read node_modules/behavior-tree-editor/llms.txt, then add NPCs with behavior trees to my game.

[llms.txt](llms.txt) is a short guide written for it: install steps, complete examples, rules and common errors.

| Import | Contents |
|---|---|
| `behavior-tree-editor` | `NpcBrain`, `parseBehaviorFile`, `createRegistry`, `defineComposite`, `defineTask`, `defineCondition`, `defineService`, types |
| `behavior-tree-editor/three` | `NpcView`, `loadCharacters`, `loadCharacter`, `cubeCharacter` |
| `behavior-tree-editor/editor` | registers `<npc-tree-editor>`, exports `NpcTreeEditor` |
| `behavior-tree-editor/vite` | Vite plugin: the characters folder |

## Quick start

```ts
import { NpcBrain, parseBehaviorFile } from 'behavior-tree-editor'
import trees from './npc-behavior.json'

const file = parseBehaviorFile(trees)
const guard = new NpcBrain({
  file,
  tree: 'guard',
  home: [0, 0, 0],
  points: { post_a: [-8, 0, -6], post_b: [0, 0, -7] },
})

function frame(now: number) {
  guard.tick({ now, hour: new Date().getHours(), targets: [{ id: 'player', x: px, y: 0, z: pz }] })
  const state = guard.state(now)
  // state = { x, y, z, ry, clip, clipLoop, clipSeq, move, say }
}
```

`tick()` takes:

| Field | Meaning |
|---|---|
| `now` | Milliseconds on a clock that only goes forward (`performance.now()`, a server clock). Tick as often as you like: each frame, or every 100 ms on a server. |
| `hour` | Hour of the day, 0 to 23. Only Time of Day reads it; the brain throws an error if a tree needs it and it is missing. |
| `targets` | What the NPC can perceive: `{ id, x, y, z }`, in metres, y up. |

`tick()` returns `true` when the public state changed. On a server, send the state only then. `state(now)` gives the position at any time, between two ticks too.

`brain.get(key)` and `brain.set(key, value)` read and write the blackboard from your game. `set` throws an error on an unknown key or a value of the wrong type.

## Three.js adapter

```ts
import { NpcView } from 'behavior-tree-editor/three'

const gltf = await loader.loadAsync('guard.glb')
const mixer = new AnimationMixer(gltf.scene)
const view = new NpcView(gltf.scene, { mixer, clips: gltf.animations, fade: 0.25 })

renderer.setAnimationLoop(() => {
  guard.tick({ now: performance.now(), targets })
  view.update(guard.state(performance.now()), delta)
})
```

`NpcView.update` sets the position, turns the model towards the yaw (`turnSpeed`, radians per second), crossfades to a new clip and advances the mixer. Clips are looked up by name: name them in the tree as they are named in your model (`idle`, `walk`, `run`, `wave`...). The brain plays `idle` between tasks; change it with the `idleClip` option. A missing clip logs a warning.

The speech bubble is yours to draw: read `state.say` (text or `null`).

## Characters: your models and their animations

Add the Vite plugin:

```ts
import { defineConfig } from 'vite'
import behaviorTreeEditor from 'behavior-tree-editor/vite'

export default defineConfig({ plugins: [behaviorTreeEditor()] })
```

When Vite starts, it creates `public/behavior-tree-editor/`. Everything you put there is for the editor and your game:

```
public/behavior-tree-editor/
  robot.glb            one file: the model with all its animations
  guard/               one folder: a model and one file per animation
    model.glb
    walk.glb
    wave.glb
```

- `.glb` and `.gltf` files work. In a folder, the model is `model.glb`; the other files only give animations and must share its skeleton.
- The plugin reads the animation names from the files. A file with a single animation gives it the name of the file: `walk.glb` gives `walk`.
- It writes the result to `characters.json` in that folder, again each time a file changes and at each build. Do not edit it. The editor reads it again when its window gets the focus.
- Another folder name: `behaviorTreeEditor({ folder: 'npc' })`.

In the editor, set `editor.assets = '/behavior-tree-editor/'`. In the NPCs tab, pick a character, watch it in 3D and click an animation to play it. The clip fields of the tree become lists of the clips the character has. An NPC without a character is a figure made of cubes, with the clips `idle`, `walk`, `run`, `wave`, `sit` and `look`.

In the game:

```ts
import { cubeCharacter, loadCharacter, loadCharacters, NpcView } from 'behavior-tree-editor/three'

const characters = await loadCharacters('/behavior-tree-editor/')
const character = characters.find((c) => c.id === npc.character)
const { object, mixer, clips } = character ? await loadCharacter(character) : cubeCharacter(npc.color)
scene.add(object)
const view = new NpcView(object, { mixer, clips })
const brain = new NpcBrain({ file, tree: npc.tree, home: npc.position, points: npc.points, idleClip: npc.idleClip })
```

A model compressed with Draco, Meshopt or KTX2 needs a `GLTFLoader` with its decoder: pass it to `loadCharacter(character, loader)` and to `editor.loader`.

## Behavior file

```json
{
  "version": 1,
  "trees": {
    "guard": {
      "name": "Guard",
      "points": ["post_a", "post_b"],
      "keys": [{ "key": "alerts", "type": "number", "value": 0 }],
      "root": {
        "id": "root",
        "type": "selector",
        "children": [
          { "id": "go", "type": "patrol", "points": ["post_a", "post_b"] },
          { "id": "rest", "type": "wait", "min": 1, "max": 3 }
        ]
      }
    }
  }
}
```

- `points`: named places of the tree. Your game code gives their positions to `NpcBrain`. `home` (the NPC's starting point) and `target` (the perceived target) always exist.
- `keys`: blackboard keys, typed `number`, `bool` or `text`, with a starting value.
- Each node: `{ id, type, ...parameters, decorators?, services?, children?, weight?, pos? }`. `pos` is the card position in the editor; the runtime ignores it.
- A parameter with a default value (see the node tables) can be left out: `{ "type": "has_target" }` is `{ "type": "has_target", "invert": false, "abort": "none" }`. Point, key, value and tree parameters have no default.

`parseBehaviorFile(json, registry?)` checks every field and throws a `BehaviorFileError` with `path`, `problem`, `tree` and `node`. Validate any file that comes from outside your code before you run it: an authoritative server runs what it accepts. The validator refuses `__proto__` as a key, never reads inherited properties, and refuses a tree that would hold more than 2,000 nodes once its Run Behavior nodes are inlined.

Which NPC runs which tree stays in your game code, not in the file.

## Nodes

| Composite | Parameters | Effect |
|---|---|---|
| `selector` | | Runs its children left to right until one succeeds. |
| `sequence` | | Runs its children left to right until one fails. |
| `random` | | Runs one child picked by `weight` (1 to 100, on each child). |
| `parallel` | `finish` (`immediate`, `delayed`) | Simple Parallel: exactly 2 children. The left one, a task, is the main task. While it runs, the right branch runs again and again in the background. `immediate` stops the background when the main task ends; `delayed` lets the background finish first. The result is the main task result. |

In a Simple Parallel, each task controls only the move and the clip it started. If both branches move the NPC or play a clip, the last one to start wins, and a move task whose move was taken over fails. Give the background branch tasks that do not move, such as Say or Set Value.

| Task | Parameters | Effect |
|---|---|---|
| `move_to` | `point`, `stop`, `speed`, `clip` | Walks to a point, stops `stop` metres before it. |
| `wander` | `radius`, `speed`, `clip` | Walks to a random spot around home. |
| `patrol` | `points`, `speed`, `clip` | Walks to the next point of the list on each run. |
| `follow` | `point`, `distance`, `speed`, `clip` | Stays within `distance` of a moving point. Runs until aborted, fails when the point is gone. |
| `flee` | `point`, `distance`, `speed`, `clip` | Runs straight away until it is `distance` from the point. |
| `wait` | `min`, `max` | Waits a random time, in seconds. |
| `face` | `point` | Turns towards a point. |
| `play_animation` | `clip`, `seconds`, `loop` | Plays a clip for a time. |
| `say` | `lines`, `seconds` | Speech bubble with a random line. |
| `set_value` | `key`, `op` (`set`, `add`), `value` | Writes the blackboard. |
| `run_behavior` | `tree` | Runs another tree here, with this tree's points and blackboard. No loop, 4 trees deep at most. |

| Decorator | Parameters | Effect |
|---|---|---|
| `has_target` | `invert`, `abort` | A target is perceived. |
| `blackboard` | `key`, `compare` (`eq`, `ne`, `lt`, `le`, `gt`, `ge`), `value`, `invert`, `abort` | Compares a key. |
| `time_of_day` | `from`, `to`, `invert`, `abort` | The hour is in `[from, to)`, across midnight when `from > to`. |
| `chance` | `percent` | Rolled once when the node starts. |
| `cooldown` | `seconds` | The node fails for this time after it ends. |
| `loop` | `count` (0 = forever) | Runs the node again while it succeeds. |

Observer aborts (`abort`, on conditions), checked on every tick:

- `none`: checked when the node starts only.
- `self`: the node stops (failure) when the condition turns false.
- `lower`: under a selector, the node takes over a lower-priority sibling when the condition turns from false to true (a condition that stays true does not abort again).
- `both`: `self` and `lower`.

| Service | Parameters | Effect |
|---|---|---|
| `perceive` | `radius`, `keep`, `interval` | On a composite: `target` = the nearest target within `radius`, kept up to `radius + keep`. |

## Your own nodes

Declare a node once: its fields drive the validator, the editor's Details panel and its palette. Composites, tasks, decorators and services all go through `createRegistry`.

```ts
import { createRegistry, defineTask, defineCondition, defineService, NpcBrain, parseBehaviorFile } from 'behavior-tree-editor'

const registry = createRegistry({
  tasks: {
    open_door: defineTask<{ door: string; seconds: number }>({
      label: 'Open Door',
      category: 'World',
      fields: {
        door: { kind: 'point', default: 'home' },
        seconds: { kind: 'number', min: 0.5, max: 10, default: 1.5 },
      },
      start(npc, p) {
        const door = npc.resolve(p.door)
        if (!door) return 'failure'
        npc.face(door)
        npc.play('push', false)
        npc.waitFor(p.seconds * 1000)
        game.openDoorNear(door)
        return 'running'
      },
    }),
  },
  decorators: {
    is_raining: defineCondition({ label: 'Is Raining', fields: {}, check: () => game.weather === 'rain' }),
  },
  services: {
    hunger: defineService<{ amount: number }>({
      label: 'Get Hungry',
      fields: { amount: { kind: 'number', min: 0, max: 100, default: 1 } },
      tick: (npc, p) => npc.set('hunger', (npc.get('hunger') as number) + p.amount),
    }),
  },
})

const file = parseBehaviorFile(json, registry)
const brain = new NpcBrain({ file, tree: 'villager', home, points, registry })
editor.registry = registry
```

A composite gets `run(ctx, params)` on every tick while it runs, and returns a status. `ctx.tick(i)` runs child `i` for one tick and returns its status, `ctx.stop(i)` stops it, `ctx.childCount` counts the children, `ctx.memory` is reset each time the composite starts, `ctx.random()` is the brain's random. `minChildren`, `maxChildren` and `validateChildren(children)` restrict the children. When the composite ends, the brain stops all its children. Before you leave a running child for another one, call `ctx.stop(i)` on it: otherwise it keeps its state and its move.

```ts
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
```

Observer aborts of type `lower` only work under a `selector`.

Field kinds: `number` (`min`, `max`, `integer`), `choice` (`options`), `bool`, `text` (`maxLength`), `clip` (an animation of the character), `lines`, `point`, `points`, `key` (a blackboard key, optionally of some `types`), `value` (typed by the `key` field before it), `tree`. Add `validate(params, scope)` to check fields together; return an error message or `null`.

A task:

- `start(npc, params)` returns `'success'`, `'failure'` or `'running'`.
- `update(npc, params)` runs on the next ticks while it is running. Without it, the task runs while its own move goes on or until the time given to `npc.waitFor(ms)`; it fails if another task took its move over.
- `stop(npc, params)` runs when the task ends or is aborted. The brain stops the move and plays the idle clip itself, if this task started them.
- `npc.memory` is reset on each run; `npc.store` is kept across runs (Patrol keeps its next point there).
- In a task, `npc.moving` and `npc.stopMoving()` only concern the move this task started.

The `npc` object gives `now`, `hour`, `position`, `home`, `target`, `targets`, `moving`, `random()`, `resolve(point)`, `setTarget(id)`, `moveTo(to, speed, clip?)`, `stopMoving()`, `face(to)`, `play(clip, loop?)`, `say(text, seconds?)`, `get(key)`, `set(key, value)`.

Use `npc.random()`, not `Math.random()`: pass `random` to `NpcBrain` to make runs reproducible (tests, replays).

## Navigation

NPCs walk in straight lines. To walk around obstacles, give the brain your own path finding (navmesh, grid):

```ts
new NpcBrain({ ...options, route: (from, to) => navmesh.findPath(from, to) })
```

`route` returns the waypoints, the last one being the arrival. The y of each point is used as is: give the ground height in your points or waypoints.

## Editor

A dark editor in the style of the Unreal Engine 5 behavior tree editor: a Blackboard panel, the tree graph, a Details panel, and an NPCs tab to assign trees and place points on a map. It is built with Vue and shipped as a Web Component (`defineCustomElement`): Vue and the styles are bundled in `behavior-tree-editor/editor`, the styles live in the shadow root, and the host page needs no framework.

```html
<script type="module">
  import 'behavior-tree-editor/editor'
</script>
<npc-tree-editor style="height: 680px"></npc-tree-editor>
```

```ts
const editor = document.querySelector('npc-tree-editor')!
editor.registry = registry
editor.value = file
editor.npcs = [{ id: 'guard', position: [0, 0, 0], tree: 'guard', points: { post_a: [4, 0, 2] }, color: '#3b6fd6' }]
editor.map = { image: '/map.png', bounds: [-50, -50, 50, 50], marks: [{ x: 8, z: 6, label: 'bench' }] }

editor.addEventListener('npc-change', (e) => {
  const { value, valid, error } = e.detail
  if (valid) save(value)
})
editor.addEventListener('npc-save', (e) => saveToDisk(e.detail.value))
editor.addEventListener('npcs-change', (e) => applyAssignments(e.detail.npcs))
editor.addEventListener('tree-change', (e) => console.log('open tree', e.detail.key))

setInterval(() => {
  const now = performance.now()
  editor.debug = { guard: { now, ...brain.debug(), clip: brain.state(now).clip, say: brain.state(now).say } }
}, 250)
```

Properties:

| Property | Meaning |
|---|---|
| `registry` | node types; the built-in nodes by default |
| `value` | the behavior file |
| `tree` | the open tree key |
| `npcs` | NPCs to assign: `id`, `position`, optional `group`, `color`, `tree`, `points`, `character` and `idleClip` (the clip between tasks) |
| `map` | optional map for the NPCs tab: `image` drawn over `bounds` (`[minX, minZ, maxX, maxZ]`) and `marks`; a plain grid without it |
| `assets` | URL of the characters folder; without it, the clip fields are free text |
| `loader` | optional `GLTFLoader` for compressed models |
| `debug` | live debug, by NPC id: `NpcDebug` plus `now`, `clip` and `say` |

Events, typed in `HTMLElementEventMap` once you import `behavior-tree-editor/editor`:

| Event | Detail |
|---|---|
| `npc-change` | `{ value, valid, error }` after every edit |
| `npc-save` | `{ value, npcs }` on the Save button or Ctrl+S |
| `npcs-change` | `{ npcs }` after an assignment, a point or a character change |
| `tree-change` | `{ key }` when another tree opens |

- Cards drag freely; Shift drags a card with its children. Children run left to right, in the order of their x.
- The bottom pin of a composite, dragged onto a node, makes it a child; dragged into the void, it opens the palette there. The top pin of a node, dragged onto a composite, moves the node under it.
- Space, Tab or right-click open the palette with search. Delete removes. Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) undo and redo.
- Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+D copy, cut, paste and duplicate a node with its branch, with new ids.
- A composite folds to one card. Folding is not saved in the file.
- A card the validator would refuse turns red; hover its ! for the reason.
- Live debug: pick an NPC in the Blackboard panel. Running nodes glow green, the last result of each node shows ✓ or ✗ for 2.5 s, blackboard values, target and clip are listed.
- Keyboard shortcuts work while the focus is inside the editor.

**Unsaved changes.** A click on a link of the page opens a dialog: Cancel, Quit or Save. Before leaving by code (a router, a Close button), ask the editor: `if (await editor.confirmLeave()) close()`. When the tab is closed or reloaded, browsers only allow their own message, so that one is shown.

**Fonts.** The editor uses Barlow, Barlow Condensed and JetBrains Mono (OFL). Fonts cannot be declared inside a shadow root, so load them in the page (the example does, from `example/public/fonts`); system fonts are used otherwise.

**Saving** is yours: write the file from `npc-save` or `npc-change` to disk, `localStorage` or your server. The example saves to `localStorage` and offers a download.

## Running on a server

The runtime has no DOM dependency. Tick every NPC on the server, broadcast `state()` when `tick()` returns `true`, and show it on the clients with `NpcView`. `state().move` gives the end of the current leg and the time left, so a client can interpolate between two messages.

## Limits

Up to 100 trees, 500 nodes and 16 levels per tree, 16 children per composite, 8 decorators and 4 services per node, 32 points and 32 keys per tree (`LIMITS`). An NPC has one body: two tasks that run together through a Simple Parallel share its move and clip.

## Development

```bash
npm install
npm run dev        # example page: 2 NPCs and the editor
npm test           # runtime tests, one of them in a plain Node environment
npm run typecheck  # whole project, and the runtime without DOM types
npm run build      # dist/ with types
```

## License

MIT
