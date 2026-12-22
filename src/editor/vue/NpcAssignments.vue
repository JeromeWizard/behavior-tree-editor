<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import EditorSearchSelect from './EditorSearchSelect.vue'
import CubeAvatar from './CubeAvatar.vue'
import NpcCharacter from './NpcCharacter.vue'
import { usedClips } from './clips.ts'
import { guessIdle, clipsOf, type Character } from '../../characters.ts'
import type { Registry } from '../../core/registry.ts'
import type { ModelLoader } from '../../three/index.ts'
import type { BehaviorFile, Vec3 } from '../../core/types.ts'
import { areaRadii } from './treeEdit.ts'
import type { EditorNpc } from './useBehaviorEditor.ts'

export interface EditorMap {
  image?: string
  bounds?: [number, number, number, number]
  marks?: Array<{ x: number; z: number; label?: string; color?: string }>
}

const props = defineProps<{ registry: Registry; npcs: EditorNpc[]; file: BehaviorFile; map: EditorMap | null; characters: Character[]; charactersError: string; assets: string; loader?: ModelLoader }>()
const emit = defineEmits<{
  assign: [npc: string, tree: string]
  placePoint: [npc: string, point: string, at: Vec3]
  openTree: [key: string]
  character: [npc: string, character: string | undefined, idleClip: string | undefined]
}>()

const SPANS = [20, 40, 60] as const
const picked = ref<string | null>(null)
const activePoint = ref('')
const span = ref<(typeof SPANS)[number]>(40)

const treeOptions = computed(() => [{ value: '', label: 'No tree (stands still)' }, ...Object.entries(props.file.trees).map(([key, t]) => ({ value: key, label: `${t.name} · ${key}` }))])
const groups = computed(() => {
  const out = new Map<string, EditorNpc[]>()
  for (const n of props.npcs) out.set(n.group ?? '', [...(out.get(n.group ?? '') ?? []), n])
  return [...out].map(([name, npcs]) => ({ name, npcs }))
})
const npc = computed(() => props.npcs.find((n) => n.id === picked.value) ?? null)
const assignment = computed(() => (npc.value?.tree && Object.hasOwn(props.file.trees, npc.value.tree) ? { tree: npc.value.tree, points: npc.value.points ?? {} } : null))
const tree = computed(() => (assignment.value ? props.file.trees[assignment.value.tree] : undefined))
const points = computed(() => Object.entries(assignment.value?.points ?? {}))
const radii = computed(() => [...new Set(tree.value ? areaRadii(tree.value.root) : [])])

const view = computed(() => {
  const [x, , z] = npc.value?.position ?? [0, 0, 0]
  return { x: x - span.value, z: z - span.value, size: span.value * 2 }
})
const gridLines = computed(() => {
  const step = 5
  const from = (start: number) => {
    const lines: number[] = []
    for (let v = Math.ceil(start / step) * step; v <= start + view.value.size; v += step) lines.push(v)
    return lines
  }
  return { xs: from(view.value.x), zs: from(view.value.z) }
})

watch(points, (list) => {
  if (!list.some(([k]) => k === activePoint.value)) activePoint.value = list[0]?.[0] ?? ''
})

const needed = computed(() => (assignment.value ? usedClips(props.registry, props.file.trees, assignment.value.tree) : []))

function pickCharacter(id: string): void {
  if (!npc.value) return
  const character = props.characters.find((c) => c.id === id)
  emit('character', npc.value.id, character?.id, character ? guessIdle(clipsOf(character)) : undefined)
}

function select(npcId: string): void {
  picked.value = npcId
}

function onMapClick(event: MouseEvent): void {
  const svg = event.currentTarget as SVGSVGElement
  const ctm = svg.getScreenCTM()
  if (!ctm || !npc.value || !activePoint.value) return
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
  const round = (v: number) => Math.round(v * 10) / 10
  emit('placePoint', npc.value.id, activePoint.value, [round(p.x), npc.value.position[1], round(p.y)])
}
</script>

