import { onScopeDispose, ref } from 'vue'
import { emptyProgress, parseProgress, progressKey, record, type Result, type Run } from './progress.ts'

export function useProgress() {
  const progress = ref(emptyProgress())
  const saved = ref(true)
  const fallbackKey = progressKey + '-tab'

  function refresh() {
    if (!saved.value) return
    try {
      progress.value = parseProgress(localStorage.getItem(progressKey))
    } catch {
      saved.value = false
    }
  }
  refresh()
  try {
    // A denied localStorage write can leave an older snapshot readable.
    // Keep this tab's fresher session copy across reloads in that case.
    const fallback = sessionStorage.getItem(fallbackKey)
    if (fallback) {
      progress.value = parseProgress(fallback)
      saved.value = false
    }
  } catch { /* In-memory play remains available. */ }

  function sync(event: StorageEvent) {
    if (event.key === progressKey || event.key === null) refresh()
  }
  window.addEventListener('storage', sync)
  onScopeDispose(() => window.removeEventListener('storage', sync))

  function update(change: () => boolean) {
    function commit() {
      // Never base a write on the snapshot loaded when this tab opened.
      refresh()
      if (!change()) return
      const data = JSON.stringify(progress.value)
      if (saved.value) {
        try {
          localStorage.setItem(progressKey, data)
          return
        } catch { saved.value = false }
      }
      try { sessionStorage.setItem(fallbackKey, data) } catch { /* Session only. */ }
    }
    // Serialize simultaneous finishes across tabs if supported. Storage
    // events alone can arrive after both pages have already written.
    if (saved.value && navigator.locks) {
      let started = false
      void navigator.locks.request(progressKey, () => {
        started = true
        commit()
      }).catch(() => { if (!started) commit() })
    } else commit()
  }

  function complete(items: Result[], id: string, live: boolean, run?: Run) {
    update(() => {
      if (run?.kind === 'daily' && progress.value.daily?.day === run.day) run.practice = true
      return record(progress.value, items, id, live, run)
    })
  }
  function resetProgress() {
    update(() => {
      progress.value = emptyProgress()
      return true
    })
  }
  return { progress, saved, complete, resetProgress }
}
