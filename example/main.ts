import * as THREE from 'three'
import { NpcBrain, parseBehaviorFile, type BehaviorFile, type Target, type Vec3 } from '../src/index.ts'
import { NpcView } from '../src/three/index.ts'
import { type DebugEntry, type EditorNpc } from '../src/editor/index.ts'
import defaultTrees from './trees.json'

const STORAGE_KEY = 'behavior-tree-editor-example'

interface Npc {
  name: string
  tree: string
  home: Vec3
  points: Record<string, Vec3>
  color: number
  brain?: NpcBrain
  view?: NpcView
  bubble?: HTMLDivElement
}

const npcs: Npc[] = [
  { name: 'guard', tree: 'guard', home: [-4, 0, -2], points: { post_a: [-8, 0, -6], post_b: [0, 0, -7], post_c: [-3, 0, 2] }, color: 0x3b6fd6 },
  { name: 'stroller', tree: 'stroller', home: [5, 0, 2], points: { bench: [8, 0, 6] }, color: 0x2f9e6e },
]

document.body.classList.toggle('editor-only', location.hash === '#editor')
const host = document.querySelector<HTMLDivElement>('#scene')!
const renderer = new THREE.WebGLRenderer({ antialias: true })
host.append(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x1b2230)
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200)
camera.position.set(0, 14, 16)
camera.lookAt(0, 0, 0)
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.2))
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ color: 0x3c5a3a }))
ground.rotation.x = -Math.PI / 2
scene.add(ground, new THREE.GridHelper(40, 40, 0x557755, 0x4a664a))

const bench = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 0.6), new THREE.MeshLambertMaterial({ color: 0x8b5a2b }))
bench.position.set(8, 0.2, 6.6)
scene.add(bench)
for (const [x, , z] of Object.values(npcs[0]!.points)) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2), new THREE.MeshLambertMaterial({ color: 0xaaaaaa }))
  post.position.set(x, 0.6, z)
  scene.add(post)
}

const player = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 12), new THREE.MeshLambertMaterial({ color: 0xf0a030 }))
player.position.set(10, 0.6, -8)
scene.add(player)
const playerGoal = player.position.clone()

function figure(color: number): { object: THREE.Group; mixer: THREE.AnimationMixer; clips: THREE.AnimationClip[] } {
  const material = new THREE.MeshLambertMaterial({ color })
  const object = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.7, 4, 12), material)
  body.name = 'body'
  body.position.y = 0.75
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshLambertMaterial({ color: 0xf2d0b0 }))
  head.name = 'head'
  head.position.y = 0.75
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.12), material)
  nose.position.set(0, 0, 0.22)
  head.add(nose)
  body.add(head)
  const arm = (name: string, x: number) => {
    const pivot = new THREE.Group()
    pivot.name = name
    pivot.position.set(x, 0.3, 0)
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.45, 4, 8), material)
    mesh.position.y = -0.3
    pivot.add(mesh)
    body.add(pivot)
  }
  arm('armL', 0.4)
  arm('armR', -0.4)
  object.add(body)
  const q = (x: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0, z)).toArray()
  const swing = (name: string, period: number, angle: number, bob: number) =>
    new THREE.AnimationClip(name, period, [
      new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, period / 2, period], [...q(angle, 0), ...q(-angle, 0), ...q(angle, 0)]),
      new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, period / 2, period], [...q(-angle, 0), ...q(angle, 0), ...q(-angle, 0)]),
      new THREE.VectorKeyframeTrack('body.position', [0, period / 4, period / 2, (3 * period) / 4, period], [0, 0.75, 0, 0, 0.75 + bob, 0, 0, 0.75, 0, 0, 0.75 + bob, 0, 0, 0.75, 0]),
    ])
  const clips = [
    new THREE.AnimationClip('idle', 2, [new THREE.VectorKeyframeTrack('body.position', [0, 1, 2], [0, 0.75, 0, 0, 0.78, 0, 0, 0.75, 0])]),
    swing('walk', 0.8, 0.6, 0.05),
    swing('run', 0.5, 1.1, 0.12),
    new THREE.AnimationClip('wave', 1.2, [new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, 0.3, 0.6, 0.9, 1.2], [...q(0, 0), ...q(0, -2.6), ...q(0, -2.2), ...q(0, -2.6), ...q(0, 0)])]),
    new THREE.AnimationClip('sit', 1, [new THREE.VectorKeyframeTrack('body.position', [0, 1], [0, 0.45, 0, 0, 0.45, 0]), new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, 1], [...q(-0.6, 0), ...q(-0.6, 0)]), new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, 1], [...q(-0.6, 0), ...q(-0.6, 0)])]),
    new THREE.AnimationClip('look', 2, [new THREE.QuaternionKeyframeTrack('head.quaternion', [0, 0.5, 1.5, 2], [...new THREE.Quaternion().toArray(), ...new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.9, 0)).toArray(), ...new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.9, 0)).toArray(), ...new THREE.Quaternion().toArray()])]),
  ]
  return { object, mixer: new THREE.AnimationMixer(object), clips }
}

