<script setup lang="ts">
import { publicOrigin } from './publicUrl.ts'
import { computed, ref } from 'vue'
import { Share2, Copy, X } from '@lucide/vue'
import qrcode from 'qrcode-generator'

const props = defineProps<{ code: string }>()
const dialog = ref<HTMLDialogElement>()
const notice = ref('')
const link = computed(() => publicOrigin + '/?room=' + props.code)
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
      <a aria-label="Share on WhatsApp" title="Share on WhatsApp" target="_blank" rel="noopener noreferrer" :href="'https://wa.me/?text=' + encodeURIComponent(caption + ' ' + link)">
        <img src="/whatsapp.svg" width="26" height="26" alt="">
      </a>
    </div>
  </dialog>
</template>

<style scoped>
.invite-link { min-height: 38px; text-decoration: underline; font-size: .93rem }
.invite-link svg { width: 18px }
.invitation { width: min(96%, 435px); text-align: left }
.sheet-content img { width: min(245px, 100%, 36dvh); image-rendering: pixelated }
input { min-height: 42px; padding: .45rem .7rem; font-size: 16px }
p { margin: 12px 0 }
.sheet-actions { display: flex; justify-content: space-evenly; gap: .6rem; align-items: center; flex-wrap: wrap }
.sheet-actions button { white-space: nowrap; padding-inline: .65rem; flex-basis: auto }
@media(max-width:365px) { .sheet-actions button svg { display:none } }
a { display: grid; place-items: center; width: 46px; height: 46px; background: #087d43; border-radius: 50% }
</style>
