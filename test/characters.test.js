import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { CUBE_CLIPS, guessIdle } from '../src/characters.ts'
import { cubeCharacter } from '../src/three/index.ts'
import { scanCharacters, writeManifest } from '../vite/scan.js'

let root

function glb(...names) {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, animations: names.map((name) => (name === null ? {} : { name })) }))
  const header = Buffer.alloc(20)
  header.write('glTF', 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(20 + json.length, 8)
  header.writeUInt32LE(json.length, 12)
  header.write('JSON', 16)
  return Buffer.concat([header, json])
}

function put(path, content) {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), content)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'characters-'))
})
afterEach(() => rmSync(root, { recursive: true }))

describe('characters folder', () => {
  test('one file is one character with the clips of the file', () => {
    put('robot.glb', glb('Idle', 'Walk', null))
    expect(scanCharacters(root)).toEqual([{ id: 'robot', files: [{ url: 'robot.glb', clips: ['Idle', 'Walk', 'animation_2'] }] }])
  })

  test('a folder is a model plus animation files, a lone clip takes the file name', () => {
    put('old guard/model.glb', glb('T-Pose'))
    put('old guard/walk.glb', glb('mixamo.com'))
    put('old guard/pack.gltf', JSON.stringify({ animations: [{ name: 'Sit' }, { name: 'Wave' }] }))
    put('old guard/readme.txt', 'x')
    expect(scanCharacters(root)).toEqual([
      { id: 'old guard', files: [{ url: 'old%20guard/model.glb', clips: ['T-Pose'] }, { url: 'old%20guard/pack.gltf', clips: ['Sit', 'Wave'] }, { url: 'old%20guard/walk.glb', clips: ['walk'] }] },
    ])
  })

  test('an unclear or broken character says why and does not hide the others', () => {
    put('a/one.glb', glb())
    put('a/two.glb', glb())
    put('b.glb', 'not a model')
    put('c.glb', glb('idle').subarray(0, 30))
    put('d.glb', glb('idle'))
    mkdirSync(join(root, 'empty'))
    const [a, b, c, d] = scanCharacters(root)
    expect(a.problem).toMatch(/model\.glb.*one\.glb, two\.glb/)
    expect(b.problem).toMatch(/b\.glb: not a GLB/)
    expect(c.problem).toMatch(/cut short/)
    expect(d).toEqual({ id: 'd', files: [{ url: 'd.glb', clips: ['idle'] }] })
  })

  test('creates the folder and its characters.json, which is not a character', () => {
    const folder = join(root, 'new')
    writeManifest(folder)
    writeManifest(folder)
    expect(JSON.parse(readFileSync(join(folder, 'characters.json'), 'utf8'))).toEqual({ version: 1, characters: [] })
  })

  test('the idle clip is found whatever its case, else the first clip', () => {
    expect(guessIdle(['Walk', 'Idle_01'])).toBe('Idle_01')
    expect(guessIdle(['Dance'])).toBe('Dance')
    expect(guessIdle([])).toBe('idle')
  })

  test('the cube character has its clips and every track finds its part', () => {
    const { object, clips } = cubeCharacter()
    expect(clips.map((c) => c.name)).toEqual([...CUBE_CLIPS])
    for (const clip of clips) for (const track of clip.tracks) expect(object.getObjectByName(track.name.split('.')[0])).toBeTruthy()
  })
})
