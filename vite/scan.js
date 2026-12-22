import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export const MANIFEST = 'characters.json'
const MODEL = /\.(glb|gltf)$/i
const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a

function readGltfJson(file) {
  if (/\.gltf$/i.test(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const handle = openSync(file, 'r')
  try {
    const header = Buffer.alloc(20)
    if (readSync(handle, header, 0, 20, 0) < 20 || header.readUInt32LE(0) !== GLB_MAGIC || header.readUInt32LE(16) !== JSON_CHUNK) throw new Error('not a GLB 2.0 file')
    const json = Buffer.alloc(header.readUInt32LE(12))
    if (readSync(handle, json, 0, json.length, 20) < json.length) throw new Error('the file is cut short')
    return JSON.parse(json.toString('utf8'))
  } finally {
    closeSync(handle)
  }
}

const stem = (name) => name.replace(MODEL, '')
const visible = (directory) => readdirSync(directory, { withFileTypes: true }).filter((entry) => !entry.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
const isModel = (entry) => entry.isFile() && MODEL.test(entry.name)

export function readClips(file, isAnimationFile = false) {
  const names = (readGltfJson(file).animations ?? []).map((animation, index) => animation.name || `animation_${index}`)
  return isAnimationFile && names.length === 1 ? [stem(basename(file))] : names
}

function readCharacter(root, id, folder, names) {
  const main = names.length === 1 ? names[0] : (names.find((name) => stem(name).toLowerCase() === 'model') ?? names.find((name) => stem(name) === id))
  if (!main) return { id, files: [], problem: `Name the character file model.glb (found ${names.join(', ')})` }
  const files = []
  for (const name of [main, ...names.filter((other) => other !== main)]) {
    try {
      files.push({ url: [...folder, name].map(encodeURIComponent).join('/'), clips: readClips(join(root, ...folder, name), name !== main) })
    } catch (error) {
      return { id, files: [], problem: `${name}: ${error.message}` }
    }
  }
  return { id, files }
}

export function scanCharacters(root) {
  const entries = visible(root)
  const single = entries.filter(isModel).map((entry) => readCharacter(root, stem(entry.name), [], [entry.name]))
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ id: entry.name, names: visible(join(root, entry.name)).filter(isModel).map((file) => file.name) }))
    .filter(({ names }) => names.length > 0)
    .map(({ id, names }) => readCharacter(root, id, [id], names))
  const taken = new Set(folders.map((character) => character.id))
  return [...folders, ...single.filter((character) => !taken.has(character.id))].sort((a, b) => a.id.localeCompare(b.id))
}

export function writeManifest(root) {
  mkdirSync(root, { recursive: true })
  const file = join(root, MANIFEST)
  const text = `${JSON.stringify({ version: 1, characters: scanCharacters(root) }, null, 2)}\n`
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
}
