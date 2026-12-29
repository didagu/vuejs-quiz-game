// Run from the module directory, including when npm starts in the repo root.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { globSync } from 'node:fs'

const exe = process.platform === 'win32' ? 'go.exe' : 'go'
const sdk = globSync('go*/bin/' + exe, { cwd: join(homedir(), 'sdk') })
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
const commands = [exe, ...sdk.map(file => join(homedir(), 'sdk', file))]
for (const command of commands) {
  const result = spawnSync(command, process.argv.slice(2), {
    cwd: new URL('.', import.meta.url), stdio: 'inherit',
  })
  if (result.error?.code === 'ENOENT') continue
  if (result.error) throw result.error
  process.exit(result.status ?? 1)
}
console.error('Install Go 1.25+ and add go to PATH to compile the question bank.')
process.exit(1)
