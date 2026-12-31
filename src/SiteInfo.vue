<script setup lang="ts">
import CommunityQuestion from './CommunityQuestion.vue'
import { ArrowLeft } from '@lucide/vue'

export type Section = 'About' | 'Credits' | 'Contact'
defineProps<{ section: Section }>()
defineEmits<{ back: [] }>()
</script>

<template>
  <main class="panel info">
    <button class="bare" @click="$emit('back')"><ArrowLeft/> Back</button>
    <h1 tabindex="-1">{{ section }}</h1>
    <template v-if="section === 'About'">
      <p>QuizBolt is a trivia game for solo players, friends and families. Try ten questions in Quick Play or build a custom quiz with Global, Naija, Geography or Originals questions.</p>
      <p>To play together, create a room and share its six-character code. Up to 12 people can play on their own devices. Once two people are online, the host can start.</p>
      <p>Nearby rooms are optional. When you list a lobby or search, QuizBolt rounds your location on your device. Players within roughly 200 metres can see a listed host’s name and room code. Uncheck Show nearby to stop sharing. Listings expire within 90 seconds without a refresh.</p>
      <p>Every correct answer earns 100 points plus up to 100 for speed. The bonus drops by 10 points per second on a 10-second question. Untimed games give you 15 seconds to earn a bonus and unlimited time for the base points. Tied players share the win by default.</p>
    </template>
    <template v-else-if="section === 'Credits'">
      <h2>Global</h2>
      <p>Some Global questions and the topic list come from <a href="https://the-trivia-api.com/">The Trivia API</a>
        under <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.
        QuizBolt formats question text and category labels, shuffles answers and removes category tags from topic search.
        QuizBolt also includes its own local questions.</p>
      <h2>Geography</h2>
      <p>QuizBolt selects countries, edits names and adds difficulty levels to data from
        <a href="https://github.com/mledoze/countries">Countries</a>.
        The <a href="https://github.com/didagu/quizbolt/blob/master/server/world.ts">adapted data</a>
        shares the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License 1.0</a>.</p>
      <p>Flags use the 4:3 images from <a href="https://github.com/lipis/flag-icons">flag-icons</a>
        under the <a href="/flags/LICENSE">MIT license</a>.</p>
      <p>QuizBolt turns state and capital pairs into questions in both directions, excluding the Federal Capital Territory.
        See <a href="https://en.wikipedia.org/wiki/States_of_Nigeria">States of Nigeria</a> on Wikipedia
        (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>).</p>
      <h2>Originals</h2>
      <p>QuizBolt writes these family and Nigerian culture questions. See the <a href="https://github.com/didagu/quizbolt/blob/master/content/originals.md" target="_blank" rel="noopener noreferrer">pack notes</a>.</p>
      <h2>Naija</h2>
      <p>QuizBolt writes questions and explanations using
        <a href="https://github.com/didagu/quizbolt/tree/master/content/ng">multiple references</a>.
        Each source has its own terms. Follow the link after an answer to check the original facts.</p>
    </template>
    <template v-else>
      <h2>Help improve the questions</h2>
      <p>Spotted a mistake? Open Review answers after a quiz and choose Report question. You can also find your last quiz in My stats.</p>
      <CommunityQuestion/>
      <h2>Other feedback</h2>
      <p><strong>GitHub issues are public.</strong> Leave out personal details, player names and room codes. You’ll need a GitHub account to post.</p>
      <p><a href="https://github.com/didagu/quizbolt/issues/new" target="_blank" rel="noopener noreferrer">Open a public GitHub issue ↗</a></p>
      <p><a href="https://github.com/didagu/quizbolt/security/advisories/new" target="_blank" rel="noopener noreferrer">Report a security issue privately on GitHub ↗</a></p>
    </template>
  </main>
</template>

<style scoped>
.info { width: min(90%, 700px); margin: clamp(16px, 5svh, 64px) auto 32px }
h1 { margin: 12px 0 20px }
h2 { margin-top: 22px }
a { color: #48318c }
</style>
