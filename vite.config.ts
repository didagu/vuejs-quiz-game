import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { flags } from './server/geography.ts'

// Emit only the flags in play. The browser loads one image at a time, without
// shipping the country/capital catalogue in the client bundle.
export default defineConfig({
  plugins: [vue(), {
    name: 'quizbolt-flags',
    generateBundle() {
      for (const file of ['LICENSE', ...flags.map(([code]) => `flags/4x3/${code}.svg`)]) {
        this.emitFile({
          type: 'asset', fileName: 'flags/' + file.split('/').pop(),
          source: readFileSync('node_modules/flag-icons/' + file),
        })
      }
    },
  }],
})
