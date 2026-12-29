# QuizBolt

[Play QuizBolt online](https://quizbolt.didagou.workers.dev)

Play a five-round live quiz with 2–12 people or take ten solo questions at your own pace. Vue 3 and TypeScript run in the browser. Cloudflare Workers serves the Vite build and routes native WebSocket connections to one SQLite-backed Durable Object per room.

## Run locally

Use Node 22.19+ and npm. Local play uses Wrangler's local Workers runtime and needs no Cloudflare account.

```sh
npm ci
npm run dev
```

Open [QuizBolt](http://127.0.0.1:5173) in two tabs. Create a room, join with its six-character code and a different name, then start. Refresh a tab after answering to try seat recovery. Rebuild after editing the Vue client. For an alternate port, run `npm run build` and then `npx wrangler dev --local --port 5198`.

- **Live** gives everyone 15 seconds. A correct answer earns 100 points regardless of speed. After everyone online answers or time runs out, a purple bar counts down four seconds to the next question or results. Ties share the win.
- **Solo** has 24 original questions to draw from. Enable the optional 15-second timer in Settings. After an answer or timeout, read the explanation and continue with Next. Solo opens no room socket.
- **Recovery** uses per-tab session storage. The host role transfers to another connected player on disconnect. If everyone else drops out, the remaining player can keep going. The server schedules room cleanup five minutes after the last disconnect. Leaving explicitly removes the seat.

## Verification

```sh
npm test
npm run deploy:check
# With the local game running in another terminal
DEMO_CHROME_CHANNEL=chrome npm run demo
```

The tests run against a local Worker with isolated storage. The deployment check type-checks browser and Worker code, builds the assets and bundles the Worker without publishing. For bundled Chromium, run `npx playwright install chromium` once and omit the channel variable. Set `DEMO_URL` for another address. The demo reads WebSocket frames in desktop and mobile browser contexts, checks matching deadlines, disconnects and restores the guest, compares scores and exercises both solo modes. Screenshots go in the ignored `evidence/` folder.

## Releases

The [GitHub Actions workflow](.github/workflows/quizbolt.yml) runs tests, type checks, a Vite build and a Wrangler dry run on pull requests. Only the current commit on `master` can publish after verification. Production deployments run one at a time. The workflow checks that the public homepage references the expected JavaScript bundle.

For deployment, configure a GitHub environment named `production` restricted to the `master` branch. Store the Cloudflare account ID as the environment variable `CLOUDFLARE_ACCOUNT_ID` and a QuizBolt-only deployment token as the environment secret `CLOUDFLARE_API_TOKEN`. Only the publish step receives these values. Never commit credentials or use a personal Wrangler login in Actions.

For a manual release, verify Workers Free and the target account with the Cloudflare dashboard and `npx wrangler whoami`. Run the verification steps, then `npm run deploy` from the desired revision. A deployment can interrupt active sockets. To verify the live game, run `DEMO_URL=https://quizbolt.didagou.workers.dev DEMO_CHROME_CHANNEL=chrome npm run demo`.

The site is public. Use nicknames and share the room code privately.

### Free quota estimate

A five-round game with four players, each answering once per question, opens four WebSockets. Without reconnects it sends four seat requests, one start and twenty answers. At most ten game alarms fire during normal play, plus cleanup. The countdown runs in the browser. Static assets are free. The service writes one room snapshot per accepted change and also updates its alarm.

[Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) includes 100,000 dynamic requests daily and 10 ms of CPU per invocation. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) includes 100,000 requests, 13,000 GB-seconds, 5 million SQLite rows read and 100,000 rows written daily. Incoming WebSocket messages count at 20:1 for request billing. A continuously active 95-second match at 128 MB would use about 12 GB-seconds before lobby time. Hibernation can reduce that. These are estimates, not measured billing. Exceeding a free quota can interrupt games until reset.

## Interview notes

- **Room ownership.** [The Worker](server/index.ts) generates a random code for a new room. Every connection for that code routes to the same [QuizRoom](server/game.ts). Separate rooms can run independently. The client sends an option and round ID. The room validates membership, phase, first-answer lock, deadline and bounds. Only the reveal includes the correct answer. The 12 live questions stay outside the browser bundle.
- **Timing.** A single persisted alarm tracks the next deadline or cleanup. Each command also checks the deadline, so a late alarm cannot extend the answer window. The client estimates server time from each snapshot using its monotonic clock. Network delay can make the display slightly optimistic.
- **Recovery and cost.** The room saves its snapshot in SQLite-backed storage. The hibernation API keeps sockets attached while the object sleeps. On reconnect the room verifies a random token, replaces the old connection and sends the player's private snapshot. This supports recovery without replaying missed frames. Full snapshots are practical for twelve seats.
- **Solo fixes.** [Solo](src/solo.ts) scores the shuffled correct index once, allows Next only after reveal and finishes on question ten without indexing beyond the deck.
