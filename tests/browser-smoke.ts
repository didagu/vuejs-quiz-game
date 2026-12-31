import { spawn } from 'node:child_process'
import { unstable_dev } from 'wrangler'

// Use the already-built assets and an isolated room store, with no provider calls.
const worker = await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
try {
  const env = { ...process.env, DEMO_URL: `http://${worker.address}:${worker.port}` }
  for (const file of ['invites', 'ux', 'setup-layout', 'mobile-topics', 'geography']) {
    const child = spawn(process.execPath, ['--import', 'tsx', `tests/${file}.e2e.ts`], { env, stdio: 'inherit' })
    const result = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', resolve)
    })
    if (result !== 0) throw new Error(`${file} browser check failed`)
  }
} finally {
  await worker.stop()
}
