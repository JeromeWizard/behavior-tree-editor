<script setup lang="ts">
defineProps<{ color: string }>()
</script>

<template>
  <svg viewBox="0 0 32 40" class="h-9 w-7 shrink-0" aria-hidden="true">
    <path d="M10 3l3-2h12l-3 2z" fill="#ffe9d2" />
    <path d="M22 3l3-2v11l-3 2z" fill="#c9a685" />
    <path d="M10 3h12v11H10z" fill="#f2d0b0" />
    <path d="M12.5 7.5h2v2.5h-2zM17.5 7.5h2v2.5h-2z" fill="#22252d" />
    <g :fill="color">
      <path d="M9 15h14v12H9zM4 15h4v9H4zM24 15h4v9h-4z" />
    </g>
    <path d="M4 24h4v3H4zM24 24h4v3h-4z" fill="#f2d0b0" />
    <path d="M23 15v12l1-1V15z" fill="rgb(0 0 0 / 0.35)" />
    <g :fill="color">
      <path d="M9 28h6v11H9zM17 28h6v11h-6z" />
    </g>
    <path d="M9 28h6v11H9zM17 28h6v11h-6z" fill="rgb(0 0 0 / 0.5)" />
  </svg>
</template>
