import { AmbientLight, Box3, DirectionalLight, GridHelper, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Object3D } from 'three'
import { cubeCharacter, loadCharacter, NpcView, type CharacterModel, type ModelLoader } from '../../three/index.ts'
import type { Character } from '../../characters.ts'

export interface Preview {
  show(character: Character | null, color: string, loader?: ModelLoader): Promise<void>
  play(clip: string): void
  dispose(): void
}

function release(object: Object3D): void {
  object.traverse((part) => {
    if (!(part instanceof Mesh)) return
    part.geometry.dispose()
    for (const material of [part.material].flat()) {
      for (const value of Object.values(material)) if (value && typeof value === 'object' && 'isTexture' in value) (value as unknown as { dispose(): void }).dispose()
      material.dispose()
    }
  })
}

export function createPreview(canvas: HTMLCanvasElement): Preview {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  const scene = new Scene()
  const camera = new PerspectiveCamera(35, canvas.clientWidth / canvas.clientHeight, 0.01, 1000)
  const sun = new DirectionalLight('#ffffff', 2.2)
  sun.position.set(2, 4, 3)
  const grid = new GridHelper(10, 10, '#3a3f4b', '#252a35')
  scene.add(new AmbientLight('#ffffff', 1.4), sun, grid)
  let last = performance.now()
  let model: CharacterModel | null = null
  let view: NpcView | null = null
  let request = 0
  let clip = ''
  let clipSeq = 0

  function clear(): void {
    if (!model) return
    scene.remove(model.object)
    release(model.object)
    model = null
    view = null
  }

  function frame(object: Object3D): void {
    const bounds = new Box3().setFromObject(object, true)
    const size = bounds.getSize(new Vector3())
    const center = bounds.getCenter(new Vector3())
    const reach = Math.max(size.x, size.y, size.z, 0.01)
    camera.position.set(center.x + reach * 0.9, center.y + reach * 0.45, center.z + reach * 1.9)
    camera.near = reach / 100
    camera.far = reach * 100
    camera.updateProjectionMatrix()
    camera.lookAt(center)
    grid.scale.setScalar(reach / 2)
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now()
    const delta = Math.min(0.1, (now - last) / 1000)
    last = now
    view?.update({ x: 0, y: 0, z: 0, ry: 0, clip, clipLoop: true, clipSeq, move: null, say: null }, delta)
    renderer.render(scene, camera)
  })

  return {
    async show(character, color, loader) {
      const mine = ++request
      clear()
      const next = character ? await loadCharacter(character, loader) : cubeCharacter(color)
      if (mine !== request) {
        release(next.object)
        return
      }
      model = next
      view = new NpcView(next.object, { mixer: next.mixer, clips: next.clips })
      scene.add(next.object)
      frame(next.object)
    },
    play(name) {
      clip = name
      clipSeq++
    },
    dispose() {
      request++
      renderer.setAnimationLoop(null)
      clear()
      grid.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
