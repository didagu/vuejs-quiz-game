# QuizBolt

A Vue 3 and TypeScript trivia game with 24 original solo questions and a separate bank of 12 live questions. Vite and Socket.IO share one Node server on loopback.

## Run locally

Use Node 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open [QuizBolt](http://127.0.0.1:5173) in two tabs. Create a room in one, join with its six-character code and another name in the other, then press **Start game**. Refresh a tab after locking an answer to demonstrate recovery. For a local production run, stop the dev server and run `npm run build && npm start`. Set `PORT` to change the port.

- **Live** supports 2–12 players. Each of five questions lasts up to 15 seconds. Everyone sees a four-second reveal, with 100 points per correct answer. Ties share the win. The host can start a rematch.
- **Solo** has ten questions. Turn on the optional 15-second timer in **Settings** before starting. A timeout gives zero points and reveals the answer. Continue at your own pace with Next.
- The purple progress bar counts down the four seconds until the next question or final results. The solo timer preference is saved in this browser.
- **Playing alone** appears when everyone else goes offline during a match. You can keep playing. The notice clears when someone reconnects.

## Verification

```sh
npm test
npm run build
# With the app running in a second terminal
DEMO_CHROME_CHANNEL=chrome npm run demo
```

For bundled Chromium, run `npx playwright install chromium` once and omit the channel variable. Set `DEMO_URL` for a different address. The demo reads actual Socket.IO WebSocket frames in separate desktop and mobile browser contexts, drops the guest connection, reconnects, reloads, checks both leaderboards and plays a solo quiz. It saves the current screenshots locally in the ignored `evidence/` directory.

## Free family playtest

**Temporary link from a Mac.** Install [cloudflared](https://developers.cloudflare.com/tunnel/downloads/) once with `brew install cloudflared`. Run `npm run build && npm start`. In a second terminal, point a [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) at the production server.

```sh
cloudflared tunnel --url http://127.0.0.1:5173
```

Keep both processes and the Mac awake. Anyone with the generated HTTPS link can access the site. Share the link and room code privately. For email verification, add `--allowed-mail player@example.com` for each player with cloudflared 2026.9.2 or later. Stop the tunnel with Ctrl+C. Never point a public tunnel at the Vite dev server.

**Without a running Mac.** Create a [Render Web Service](https://render.com/docs/web-services) from the branch containing this version. Select Free, Frankfurt and one Node instance. Build with `npm ci --include=dev && npm run build`, start with `npm start`, and set `HOST=0.0.0.0`. Render supplies `PORT`. Share the provided HTTPS link. The client connects to [WebSockets](https://render.com/docs/websocket) on the same origin. A [Cloudflare hostname](https://render.com/docs/configure-cloudflare-dns) is optional.

[Free instances](https://render.com/docs/free) sleep after 15 minutes of inactivity. Open the URL before inviting people. Restarts and deployments clear live rooms. Stay within free quotas and avoid adding payment details if you require zero spend.

## Interview notes

- **Authority.** In [server/game.ts](server/game.ts), only the host can start. A client submits a round ID and option index. The server checks membership, phase, ID, deadline, bounds and the first-answer lock. Scores change together at reveal. Each player receives a private snapshot with their own choice. The live answer key stays out of the built client.
- **Timing.** A server timer advances the room even when nobody answers. The answer handler checks the same monotonic deadline in case the timer callback runs late. [The client](src/room.ts) estimates time left from the snapshot and its local monotonic clock. Network delay can make the display slightly optimistic.
- **Recovery.** A random token in per-tab session storage restores the seat, choice and score. Disconnecting transfers host control to an online player. Leaving explicitly removes the seat. Rooms expire after five minutes with everyone offline.
- **Solo fixes.** The old component compared against an undefined index. [Solo](src/solo.ts) checks the shuffled correct index once, allows Next only after reveal and finishes on the tenth question without indexing past the deck.
- **Trade-offs.** Rooms and timers live in one process. Restarting it clears sessions. For multiple servers, assign a single owner per room, persist deadlines and accepted answers, and route updates between instances. WebSocket-only transport requires an upgrade-capable proxy.
