<script setup lang="ts">
import type { Section } from './SiteInfo.vue'
defineProps<{ disabled: boolean }>()
defineEmits<{ open: [section: Section] }>()
const sections: Section[] = ['About', 'Credits', 'Contact']
</script>

<template>
  <nav aria-label="About QuizBolt">
    <button v-for="section in sections" :key="section" class="bare" :disabled="disabled" @click="$emit('open', section)">{{ section }}</button>
  </nav>
</template>

<style scoped>
nav { grid-column: 1/-1; display: flex; gap: 1.25rem; justify-content: center }
button { font-size: .91rem; text-decoration: underline; text-underline-offset: 3px }
</style>
