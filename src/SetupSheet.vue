<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import { ArrowRight, ChevronRight, List, Search, SlidersHorizontal, X } from '@lucide/vue'

const icons = { rules: SlidersHorizontal, packs: List, categories: List, topics: Search }
const props = defineProps<{
  kind: keyof typeof icons
  title: string
  summary: string
  mobile: boolean
  busy: boolean
}>()

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const open = ref(false)
watch(() => props.mobile, () => { open.value = false })

async function show() {
  open.value = true
  await nextTick()
  dialog.value?.showModal()
}
</script>

<template>
  <slot v-if="!mobile"/>
  <template v-else>
    <button class="summary" :class="{ 'rules-summary': kind === 'rules' }"
      :data-testid="'setup-' + kind" aria-haspopup="dialog" @click="show">
      <component :is="icons[kind]" aria-hidden="true"/>
      <span>{{ title }}<small>{{ summary }}</small></span>
      <ChevronRight aria-hidden="true"/>
    </button>
    <Teleport v-if="open" to="body">
      <dialog ref="dialog" class="setup-sheet" :aria-label="title" @close="open = false" @click.self="dialog?.close()">
        <div class="sheet">
          <div class="heading">
            <h2>{{ title }}</h2>
            <button class="bare" :aria-label="'Close ' + title" @click="dialog?.close()"><X/></button>
          </div>
          <div class="content">
            <fieldset :disabled="busy"><slot/></fieldset>
          </div>
          <button class="mint wide" data-testid="setup-done" @click="dialog?.close()">Done <ArrowRight/></button>
        </div>
      </dialog>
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
dialog {
  position: fixed; inset: auto 0 0; margin: 0 auto; width: 100%; max-width: 600px;
  max-height: none; padding: 0; border: 0; border-top: var(--line); border-radius: 27px 27px 0 0;
  box-shadow: 0 -4px 22px #17103016;
}
.sheet {
  display: flex; flex-direction: column; max-height: 92dvh;
  padding: 12px clamp(15px, 5vw, 24px) max(20px, env(safe-area-inset-bottom));
}
.heading { display: flex; align-items: center; justify-content: space-between; gap: .5rem }
.heading h2 { font-size: 1.38rem }
.heading button { width: 44px }
.content { overflow-y: auto; overscroll-behavior: contain; margin: 0 -10px; padding: 12px 10px 24px }
fieldset { margin: 0; padding: 0; border: none; min-width: 0 }
.wide { font: 800 18px var(--display); border-width: 2px; box-shadow: 2px 3px var(--ink); min-height: 52px }
:global(body:has(.setup-sheet[open])) { overflow: hidden }
</style>