for (const npc of npcs) {
  const { object, mixer, clips } = figure(npc.color)
  object.name = npc.name
  scene.add(object)
  npc.view = new NpcView(object, { mixer, clips })
  npc.bubble = document.createElement('div')
  npc.bubble.className = 'bubble'
  npc.bubble.hidden = true
  host.append(npc.bubble)
}

function build(file: BehaviorFile): void {
  for (const npc of npcs) npc.brain = new NpcBrain({ file, tree: npc.tree, home: npc.home, points: npc.points })
}

function load(): BehaviorFile {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved) {
    try {
      return parseBehaviorFile(JSON.parse(saved))
    } catch (error) {
      console.warn('Saved trees refused, back to the defaults:', error)
    }
  }
  return parseBehaviorFile(defaultTrees)
}

const editor = document.querySelector('npc-tree-editor')!
let file = load()
editor.value = file
build(file)

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`
editor.npcs = npcs.map((n): EditorNpc => ({ id: n.name, position: n.home, color: hex(n.color), tree: n.tree, points: n.points }))
editor.map = { marks: [{ x: 8, z: 6.6, label: 'bench', color: '#8b5a2b' }] }

editor.addEventListener('npcs-change', (e) => {
  for (const edited of e.detail.npcs) {
    const npc = npcs.find((n) => n.name === edited.id)
    if (!npc || !edited.tree) continue
    npc.tree = edited.tree
    npc.points = edited.points ?? {}
  }
  build(file)
})

editor.addEventListener('npc-change', (e) => {
  const { value, valid } = e.detail
  if (!valid) return
  try {
    file = parseBehaviorFile(value)
    build(file)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch (error) {
    console.warn(error)
  }
})

document.querySelector('#download')!.addEventListener('click', () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(editor.value, null, 2)], { type: 'application/json' }))
  link.download = 'npc-behavior.json'
  link.click()
  URL.revokeObjectURL(link.href)
})

document.querySelector('#reset')!.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY)
  file = parseBehaviorFile(defaultTrees)
  editor.value = file
  build(file)
})

setInterval(() => {
  const now = performance.now()
  editor.debug = Object.fromEntries(
    npcs.map((n): [string, DebugEntry] => {
      const state = n.brain!.state(now)
      return [n.name, { now, ...n.brain!.debug(), clip: state.clip, say: state.say }]
    }),
  )
}, 250)

const raycaster = new THREE.Raycaster()
renderer.domElement.addEventListener('pointerdown', (e) => {
  const rect = renderer.domElement.getBoundingClientRect()
  raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera)
  const hit = raycaster.intersectObject(ground)[0]
  if (hit) playerGoal.set(hit.point.x, 0.6, hit.point.z)
})

function resize(): void {
  renderer.setSize(host.clientWidth, host.clientHeight, false)
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  camera.aspect = host.clientWidth / host.clientHeight
  camera.updateProjectionMatrix()
}
new ResizeObserver(resize).observe(host)

const head = new THREE.Vector3()
let last = performance.now()
renderer.setAnimationLoop(() => {
  const now = performance.now()
  const delta = Math.min(0.1, (now - last) / 1000)
  last = now
  const toGoal = playerGoal.clone().sub(player.position)
  player.position.add(toGoal.clampLength(0, 4 * delta))
  const targets: Target[] = [{ id: 'player', x: player.position.x, y: 0, z: player.position.z }]
  for (const npc of npcs) {
    const brain = npc.brain!
    brain.tick({ now, hour: new Date().getHours(), targets })
    const state = brain.state(now)
    npc.view!.update(state, delta)
    const bubble = npc.bubble!
    bubble.hidden = state.say === null
    if (state.say !== null) {
      head.set(state.x, 2.1, state.z).project(camera)
      bubble.textContent = state.say
      bubble.style.left = `${((head.x + 1) / 2) * host.clientWidth}px`
      bubble.style.top = `${((1 - head.y) / 2) * host.clientHeight}px`
    }
  }
  renderer.render(scene, camera)
})
