import { watch, type Ref } from 'vue'

// The keyboard can shrink or pan the visible area without changing 100dvh.
export function useSheetViewport(mobile: Ref<boolean>) {
  const viewport = window.visualViewport
  if (!viewport) return
  watch(mobile, (enabled, _, cleanup) => {
    if (!enabled) return
    const { style, classList } = document.documentElement
    function reset() {
      classList.remove('short-viewport')
      style.removeProperty('--sheet-viewport')
      style.removeProperty('--sheet-bottom')
    }
    const update = () => {
      // Leave pinch zoom under the browser's control.
      if (viewport.scale !== 1) return reset()
      const bottom = window.innerHeight - viewport.height - viewport.offsetTop
      classList.toggle('short-viewport', viewport.height < 320)
      style.setProperty('--sheet-viewport', `${viewport.height}px`)
      style.setProperty('--sheet-bottom', `${Math.max(0, bottom)}px`)
    }
    const resize = () => {
      update()
      // A form field may now sit below the scrollable part of its sheet.
      const field = document.activeElement
      if (viewport.scale === 1 && field?.matches('dialog .sheet-content :is(input, textarea)')) {
        field.scrollIntoView({ block: 'nearest' })
      }
    }
    update()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', update)
    cleanup(() => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', update)
      reset()
    })
  }, { immediate: true })
}
