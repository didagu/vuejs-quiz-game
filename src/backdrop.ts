import type { ObjectDirective } from 'vue'

// Native backdrops retarget events to the dialog, just like its padding.
function outside(dialog: HTMLDialogElement, event: MouseEvent) {
  const { left, right, top, bottom } = dialog.getBoundingClientRect()
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}

export const backdrop: ObjectDirective<HTMLElement> = {
  mounted(dialog) {
    // The setup dialog becomes a regular page at narrow widths.
    if (!(dialog instanceof HTMLDialogElement)) return

    let start: PointerEvent | undefined
    function reset() { start = undefined }
    dialog.addEventListener('pointerdown', event => {
      start = event.isPrimary && event.button === 0 && event.target === dialog && outside(dialog, event)
        ? event : undefined
    })
    function track(event: PointerEvent) {
      if (start && (event.pointerId !== start.pointerId ||
        Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 8)) reset()
    }
    dialog.addEventListener('pointermove', track)
    dialog.addEventListener('pointerup', track)
    dialog.addEventListener('pointercancel', reset)
    dialog.addEventListener('close', reset)

    // Wait for click so the underlying page cannot receive the end of a tap.
    dialog.addEventListener('click', event => {
      const tapped = start && event.detail && event.target === dialog && outside(dialog, event)
      reset()
      if (!tapped) return

      // Honor the same cancel guard as Escape, including on older WebKit.
      if (typeof dialog.requestClose === 'function') dialog.requestClose()
      else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    })
  },
}
