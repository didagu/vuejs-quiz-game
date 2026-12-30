<script setup lang="ts">
import CommunityQuestion from './CommunityQuestion.vue'
import type { Section } from './SiteInfo.vue'
defineProps<{ disabled: boolean }>()
defineEmits<{ open: [section: Section] }>()
const sections: Section[] = ['About', 'Credits', 'Contact']
</script>

<template>
  <nav aria-label="About QuizBolt">
    <button v-for="section in sections" :key="section" class="bare" :disabled="disabled" @click="$emit('open', section)">{{ section }}</button>
    <CommunityQuestion v-if="!disabled"/>
  </nav>
</template>

<style scoped>
nav { grid-column: 1/-1; display: flex; gap: .15rem 1rem; align-items:center; flex-wrap:wrap; justify-content: center }
button { font-size: .91rem; text-decoration: underline; text-underline-offset: 3px }
</style>
