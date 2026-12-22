import { mkdirSync, writeFileSync } from 'node:fs'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { cubeCharacter } from '../src/three/character.ts'

globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}

const folder = new URL('../example/public/behavior-tree-editor/robot/', import.meta.url)
const { object, clips } = cubeCharacter('#7f93a8')
const pick = (...names) => clips.filter((clip) => names.includes(clip.name))

mkdirSync(folder, { recursive: true })
for (const [file, animations] of Object.entries({ model: pick('idle', 'walk', 'run'), wave: pick('wave'), sit: pick('sit'), look: pick('look') })) {
  writeFileSync(new URL(`${file}.glb`, folder), Buffer.from(await new GLTFExporter().parseAsync(object, { binary: true, animations })))
}
