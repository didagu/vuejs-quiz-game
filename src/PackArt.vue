<script setup lang="ts">
import type { geoPacks } from '../shared/settings.ts'

defineProps<{ pack: keyof typeof geoPacks }>()
</script>

<template>
  <svg class="pack-art" aria-hidden="true" viewBox="0 0 80 76" fill="none"
    stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round">
    <g v-if="pack === 'world'">
      <g transform="rotate(-13 40 38)">
        <path class="art-peach" d="M20 65h40l5 7H15z" />
        <path d="M40 59v6M13 30a27 27 0 1 0 52-10" stroke-width="4" />
        <circle class="sky" cx="40" cy="31" r="25" />
        <path class="art-mint" d="m23 13 8 1 3 7-5 4-1 6-7-1-5-6q2-7 7-11zm22-6 2 9-6 4-3 7 4 5 8-2 3 6 4 1 7-5q0-19-19-25zM29 36l11 3 3 6-8 9-7-4-3-9z" />
        <path d="M60 49q-23 9-40-6" opacity=".32" />
      </g>
      <path class="sun" d="M9 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM69 41l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
    </g>

    <g v-else-if="pack === 'flags'">
      <g transform="rotate(10 39 39)">
        <path d="M18 9v59" stroke-width="5" />
        <path class="art-peach" d="M18 13q11-9 25-2t23-2v36q-11 9-23 2t-25 2z" />
        <path class="sun" d="M37 16l3 7 8 2-6 5 1 8-7-4-7 4 2-8-6-6 8-1z" />
        <circle class="sun" cx="18" cy="8" r="4" />
      </g>
      <path d="M57 56l6 6m3-10 8 3m-24 6 1 7" />
    </g>

    <g v-else-if="pack === 'countries'">
      <path class="art-mint" d="m5 22 22-8 24 8 22-8-4 45-22 8-24-8-22 8z" />
      <path class="sky" d="m27 14 24 8-4 45-24-8z" />
      <path d="M11 52q2-18 18-8t27-2" stroke-dasharray="3 5" />
      <path class="art-peach" d="M51 44S35 28 35 18a16 16 0 0 1 32 0Q67 28 51 44z" />
      <circle class="sun" cx="51" cy="18" r="6" />
    </g>

    <g v-else-if="pack === 'capitals'">
      <path class="art-lilac" d="M13 27h53v33H13z" />
      <path class="paper" d="M19 28h8v30h-8zm17 0h8v30h-8zm17 0h8v30h-8z" />
      <path class="sun" d="M6 25 39 5l34 20v4H6z" />
      <circle class="art-peach" cx="39" cy="18" r="4" />
      <path class="art-peach" d="M12 57h55v5h5v6H7v-6h5z" />
      <path d="M12 62h55" />
    </g>

    <g v-else-if="pack === 'nigeria'">
      <ellipse class="sun" cx="40" cy="63" rx="29" ry="7" />
      <path class="art-mint" d="M40 64Q15 37 15 25a25 24 0 0 1 50 0Q65 37 40 64z" />
      <rect class="flag-green" x="22" y="15" width="36" height="22" rx="3" />
      <path class="flag-white" stroke="none" d="M34 16h12v20H34z" />
      <path d="M6 30 1 27m8 13-7 1m66-2 7-2m-9 11 5 3" />
    </g>
  </svg>
</template>

<style scoped>
.pack-art { overflow: visible; stroke: var(--ink) }
.art-mint { fill: var(--mint) }
.art-lilac { fill: var(--lilac) }
.art-peach { fill: var(--peach) }
.sky { fill: #97d6ff }
.sun { fill: #ffdb4d }
.paper { fill: #fff9e9 }
.flag-green { fill: #009663 }
.flag-white { fill: #fff }
</style>
