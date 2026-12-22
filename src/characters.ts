export interface CharacterFile {
  url: string
  clips: string[]
}

export interface Character {
  id: string
  files: CharacterFile[]
  problem?: string
}

export async function loadCharacters(folder: string): Promise<Character[]> {
  const manifest = new URL('characters.json', new URL(folder.endsWith('/') ? folder : `${folder}/`, document.baseURI))
  const response = await fetch(manifest, { cache: 'no-cache' })
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
    throw new Error(`No characters.json in ${folder}: add the behavior-tree-editor/vite plugin to your Vite config`)
  }
  const { characters } = (await response.json()) as { characters: Character[] }
  return characters.map((c) => ({ ...c, files: c.files.map((f) => ({ ...f, url: new URL(f.url, manifest).href })) }))
}

export function clipsOf(character: Character): string[] {
  return [...new Set(character.files.flatMap((f) => f.clips))]
}

export const CUBE_CLIPS = ['idle', 'walk', 'run', 'wave', 'sit', 'look'] as const

export function guessIdle(clips: readonly string[]): string {
  return clips.find((c) => c === 'idle') ?? clips.find((c) => /idle/i.test(c)) ?? clips[0] ?? 'idle'
}
