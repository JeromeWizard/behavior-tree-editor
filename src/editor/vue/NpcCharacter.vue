<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { guessIdle, type Character } from '../../characters.ts'
import type { ModelLoader } from '../../three/index.ts'
import type { Preview } from './preview.ts'
import { npcClips } from './clips.ts'
import type { EditorNpc } from './useBehaviorEditor.ts'

const props = defineProps<{ npc: EditorNpc; characters: Character[]; charactersError: string; assets: string; needed: string[]; loader?: ModelLoader }>()
const emit = defineEmits<{ character: [id: string]; idle: [clip: string] }>()

const canvas = ref<HTMLCanvasElement | null>(null)
const playing = ref('')
const error = ref('')
let preview: Preview | null = null
let closed = false

const character = computed(() => props.characters.find((c) => c.id === props.npc.character) ?? null)
const clips = computed(() => npcClips(props.npc, props.characters))
const idle = computed(() => props.npc.idleClip ?? 'idle')
const missing = computed(() => (props.assets ? [...new Set([idle.value, ...props.needed])].filter((c) => !clips.value.includes(c)) : []))
const lost = computed(() => !!props.npc.character && !character.value)
const shown = computed(() => JSON.stringify([props.npc.id, props.npc.character, props.npc.color, character.value]))

function play(clip: string): void {
  playing.value = clip
  preview?.play(clip)
}

async function show(): Promise<void> {
  if (!preview) return
  const current = shown.value
  error.value = lost.value && props.charactersError === '' ? `"${props.npc.character}" is no longer in ${props.assets}` : ''
  try {
    await preview.show(character.value, props.npc.color ?? '#c8946a', props.loader)
    if (current === shown.value && clips.value.length) play(clips.value.includes(idle.value) ? idle.value : guessIdle(clips.value))
  } catch (reason) {
    if (current !== shown.value) return
    const text = reason instanceof Error ? reason.message : String(reason)
    error.value = /DRACOLoader|KTX2Loader|MeshoptDecoder|setMeshopt/.test(text) ? `${text} This file is compressed: set the loader property to a GLTFLoader that has it.` : text
  }
}

onMounted(async () => {
  try {
    const { createPreview } = await import('./preview.ts')
    if (closed || !canvas.value) return
    preview = createPreview(canvas.value)
  } catch (reason) {
    error.value = `No 3D preview (is three installed?): ${reason instanceof Error ? reason.message : String(reason)}`
    return
  }
  await show()
})
onBeforeUnmount(() => {
  closed = true
  preview?.dispose()
})
watch([shown, () => props.loader], show)
</script>

<template>
  <aside class="flex w-64 shrink-0 flex-col gap-2 overflow-y-auto text-xs">
    <canvas ref="canvas" class="h-56 w-full shrink-0 rounded-xl bg-ink-950" />
    <p v-if="error" class="m-0 font-bold text-red-400">{{ error }}</p>
    <label class="flex flex-col gap-1">
      <span class="font-bold text-mist">Character</span>
      <select class="cc-input py-1.5 text-sm" :value="npc.character ?? ''" @change="emit('character', ($event.target as HTMLSelectElement).value)">
        <option value="">Cubes</option>
        <option v-if="lost" :value="npc.character">{{ npc.character }} (missing)</option>
        <option v-for="c in characters" :key="c.id" :value="c.id" :disabled="!!c.problem">{{ c.id }}{{ c.problem ? ' (problem)' : '' }}</option>
      </select>
    </label>
    <p v-for="c in characters.filter((x) => x.problem)" :key="`problem-${c.id}`" class="m-0 font-bold text-red-400">{{ c.id }}: {{ c.problem }}</p>
    <p v-if="charactersError" class="m-0 font-bold text-red-400">{{ charactersError }}</p>
    <p v-else-if="assets" class="m-0 text-mist">Put your .glb or .gltf files in public{{ assets }}</p>
    <div class="flex flex-col gap-1">
      <span class="font-bold text-mist">Animations</span>
      <div class="flex flex-wrap gap-1">
        <button v-for="c in clips" :key="c" type="button" :class="['max-w-full truncate rounded-lg px-2 py-1 font-mono', playing === c ? 'bg-pool/25 ring-2 ring-pool' : 'bg-ink-950/50 hover:bg-ink-800']" :title="`Play ${c}`" @click="play(c)">{{ c }}</button>
      </div>
      <p v-if="clips.length === 0" class="m-0 text-mist">This model has no animation.</p>
    </div>
    <label v-if="clips.length" class="flex flex-col gap-1">
      <span class="font-bold text-mist">Clip between tasks</span>
      <select class="cc-input py-1.5 font-mono text-sm" :value="idle" @change="emit('idle', ($event.target as HTMLSelectElement).value)">
        <option v-if="!clips.includes(idle)" :value="idle">{{ idle }} (missing)</option>
        <option v-for="c in clips" :key="c" :value="c">{{ c }}</option>
      </select>
    </label>
    <p v-if="missing.length" class="m-0 font-bold text-red-400">This character has no clip {{ missing.join(', ') }}: pick another one here or in the tree.</p>
  </aside>
</template>
