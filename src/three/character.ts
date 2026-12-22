import { AnimationClip, AnimationMixer, BoxGeometry, Color, Euler, Group, Mesh, MeshLambertMaterial, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack, type ColorRepresentation, type KeyframeTrack, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { CUBE_CLIPS, type Character } from '../characters.ts'

export interface CharacterModel {
  object: Object3D
  mixer: AnimationMixer
  clips: AnimationClip[]
}

export interface ModelLoader {
  loadAsync(url: string): Promise<{ scene: Object3D; animations: AnimationClip[] }>
}

export async function loadCharacter(character: Character, loader: ModelLoader = new GLTFLoader()): Promise<CharacterModel> {
  if (character.problem || character.files.length === 0) throw new Error(`${character.id}: ${character.problem ?? 'no model file'}`)
  const loaded = await Promise.all(character.files.map((file) => loader.loadAsync(file.url)))
  const clips = loaded.map(({ animations }, i) =>
    animations.map((animation, index) => {
      const clip = animation.clone()
      clip.name = character.files[i]!.clips[index] ?? animation.name
      return clip
    }),
  )
  const [model = [], ...added] = clips
  const object = loaded[0]!.scene
  return { object, mixer: new AnimationMixer(object), clips: [...added.flat(), ...model] }
}

const HIP = 0.8
const REST = new Quaternion().toArray()
const turn = (x: number, y = 0, z = 0): number[] => new Quaternion().setFromEuler(new Euler(x, y, z)).toArray()

function box(size: [number, number, number], at: [number, number, number], material: MeshLambertMaterial): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material)
  mesh.position.set(...at)
  return mesh
}

function joint(name: string, at: [number, number, number], ...children: Object3D[]): Group {
  const group = new Group()
  group.name = name
  group.position.set(...at)
  group.add(...children)
  return group
}

const rotate = (part: string, times: number[], ...poses: number[][]): KeyframeTrack => new QuaternionKeyframeTrack(`${part}.quaternion`, times, poses.flat())
const height = (times: number[], ...ys: number[]): KeyframeTrack => new VectorKeyframeTrack('body.position', times, ys.flatMap((y) => [0, y, 0]))

function stride(name: string, period: number, angle: number, bob: number): AnimationClip {
  const times = [0, period / 2, period]
  const swing = (part: string, sign: number) => rotate(part, times, turn(sign * angle), turn(-sign * angle), turn(sign * angle))
  return new AnimationClip(name, period, [
    swing('armL', 1),
    swing('armR', -1),
    swing('legL', -1),
    swing('legR', 1),
    height([0, period / 4, period / 2, (3 * period) / 4, period], HIP, HIP + bob, HIP, HIP + bob, HIP),
  ])
}

const CLIPS: Record<(typeof CUBE_CLIPS)[number], () => AnimationClip> = {
  idle: () => new AnimationClip('idle', 2, [height([0, 1, 2], HIP, HIP + 0.02, HIP)]),
  walk: () => stride('walk', 0.8, 0.6, 0.03),
  run: () => stride('run', 0.5, 1, 0.09),
  wave: () => new AnimationClip('wave', 1.2, [rotate('armR', [0, 0.3, 0.6, 0.9, 1.2], REST, turn(0, 0, -2.7), turn(0, 0, -2.2), turn(0, 0, -2.7), REST)]),
  sit: () => new AnimationClip('sit', 1, [height([0, 1], 0.45, 0.45), ...['legL', 'legR'].map((leg) => rotate(leg, [0, 1], turn(-1.5), turn(-1.5)))]),
  look: () => new AnimationClip('look', 2, [rotate('head', [0, 0.5, 1.5, 2], REST, turn(0, 0.9), turn(0, -0.9), REST)]),
}

export function cubeCharacter(color: ColorRepresentation = '#c8946a'): CharacterModel {
  const shirt = new MeshLambertMaterial({ color })
  const trousers = new MeshLambertMaterial({ color: new Color(color).multiplyScalar(0.45) })
  const skin = new MeshLambertMaterial({ color: '#f2d0b0' })
  const eyes = new MeshLambertMaterial({ color: '#22252d' })
  const object = new Group()
  object.add(
    joint(
      'body',
      [0, HIP, 0],
      box([0.46, 0.56, 0.26], [0, 0.28, 0], shirt),
      joint('head', [0, 0.58, 0], box([0.36, 0.36, 0.36], [0, 0.19, 0], skin), box([0.05, 0.07, 0.02], [0.08, 0.21, 0.185], eyes), box([0.05, 0.07, 0.02], [-0.08, 0.21, 0.185], eyes)),
      joint('armL', [0.31, 0.52, 0], box([0.15, 0.4, 0.18], [0, -0.18, 0], shirt), box([0.15, 0.14, 0.18], [0, -0.45, 0], skin)),
      joint('armR', [-0.31, 0.52, 0], box([0.15, 0.4, 0.18], [0, -0.18, 0], shirt), box([0.15, 0.14, 0.18], [0, -0.45, 0], skin)),
      joint('legL', [0.12, 0, 0], box([0.2, 0.8, 0.22], [0, -0.4, 0], trousers)),
      joint('legR', [-0.12, 0, 0], box([0.2, 0.8, 0.22], [0, -0.4, 0], trousers)),
    ),
  )
  return { object, mixer: new AnimationMixer(object), clips: CUBE_CLIPS.map((name) => CLIPS[name]()) }
}
