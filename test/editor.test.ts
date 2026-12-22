import { describe, expect, test } from 'vitest'
import { reactive, ref } from 'vue'
import trees from '../example/trees.json'
import { builtins, parseBehaviorFile, type BehaviorFile } from '../src/index.ts'
import type { Character } from '../src/characters.ts'
import { npcClips, usedClips } from '../src/editor/vue/clips.ts'
import { addChild, nodeProblems } from '../src/editor/vue/treeEdit.ts'
import { useBehaviorEditor } from '../src/editor/vue/useBehaviorEditor.ts'

const open = () => useBehaviorEditor(ref(builtins), () => {})
const raw = trees as unknown as BehaviorFile

describe('editor state', () => {
  test('a raw file with the optional lists left out opens like a parsed one', () => {
    const editor = open()
    editor.load(raw)
    expect(editor.dirty.value).toBe(false)
    expect(nodeProblems(builtins, editor.tree.value!, editor.file.value.trees).size).toBe(0)
    expect(parseBehaviorFile(structuredClone(editor.file.value))).toEqual(parseBehaviorFile(structuredClone(raw)))
  })

  test('a position that comes from a Vue ref leaves the file cloneable', () => {
    const changes: BehaviorFile[] = []
    const editor = useBehaviorEditor(ref(builtins), (state) => changes.push(structuredClone(state.file)))
    editor.load(raw)
    editor.setTree(addChild(builtins, editor.tree.value!, 'root', 'wait', reactive([10, 20]) as [number, number]).tree)
    expect(changes[0]!.trees.guard!.root.children!.find((c) => c.type === 'wait')?.pos).toEqual([10, 20])
  })

  test('a new point tells the page about the tree and about the NPCs', () => {
    const reasons: string[] = []
    const editor = useBehaviorEditor(ref(builtins), (_, reason) => reasons.push(reason))
    editor.load(raw)
    editor.loadNpcs([{ id: 'guard', position: [1, 0, 2], tree: 'guard', points: {} }])
    editor.syncPoints('guard', { ...editor.tree.value!, points: ['door'] })
    expect(reasons).toEqual(['file', 'npcs'])
    expect(editor.npcs.value[0]!.points).toEqual({ door: [1, 0, 2] })
    editor.undo()
    expect(reasons).toEqual(['file', 'npcs', 'file', 'npcs'])
    expect(editor.npcs.value[0]!.points).toEqual({})
  })

  test('an NPC edit is unsaved until saved, and a list echoed by the page keeps it unsaved', () => {
    const editor = open()
    editor.load(raw)
    editor.loadNpcs([{ id: 'guard', position: [0, 0, 0] }])
    expect(editor.dirty.value).toBe(false)
    editor.setCharacter('guard', 'robot', 'Idle')
    expect(editor.dirty.value).toBe(true)
    editor.loadNpcs(structuredClone(editor.npcs.value))
    editor.load(structuredClone(editor.file.value))
    expect(editor.dirty.value).toBe(true)
    expect(editor.canUndo.value).toBe(true)
    editor.markSaved()
    expect(editor.dirty.value).toBe(false)
  })

  test('clips come from the character of the NPC, and a tree lists the clips it plays, sub-trees included', () => {
    const robot: Character = { id: 'robot', files: [{ url: 'model.glb', clips: ['Idle'] }, { url: 'walk.glb', clips: ['walk'] }] }
    expect(npcClips({ id: 'a', position: [0, 0, 0], character: 'robot' }, [robot])).toEqual(['Idle', 'walk'])
    expect(npcClips({ id: 'a', position: [0, 0, 0], character: 'gone' }, [robot])).toEqual([])
    const node = (id: string, type: string, extra = {}) => ({ id, type, decorators: [], ...extra })
    const tree = (root: ReturnType<typeof node>) => ({ name: 'T', points: [], keys: [], root })
    const all = { main: tree(node('r', 'run_behavior', { tree: 'sub' })), sub: tree(node('s', 'sequence', { children: [node('p', 'play_animation', { clip: 'dance' }), node('l', 'run_behavior', { tree: 'main' })] })) }
    expect(usedClips(builtins, all, 'main')).toEqual(['dance'])
  })
})
