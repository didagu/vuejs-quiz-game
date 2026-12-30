import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { State } from '../shared/protocol.ts'

const soundKey = 'quizbolt-sounds'
export const soundEnabled = ref(false)
try { soundEnabled.value = localStorage.getItem(soundKey) === 'on' } catch { /* optional */ }

export function useSounds(game: Ref<State | undefined>, left: Ref<number>) {
  let audio: AudioContext | undefined
  function unlock() {
    if (!soundEnabled.value || !window.AudioContext) return
    try {
      audio ??= new AudioContext()
      if (audio.state === 'suspended') void audio.resume().catch(() => {})
    } catch { /* Device may not support audio. */ }
  }
  function play(...notes: number[]) {
    if (!soundEnabled.value || !audio || document.hidden) return
    const context = audio
    notes.forEach((hz, index) => {
      const at = context.currentTime + index * .105
      const tone = context.createOscillator()
      const gain = context.createGain()
      tone.frequency.value = hz
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(.07, at + .01)
      gain.gain.exponentialRampToValueAtTime(.0001, at + .18)
      tone.connect(gain).connect(context.destination)
      tone.start(at)
      tone.stop(at + .2)
    })
  }
  watch(soundEnabled, enabled => {
    try { localStorage.setItem(soundKey, enabled ? 'on' : 'off') } catch { /* session only */ }
    if (enabled) { unlock(); play(523, 659) }
  }, { flush: 'sync' })
  document.addEventListener('click', unlock)
  watch(computed(() => game.value?.phase), phase => {
    const state = game.value
    if (!state) return
    if (phase === 'finished') play(523,659,784,1047)
    if (phase === 'reveal' && state.choice === state.correct) play(660,880)
  })
  watch(() => Math.ceil(left.value / 1000), seconds => {
    if (seconds >= 1 && seconds <= 3 && ['question','countdown'].includes(game.value?.phase ?? '')) play(440)
  })
  onScopeDispose(() => {
    document.removeEventListener('click', unlock)
    void audio?.close().catch(() => {})
  })
}
