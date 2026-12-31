<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'
import { ArrowRight, ChevronRight, List, Search, SlidersHorizontal, X } from '@lucide/vue'

const icons = { rules: SlidersHorizontal, packs: List, categories: List, topics: Search }
const props = defineProps<{
  kind: keyof typeof icons
  title: string
  summary: string
  mobile: boolean
  busy: boolean
}>()

const active = defineModel<string>('active', { required: true })
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const content = useTemplateRef<HTMLDivElement>('content')
watch(active, async (current, previous) => {
  // Wait for the parent to reveal the overview before returning focus.
  await nextTick()
  if (current === props.kind) heading.value?.focus()
  else if (previous === props.kind) trigger.value?.focus()
})
</script>

<template>
  <template v-if="!mobile">
    <slot name="filter"/>
    <slot/>
  </template>
  <template v-else>
    <button ref="trigger" class="summary" :class="{ 'rules-summary': kind === 'rules' }"
      :data-testid="'setup-' + kind" :aria-expanded="active === kind" @click="active = kind">
      <component :is="icons[kind]" aria-hidden="true"/>
      <span>{{ title }}<small>{{ summary }}</small></span>
      <ChevronRight aria-hidden="true"/>
    </button>
    <!-- Swap the picker into the existing sheet to keep just one modal and backdrop. -->
    <Teleport v-if="active === kind" to="dialog.setup">
      <div class="sheet-heading">
        <h2 ref="heading" id="sheet-title" tabindex="-1">{{ title }}</h2>
        <slot name="detail"/>
        <button class="bare" :aria-label="'Close ' + title" @click="active = ''"><X/></button>
      </div>
      <fieldset v-if="$slots.filter" class="sheet-filter" :disabled="busy" @input="content?.scrollTo(0, 0)">
        <slot name="filter"/>
      </fieldset>
      <div ref="content" class="sheet-content">
        <fieldset :disabled="busy"><slot/></fieldset>
      </div>
      <button class="mint wide" data-testid="setup-done" @click="active = ''">Done <ArrowRight/></button>
    </Teleport>
  </template>
</template>

<style scoped>
.summary {
  width: 100%; min-height: 65px; padding: 10px 12px; gap: 11px; font-size: 15px; line-height: 1.25;
  text-align: left; border-width: 2px; box-shadow: 2px 3px var(--ink);
}
.summary svg { width: 19px }
.rules-summary { order: 1 }
.summary span { flex: 1; min-width: 0 }
.summary small { display: block; margin-top: 3px; font-size: 12.5px; font-weight: 600; color: #635d70 }
fieldset { margin: 0; padding: 0; border: none; min-width: 0 }
</style>
