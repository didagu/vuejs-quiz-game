<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import { CircleCheck, X } from '@lucide/vue'
import { sendFeedback, type Report, type Submission } from './community.ts'

const props = defineProps<{ title: string; action: string; prepare: () => Report | Submission | string }>()
const emit = defineEmits<{ delivered: [] }>()
const dialog = ref<HTMLDialogElement>()
const panel = ref<HTMLElement>()
const done = ref<HTMLButtonElement>()
const formId = useId()
const active = ref(false)
const pending = ref(false)
const sent = ref(false)
const message = ref('')

async function send() {
  if (pending.value || sent.value) return
  const payload = props.prepare()
  if (typeof payload === 'string') {
    message.value = payload
    return
  }
  pending.value = true
  message.value = ''
  const result = await sendFeedback(payload)
  pending.value = false
  sent.value = result.sent
  message.value = result.message
  if (sent.value) {
    emit('delivered')
    await nextTick()
    done.value?.focus()
  }
}

async function open() {
  active.value = true
  await nextTick()
  if (!pending.value) {
    sent.value = false
    message.value = ''
  }
  dialog.value?.showModal()
  panel.value?.scrollTo(0, 0)
}
defineExpose({ open })
</script>

<template>
  <Teleport to="body">
    <dialog v-if="active" v-backdrop ref="dialog" class="community" :aria-label="title">
      <div class="sheet-heading">
        <h2>{{ title }}</h2>
        <button class="small close" type="button" aria-label="Close form" @click="dialog?.close()"><X/></button>
      </div>
      <div class="sheet-content" ref="panel">
        <p v-if="sent" role="status" class="success"><CircleCheck/> {{ message }}</p>
        <form v-else :id="formId" @submit.prevent="send" @input="message=''">
          <fieldset :disabled="pending">
            <slot/>
          </fieldset>
        </form>
      </div>
      <div class="sheet-actions">
        <p v-if="message && !sent" role="alert">{{ message }}</p>
        <button v-if="sent" ref="done" class="mint wide" @click="dialog?.close()">Done</button>
        <button v-else class="mint wide" :form="formId" type="submit" :disabled="pending">{{ pending ? 'Sending…' : action }}</button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog.community[open] { display:flex; flex-direction:column; overflow:hidden; max-height:var(--sheet-max-height, 92dvh); width:min(100%,580px) }
@media(min-width:851px) {
  dialog.community[open] { max-width:90vw; padding:24px 30px }
  .sheet-content { padding:8px 10px 18px; margin:0 -10px }
}
.sheet-heading { display:flex; justify-content:space-between; align-items:center; gap:.5rem; flex:none }
.sheet-content { min-height:0; overflow-y:auto; overscroll-behavior:contain; scroll-padding-block:10px }
/* On a short keyboard viewport, let the heading and submit action scroll away. */
:global(.short-viewport dialog.community[open]) { overflow-y:auto; scroll-padding-block:10px }
:global(.short-viewport .community .sheet-content) { overflow:visible; flex:none }
.sheet-actions { display:block; flex:none; padding-top:.7rem; border-top:1px solid #211d3126 }
fieldset { padding:0; margin:0; border:0; min-width:0; display:grid; gap:.85rem }
[role=alert] { margin:.4rem 0 .8rem; border-left:5px solid #aa2d19; padding:.25rem .65rem; background:#ffe0db; font-weight:700; font-size:.9rem }
.success { display:flex; gap:.65rem; margin:1.1rem 0; align-items:start }
.success svg { color:#14704e }
:slotted(p) { margin:0; font-size:.94rem }
.community :deep(label) { display:block; font-size:.94rem }
.community :deep(:is(select,input:not([type=checkbox]),textarea)) {
  font:500 1rem/1.3 'DM Sans Variable', sans-serif; color:var(--ink); background:white;
  border:var(--line); border-radius:12px; padding:.6rem; width:100%; margin-top:.25rem;
  min-height:46px; display:block; resize:vertical;
}
.community :deep(:is(select,textarea):focus-visible) { outline:4px solid #5842df; outline-offset:3px }
</style>
