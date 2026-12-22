import { computed, ref, shallowRef, type Ref } from 'vue'
import type { Registry } from '../../core/registry.ts'
import { parseBehaviorFile } from '../../core/validate.ts'
import type { BehaviorFile, BehaviorTree, BtNode, Vec3 } from '../../core/types.ts'
import { KEY_PATTERN, MAX_NAME, MAX_TREES } from './spec.ts'
import { createNode } from './treeEdit.ts'

const HISTORY_LIMIT = 100

export type Selection = { node: string; part: 'node' } | { node: string; part: 'decorator' | 'service'; index: number } | null

export interface EditorNpc {
  id: string
  position: Vec3
  group?: string
  color?: string
  tree?: string
  points?: Record<string, Vec3>
  character?: string
  idleClip?: string
}

interface State {
  file: BehaviorFile
  npcs: EditorNpc[]
}

const EMPTY: BehaviorFile = { version: 1, trees: {} }

function withoutProxies<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function completeNode(node: BtNode): BtNode {
  const complete = { ...node, decorators: node.decorators ?? [] }
  return node.children ? { ...complete, services: node.services ?? [], children: node.children.map(completeNode) } : complete
}

function completeFile(file: BehaviorFile): BehaviorFile {
  return { ...file, trees: Object.fromEntries(Object.entries(file.trees).map(([key, t]) => [key, { ...t, points: t.points ?? [], keys: t.keys ?? [], root: completeNode(t.root) }])) }
}