<template>
  <div class="flex min-h-0 flex-1 gap-2">
    <section class="cc-panel-flat flex w-[360px] min-w-0 shrink-0 flex-col overflow-hidden">
      <header class="border-b-2 border-ink-600/50 px-3 py-2">
        <span class="cc-eyebrow m-0 text-mist">NPCs</span>
      </header>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2">
        <div v-for="z in groups" :key="z.name" class="flex flex-col gap-1">
          <p v-if="z.name" class="cc-eyebrow m-0 px-1 text-mist">{{ z.name }}</p>
          <div
            v-for="n in z.npcs"
            :key="n.id"
            :class="['flex items-center gap-2 rounded-xl px-2 py-1.5', picked === n.id ? 'bg-sun/15 ring-2 ring-sun/60' : 'bg-ink-950/40']"
          >
            <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="select(n.id)">
              <CubeAvatar :color="n.color ?? '#c8946a'" />
              <span class="truncate font-mono text-sm font-bold">{{ n.id }}</span>
            </button>
            <EditorSearchSelect
              class="w-40"
              :model-value="n.tree ?? ''"
              :options="treeOptions"
              :searchable="false"
              @update:model-value="(key: string) => { emit('assign', n.id, key); select(n.id) }"
            />
          </div>
        </div>
        <p v-if="npcs.length === 0" class="m-0 text-xs text-mist">No NPC yet: give the editor a list through its npcs property.</p>
      </div>
    </section>

    <section class="cc-panel-flat flex min-w-0 flex-1 flex-col overflow-hidden">
      <header class="flex flex-wrap items-center gap-2 border-b-2 border-ink-600/50 px-3 py-2">
        <span class="cc-eyebrow m-0 text-mist">Points</span>
        <template v-if="npc">
          <span class="font-mono text-xs font-bold">{{ npc.id }}</span>
          <button v-if="assignment" type="button" class="cc-btn cc-btn-sm cc-btn-ghost px-2" @click="emit('openTree', assignment.tree)">Open tree</button>
          <div class="ml-auto flex items-center gap-1 text-xs font-bold">
            <span class="text-mist">View</span>
            <button v-for="s in SPANS" :key="s" type="button" :class="['cc-btn cc-btn-sm px-2', span === s ? 'cc-btn-sun' : 'cc-btn-ghost']" @click="span = s">± {{ s }} m</button>
          </div>
        </template>
      </header>
      <p v-if="!npc" class="m-0 p-3 text-xs text-mist">Pick an NPC on the left.</p>
      <div v-else class="flex min-h-0 flex-1 gap-2 p-2">
        <p v-if="!assignment" class="m-0 flex-1 p-1 text-xs text-mist">This NPC stands still. Give it a tree to place its points.</p>
        <template v-else>
        <div class="flex w-44 shrink-0 flex-col gap-1">
          <p v-if="points.length === 0" class="m-0 text-xs text-mist">The tree "{{ tree?.name }}" uses no point of its own: only home and target.</p>
          <button
            v-for="[key, at] in points"
            :key="key"
            type="button"
            :class="['flex flex-col rounded-xl px-2 py-1.5 text-left', activePoint === key ? 'bg-pool/25 ring-2 ring-pool' : 'bg-ink-950/40']"
            @click="activePoint = key"
          >
            <span class="font-mono text-sm font-bold">{{ key }}</span>
            <span class="font-mono text-[11px] text-mist">{{ at[0] }}, {{ at[1] }}, {{ at[2] }}</span>
          </button>
          <p v-if="points.length" class="m-0 mt-1 text-xs text-mist">Click the map to put the selected point there. Without a route() hook, NPCs walk in a straight line: keep the way clear.</p>
        </div>
        <div class="relative min-h-0 min-w-0 flex-1">
          <svg
            class="absolute inset-0 h-full w-full cursor-crosshair rounded-xl bg-ink-950"
            :viewBox="`${view.x} ${view.z} ${view.size} ${view.size}`"
            preserveAspectRatio="xMidYMid meet"
            @click="onMapClick"
          >
            <image v-if="map?.image && map.bounds" :href="map.image" :x="map.bounds[0]" :y="map.bounds[1]" :width="map.bounds[2] - map.bounds[0]" :height="map.bounds[3] - map.bounds[1]" preserveAspectRatio="none" />
            <line v-for="x in gridLines.xs" :key="`x${x}`" :x1="x" :x2="x" :y1="view.z" :y2="view.z + view.size" stroke="rgb(255 255 255 / 0.06)" :stroke-width="view.size / 400" />
            <line v-for="z in gridLines.zs" :key="`z${z}`" :y1="z" :y2="z" :x1="view.x" :x2="view.x + view.size" stroke="rgb(255 255 255 / 0.06)" :stroke-width="view.size / 400" />
            <circle v-for="r in radii" :key="`r${r}`" :cx="npc.position[0]" :cy="npc.position[2]" :r="r" fill="rgb(47 122 100 / 0.15)" stroke="#2f7a64" :stroke-width="view.size / 300" />
            <circle v-for="(m, i) in map?.marks ?? []" :key="`mark${i}`" :cx="m.x" :cy="m.z" :r="view.size / 160" :fill="m.color ?? 'rgb(255 255 255 / 0.3)'">
              <title v-if="m.label">{{ m.label }}</title>
            </circle>
            <circle v-for="o in npcs.filter((x) => x.id !== npc!.id)" :key="`npc-${o.id}`" :cx="o.position[0]" :cy="o.position[2]" :r="view.size / 160" fill="#d9a35c">
              <title>{{ o.id }}</title>
            </circle>
            <line
              v-for="[key, at] in points"
              :key="`l${key}`"
              :x1="npc.position[0]"
              :y1="npc.position[2]"
              :x2="at[0]"
              :y2="at[2]"
              stroke="#5b8fd9"
              :stroke-width="view.size / 250"
              stroke-dasharray="1.5 1"
            />
            <circle :cx="npc.position[0]" :cy="npc.position[2]" :r="view.size / 70" fill="#ffcc33" stroke="#0a0e17" :stroke-width="view.size / 400" />
            <text :x="npc.position[0]" :y="npc.position[2] - view.size / 40" :font-size="view.size / 40" fill="#ffcc33" text-anchor="middle" font-weight="700">home</text>
            <g v-for="[key, at] in points" :key="`p${key}`">
              <circle :cx="at[0]" :cy="at[2]" :r="view.size / 80" :fill="activePoint === key ? '#7fb2ff' : '#2e5f9e'" stroke="#0a0e17" :stroke-width="view.size / 400" />
              <text :x="at[0]" :y="at[2] - view.size / 45" :font-size="view.size / 45" fill="#cfe0ff" text-anchor="middle" font-weight="700">{{ key }}</text>
            </g>
          </svg>
        </div>
        </template>
        <NpcCharacter
          :npc="npc"
          :characters="characters"
          :characters-error="charactersError"
          :assets="assets"
          :needed="needed"
          :loader="loader"
          @character="pickCharacter"
          @idle="(clip: string) => emit('character', npc!.id, npc!.character, clip)"
        />
      </div>
    </section>
  </div>
</template>
