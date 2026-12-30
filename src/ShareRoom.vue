<script setup lang="ts">
import { computed, ref } from 'vue'
import { Share2, Copy, X } from '@lucide/vue'
import qrcode from 'qrcode-generator'

const props = defineProps<{ code: string }>()
const dialog = ref<HTMLDialogElement>()
const notice = ref('')
const link = computed(() => new URL('/?room=' + props.code, location.origin).href)
const caption = computed(() => 'Join my QuizBolt room ' + props.code)
const canShare = !!navigator.share
const qr = computed(() => {
  const code = qrcode(0, 'M')
  code.addData(link.value)
  code.make()
  return code.createDataURL(6)
})

async function copyLink() {
  try {
    await navigator.clipboard.writeText(link.value)
    notice.value = 'Link copied'
  } catch {
    notice.value = 'Select the link above to copy it manually.'
  }
}
async function share() {
  try { await navigator.share({ title: 'QuizBolt', text: caption.value, url: link.value }) }
  catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError')) notice.value = 'Try copying the link instead.'
  }
}
</script>

<template>
  <button class="bare invite-link" data-testid="invite" @click="notice=''; dialog?.showModal()"><Share2/> Invite friends</button>
  <dialog v-backdrop ref="dialog" aria-label="Invite friends" class="invitation">
    <div class="sheet-heading">
      <button class="small close" aria-label="Close invite" @click="dialog?.close()"><X/></button>
      <h2>Invite friends</h2>
    </div>
    <div v-if="dialog" class="sheet-content center">
      <p>Scan to join room <b>{{ code }}</b></p>
      <img :src="qr" :alt="'QR code to join room ' + code">
      <input readonly aria-label="Room link" :value="link" @focus="($event.target as HTMLInputElement).select()">
      <p role="status">{{ notice || 'Only share this link with your players.' }}</p>
    </div>
    <div class="sheet-actions">
      <button class="small mint" @click="copyLink"><Copy/> Copy link</button>
      <button v-if="canShare" class="small lilac" @click="share">Share</button>
      <a target="_blank" rel="noopener noreferrer" :href="'https://wa.me/?text=' + encodeURIComponent(caption + ' ' + link)">WhatsApp</a>
    </div>
  </dialog>
</template>

<style scoped>
.invite-link { min-height: 38px; text-decoration: underline; font-size: .93rem }
.invite-link svg { width: 18px }
.invitation { width: min(96%, 435px); text-align: left }
img { width: min(245px, 100%, 36dvh); image-rendering: pixelated }
input { min-height: 42px; padding: .45rem .7rem; font-size: 16px }
p { margin: 12px 0 }
.sheet-actions { display: flex; justify-content: space-evenly; gap: .6rem; align-items: center; flex-wrap: wrap }
a { color: #383079; font-weight: 800 }
</style>