export function useBehaviorEditor(registry: Ref<Registry>, onChange: (state: State, reason: 'file' | 'npcs') => void) {
  const state = shallowRef<State>({ file: EMPTY, npcs: [] })
  const saved = ref(JSON.stringify(EMPTY))
  const savedNpcs = ref('[]')
  const treeKey = ref('')
  const selection = ref<Selection>(null)
  const status = ref<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const undoStack: State[] = []
  const redoStack: State[] = []
  const historySize = ref(0)

  const file = computed(() => state.value.file)
  const npcs = computed(() => state.value.npcs)
  const dirty = computed(() => JSON.stringify(file.value) !== saved.value || JSON.stringify(npcs.value) !== savedNpcs.value)
  const tree = computed<BehaviorTree | null>(() => (Object.hasOwn(file.value.trees, treeKey.value) ? file.value.trees[treeKey.value]! : null))
  const treeKeys = computed(() => Object.keys(file.value.trees).sort())
  const validation = computed(() => {
    try {
      parseBehaviorFile(JSON.parse(JSON.stringify(file.value)), registry.value)
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  })
  const canUndo = computed(() => historySize.value >= 0 && undoStack.length > 0)
  const canRedo = computed(() => historySize.value >= 0 && redoStack.length > 0)

  function replace(next: State): void {
    const before = state.value
    state.value = next
    historySize.value++
    if (next.file !== before.file) onChange(next, 'file')
    if (next.npcs !== before.npcs) onChange(next, 'npcs')
  }

  function commit(next: State): void {
    undoStack.push(state.value)
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift()
    redoStack.length = 0
    const { file, npcs } = state.value
    replace({ file: next.file === file ? file : withoutProxies(next.file), npcs: next.npcs === npcs ? npcs : withoutProxies(next.npcs) })
  }

  function step(from: State[], to: State[]): void {
    const previous = from.pop()
    if (!previous) return
    to.push(state.value)
    replace(previous)
    if (!tree.value) treeKey.value = treeKeys.value[0] ?? ''
    selection.value = null
  }

  const undo = () => step(undoStack, redoStack)
  const redo = () => step(redoStack, undoStack)

  function setFile(next: BehaviorFile): void {
    commit({ ...state.value, file: next })
  }

  function setTree(next: BehaviorTree): void {
    setFile({ ...file.value, trees: { ...file.value.trees, [treeKey.value]: next } })
  }

  function load(source: BehaviorFile): void {
    const next = completeFile(source)
    if (historySize.value > 0 && JSON.stringify(next) === JSON.stringify(file.value)) return
    state.value = { ...state.value, file: next }
    saved.value = JSON.stringify(next)
    undoStack.length = 0
    redoStack.length = 0
    historySize.value++
    if (!tree.value) treeKey.value = treeKeys.value[0] ?? ''
    selection.value = null
  }

  function loadNpcs(next: EditorNpc[]): void {
    if (JSON.stringify(next) === JSON.stringify(npcs.value)) return
    state.value = { ...state.value, npcs: next }
    savedNpcs.value = JSON.stringify(next)
  }

  function markSaved(): void {
    saved.value = JSON.stringify(file.value)
    savedNpcs.value = JSON.stringify(npcs.value)
  }

  function freeKey(base: string): string {
    if (!Object.hasOwn(file.value.trees, base)) return base
    for (let n = 2; ; n++) if (!Object.hasOwn(file.value.trees, `${base}_${n}`)) return `${base}_${n}`
  }

  function addTree(key: string, name: string): string | null {
    if (!KEY_PATTERN.test(key) || key === '__proto__') return 'Key: lowercase letters, digits and _'
    if (Object.hasOwn(file.value.trees, key)) return `A tree "${key}" already exists`
    if (treeKeys.value.length >= MAX_TREES) return `At most ${MAX_TREES} trees`
    const draft: BehaviorTree = { name: name || key, points: [], keys: [], root: { id: 'root', type: 'selector', decorators: [] } }
    draft.root = createNode(registry.value, draft, 'selector', 'root')
    setFile({ ...file.value, trees: { ...file.value.trees, [key]: draft } })
    treeKey.value = key
    selection.value = { node: 'root', part: 'node' }
    return null
  }

  function duplicateTree(): void {
    if (!tree.value) return
    const key = freeKey(`${treeKey.value}_copy`)
    setFile({ ...file.value, trees: { ...file.value.trees, [key]: { ...structuredClone(tree.value), name: `${tree.value.name} copy`.slice(0, MAX_NAME) } } })
    treeKey.value = key
  }

  function deleteTree(): string | null {
    const users = npcs.value.filter((n) => n.tree === treeKey.value)
    if (users.length > 0) return `Still used by ${users.map((n) => n.id).join(', ')}`
    const trees = { ...file.value.trees }
    delete trees[treeKey.value]
    setFile({ ...file.value, trees })
    treeKey.value = Object.keys(trees).sort()[0] ?? ''
    selection.value = null
    return null
  }

  function assign(npcId: string, key: string): void {
    const def = Object.hasOwn(file.value.trees, key) ? file.value.trees[key] : undefined
    commit({
      ...state.value,
      npcs: npcs.value.map((n) => {
        if (n.id !== npcId) return n
        if (!def) return { ...n, tree: undefined, points: undefined }
        const points = Object.fromEntries(def.points.map((p) => [p, n.points?.[p] ?? ([...n.position] as Vec3)]))
        return { ...n, tree: key, points }
      }),
    })
  }

  function setCharacter(npcId: string, character: string | undefined, idleClip: string | undefined): void {
    commit({ ...state.value, npcs: npcs.value.map((n) => (n.id === npcId ? { ...n, character, idleClip } : n)) })
  }

  function placePoint(npcId: string, point: string, at: Vec3): void {
    commit({ ...state.value, npcs: npcs.value.map((n) => (n.id === npcId ? { ...n, points: { ...n.points, [point]: at } } : n)) })
  }

  function syncPoints(key: string, next: BehaviorTree, renamed?: { from: string; to: string }): void {
    const updated = npcs.value.map((n) => {
      if (n.tree !== key) return n
      const old = n.points ?? {}
      const points = Object.fromEntries(
        next.points.map((p) => {
          const source = renamed && p === renamed.to ? old[renamed.from] : old[p]
          return [p, source ?? ([...n.position] as Vec3)]
        }),
      )
      return { ...n, points }
    })
    commit({ file: { ...file.value, trees: { ...file.value.trees, [key]: next } }, npcs: updated })
  }

  return {
    file,
    npcs,
    tree,
    treeKey,
    treeKeys,
    selection,
    status,
    dirty,
    validation,
    canUndo,
    canRedo,
    load,
    loadNpcs,
    markSaved,
    undo,
    redo,
    setTree,
    addTree,
    duplicateTree,
    deleteTree,
    assign,
    setCharacter,
    placePoint,
    syncPoints,
  }
}
