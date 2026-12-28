import express from 'express'
import { createServer } from 'node:http'
import { attachGame } from './game.ts'

const app = express()
const server = createServer(app)
attachGame(server)
const production = process.argv.includes('--production')
if (production) {
  app.use(express.static('dist'))
} else {
  const { createServer: vite } = await import('vite')
  const dev = await vite({ server: { middlewareMode: true, hmr: { server, path: '/vite-hmr' } } })
  app.use(dev.middlewares)
}
const port = Number(process.env.PORT ?? 5173)
const host = (production && process.env.HOST) || '127.0.0.1'
server.listen(port, host, () => console.log(`QuizBolt at http://${host}:${port}`))
