# QuizBolt

[Play QuizBolt online](https://quizbolt.didagou.workers.dev)

Play a live quiz with 2–12 people, start a ten-question solo game or customize your own quiz. Vue 3 and TypeScript run in the browser. Cloudflare Workers serves the Vite build and routes native WebSocket connections to one SQLite-backed Durable Object per room.

## Run locally

Use Node 22.19+, npm and Go 1.25+. Local play uses Wrangler's local Workers runtime and needs no Cloudflare account.

```sh
npm ci
npm run dev
```

Open [QuizBolt](http://127.0.0.1:5173) in two tabs. Create a room, join with its six-character code and a different name, then start. Refresh a tab after answering to try seat recovery. Rebuild after editing the Vue client. For an alternate port, run `npm run build` and then `npx wrangler dev --local --port 5198`.

- **Live** defaults to five rounds of 15 seconds each. Every correct answer earns 100 points plus up to 100 more, rounded to the nearest point based on the fraction of time left when the server receives the answer. Half the time remaining earns 150 points. A wrong or missed answer earns zero. The default reading time is four seconds. Ties share the win.
- **Solo scoring** follows the same rule. Untimed play uses a 15-second bonus window and still awards 100 points for correct answers after that. New challenges compare total points. Existing links without points use the number correct.
- **Quick Play** draws ten solo questions per game. Enable the optional 15-second timer in Settings. After an answer or timeout, review the answer and continue with Next. Solo opens no room socket.
- **Recovery** uses per-tab session storage. Refresh in the same tab to reclaim your seat. The room keeps the host role for 10 seconds during a disconnect before handing control to another connected player. Leaving or passing control deliberately takes effect immediately. An unanswered player who disconnects has up to five seconds to return before the others can end the question early. The timer keeps running, and locked answers stay locked. If everyone else drops out, the remaining player can keep going. The server holds an empty paused game for 24 hours after the last disconnect. Return in the same tab to reclaim your seat. Other empty rooms expire after five minutes. A connected paused room stays open. Leaving explicitly removes the seat.

To play nearby, check **Show this lobby nearby** when creating the room or **Show nearby** in the lobby. Friends select **Join a room → Find nearby rooms**, tap the host’s name, enter their own display name and join. The list refreshes every 15 seconds while open. Players can always use an invite or code instead.

Both actions require location permission. The browser rounds latitude and longitude to thousandths of a degree before sending them. Search matches cell centres within 200 metres. Location estimates can include neighbouring buildings. People who see the listing can join with its code. Use this option only for open games. The directory returns just the host’s display name and code. Listings expire after 90 seconds without a refresh. Turning visibility off, leaving, changing hosts, filling the room or starting play removes the listing.

In the lobby, select **Invite friends** to show a locally generated QR code, copy a link or open WhatsApp. Guests choose a nickname before joining. You can also select **Copy** to share your code. If copying fails, select the code manually. The player list scrolls separately so the host can reach Start. During a round, **More** expands long explanations. On phones, **Scores** shows the remaining time and a shortcut back to play. Browser Back and Leave ask before discarding an active quiz. The room clock continues.

Live results include the standings and **Review answers** with the correct answers, full explanations and any fact links. Guests can leave directly or wait for the host. Starting a rematch replaces this review with a shared three-second countdown.

Find **About**, **Credits** and **Contact** below the mode picker and on results. How to play also links to Credits. General feedback can also go to [public GitHub issues](https://github.com/didagu/quizbolt/issues/new). Omit personal information and room codes.

## Game night

Join by link, code or QR even after a match starts. With five seconds or more remaining, new players can answer right away. Otherwise they watch until the next regular question. Their score starts at zero. A finished game freezes the standings, awards and personal recap. New arrivals wait for a rematch. **Return to lobby** preserves the room code and settings.

Use **Party settings** to select Classic, Teams or Together. With Teams, players choose Blue or Gold. Together scores the group's accuracy against a target. Classic can break a tie with up to three reserve questions when available. A TV display counts toward room capacity but cannot answer. It can host a game with two other players. Choose 0, 4, 8 or 15 seconds to read each answer. At 0s the game scores the round and advances immediately when everyone answers or the timer expires. The full review remains available after the game. Hosts can pause the reveal, continue and remove seats. Guests can signal readiness, and everyone can react during reveals. Device sound effects are optional.

**Daily Naija** deals ten shared questions and resets at Lagos midnight. The first finish counts toward your device streak. **Challenge a friend** makes a seven-day link to a finished solo game. It shares the questions and a self-reported target score, without a player name or answer history. Links always point to the public Worker. Locally created rooms and challenges stay local. **My stats** stores progress, category accuracy and recaps in this browser. Practice replays missed questions without a timer. Leaving a live result to practise frees your seat.

The **Originals** edition includes 240 additional questions across [11 packs](content/originals.md). Choose Family favourites for a hand-written family deck. Use **Suggest a question** or **Report question** from review to send feedback privately. See the [moderation workflow](content/moderation.md) for D1 setup, editorial review and publication.

## Custom quizzes

On desktop, Custom solo and the host’s quiz editor open a dialog. Scroll the options while Cancel and Play quiz or Apply settings stay in view. Escape closes the dialog, clearing an active topic search first. On phones, settings open in individual sheets.

Choose **Custom solo** from the home screen or **Edit quiz** as the host in a lobby (**Customize quiz** after a game). Choose 5, 10, 15 or 20 questions and 10, 15, 30 or 60 seconds per question. Solo also supports untimed play. The last submitted solo settings stay in this browser. Quick Play keeps its own timer preference.

Pick any combination of difficulties, categories and up to three topics. Each question must match at least one selection in every active group. For example, Science with Easy and Medium and the Physics topic gives easy or medium science questions tagged Physics. Reset clears all filters.

On mobile, tap **Game settings** to change the length, timer and difficulty. **Done** returns you to the setup screen with your choices. Global has separate **Categories** and **Topics** menus. Naija offers **Quick packs** or **Categories**. In Geography, tap a pack directly on the grid. Select **Play quiz** for solo or **Apply settings** for the room.

Save a named preset to reuse a setup on this device. The setup screen shows fresh and total counts. Returning to a pack reuses its counts on this page until your question history changes. Solo and live games keep separate counts. For Global, choose **Check available questions** to check the current batch on demand. The app checks the actual deck before play. A shorter offer counts matching cards ready for that mode in the current batch, not the entire provider catalog. Accept it or change your settings. Filtered quizzes never substitute unrelated local questions. If nothing is available, broaden the filters, retry later or play without filters. In a room, everyone sees the host's applied settings and any shortage. Only the host can change them or start. Reconnecting preserves the prepared deck.

## Geography

Choose **Custom solo** or **Edit quiz** in a lobby, then **Geography**. The default **World mix** combines all three world question types, even in a five-question game. You can also practise one type at a time.

| Pack | What you see | What you pick |
| --- | --- | --- |
| World flags | A flag | The country or territory |
| Countries | A capital city | The country |
| World capitals | A country | Its capital |
| Nigerian states | A state or state capital | Its matching capital or state |

Both modes include 210 flags from countries and territories. Countries, World capitals and World mix each cover 156 countries with unambiguous capital clues. World mix counts countries and deals just one clue per country in a game. Choose Easy, Medium, Hard or a combination. Clear the difficulty beside the count to see the full pack. Switching to Nigerian states and back keeps your chosen difficulty while editing. The optional Nigerian states pack includes all 36 states in each mode and has no difficulty filter. The Worker supplies the questions and QuizBolt serves the flag images locally, even with `TRIVIA_URL=off`. See the [sources and licenses](content/geography.md).

## Naija Edition

Select **Custom solo** or **Edit quiz** in a lobby, then choose **Naija**. Pick one of five packs or combine categories. The timer, length and difficulty controls work in both editions. Switching editions clears incompatible categories, topics and packs. Quick Play still uses Global.

| Pack | What to expect |
| --- | --- |
| How Nigerian Are You? | A mix across the full Nigerian catalogue |
| Area Boy or Ajebutter? | Pidgin and slang in everyday situations |
| Born in the 90s | Throwback games, TV, music and sporting moments |
| Sabi Your Music? | Artists, releases, credits and awards |
| Japa Chronicles | Moving abroad, travel and diaspora life |

The Worker includes 3,000 questions. Naija games need a connection to QuizBolt but never call the external trivia service. They still work with `TRIVIA_URL=off`. Each prompt belongs to one mode to keep live answer keys out of the solo endpoint. The repository itself is public. A specific filter may have fewer questions available in one mode. The game offers a shorter quiz when necessary.

Edit one question per line in `content/ng/*.jsonl`. Run `npm run questions:validate` for file and line errors or `npm run questions:stats` for the mode split. The dev, start, test and build commands compile the bank automatically. After editing questions during local play, run `npm run questions:compile` to refresh the Worker. See the [Go walkthrough](backend/README.md) for the data format, tests and a first exercise.

Every answer reveal includes a source. See the research notes for [everyday culture](content/ng/culture.md), [music](content/ng/music.md), [film and sport](content/ng/screen.md) and [places, books and institutions](content/ng/knowledge.md). Some records rely on a single secondary source. Recipes, expressions and childhood games can vary by region and household.

## Global questions and licensing

QuizBolt uses [The Trivia API](https://the-trivia-api.com/docs/) for English multiple-choice questions. The [free license](https://the-trivia-api.com/pricing/) is [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). QuizBolt formats categories and text, shuffles choices and shows the source and license in Credits. Commercial use requires separate permission or a different question source. External questions are not individually screened for children. Set `TRIVIA_URL=off` in a local `.dev.vars` file to disable the external provider for Global games.

The searchable topic list uses English names and slugs from [The Trivia API tag registry](https://the-trivia-api.com/v2/tag-registry) under the same license. The local snapshot in `shared/topics.json` omits the ten separate category tags. New provider topics require a snapshot update.

Two instances of the same SQLite Durable Object class cache batches of up to 50 validated cards. Default quizzes have a separate queue. The filtered cache retains the last 16 refreshed combinations, ignoring selection order, game length and timer. Each batch refreshes on demand at most once a minute. Filtered games share a limit of six refresh attempts per rolling minute. A last good batch can cover provider failures for up to 24 hours, subject to eviction. No player data goes to the provider. No API keys or background jobs are required.

A normalized prompt always maps to the same mode. This splits the catalog roughly in half and keeps live keys out of `GET /api/solo`. The room stores the shuffled match before play and shows answers during enabled reveals and in the final review. A host settings submission prepares a deck once. Starting a prepared match, answering and reconnecting require no additional provider requests. A solo start uses one dynamic Worker request. Each refresh writes a batch and filtered refreshes also update a cache index and may evict one entry. These operations count toward the existing free quotas.

Each room and solo device remembers up to 4,096 recently selected question IDs. Solo history persists across reloads when browser storage is available. Room history lasts through rematches and lobby resets. In unfiltered games, unseen local cards fill gaps before any repeats. There are 24 original solo and 12 original live cards. Creating a new room starts fresh history. Enable **Fresh only** to shorten a game instead of repeating questions. When the pool is exhausted, disable **Fresh only** or change filters. During a provider outage, unfiltered games can still use the original decks. Longer live games may offer a shorter match.

## Verification

```sh
npm test
npm run deploy:check
DEMO_CHROME_CHANNEL=chrome npm run test:browser
DEMO_CHROME_CHANNEL=chrome npm run test:deck-flow
DEMO_CHROME_CHANNEL=chrome npm run test:party
DEMO_CHROME_CHANNEL=chrome npm run test:social
DEMO_CHROME_CHANNEL=chrome npm run test:originals
DEMO_CHROME_CHANNEL=chrome npm run test:community
npm run test:moderation
# With the local game running in another terminal
DEMO_CHROME_CHANNEL=chrome npm run demo
DEMO_CHROME_CHANNEL=chrome npm run test:naija
DEMO_CHROME_CHANNEL=chrome npm run test:geography
DEMO_CHROME_CHANNEL=chrome npm run test:nearby
DEMO_CHROME_CHANNEL=chrome npm run test:party-flash
DEMO_CHROME_CHANNEL=chrome npm run test:host-refresh
DEMO_CHROME_CHANNEL=chrome npm run test:stalled-room
npm run test:mobile-topics
DEMO_CHROME_CHANNEL=chrome npm run test:layout
DEMO_CHROME_CHANNEL=chrome npm run test:setup
DEMO_CHROME_CHANNEL=chrome npm run test:ux
```

The catalogue tests check every Naija prompt, fact key, option set, citation format, category, filter and answer mapping. They play all four choices for every question. Source checks are a separate editorial step and do not fetch third-party pages in CI. The Naija browser suite plays mobile solo and two-player matches, including rematches, reconnects, scores and citations on reveals and results. It saves screenshots under `evidence/naija`.

The tests run against a local Worker with isolated storage. The deployment check type-checks browser and Worker code, builds the assets and bundles the Worker without publishing. For bundled Chromium, run `npx playwright install chromium` once and omit the channel variable. Set `DEMO_URL` for another address. The demo reads WebSocket frames in desktop and mobile browser contexts, checks matching deadlines, disconnects and restores the guest, compares scores and exercises both solo modes. Screenshots go in the ignored `evidence/` folder.

The feedback endpoint stores proposals and reports separately in D1. Provision the binding and apply the migration before the first deployment. The public endpoints cannot read the queue. Daily quizzes and solo links use a separate Durable Object binding. Use disposable rooms for hosted verification. Running the hosted social test creates two challenges that expire automatically.

## Playtest logs

Open **Workers & Pages → quizbolt → Observability** in Cloudflare after the deployment. Search for `quiz_start_requested`, `quiz_start_resolved`, or `quiz_finished`. Search for an `attemptId` to see the events for one start. When running Wrangler locally, the same events appear as JSON in the terminal.

- **Requested** counts Quick Play, Custom solo, and host Start actions separately. Merely opening or applying room settings does not count.
- **Resolved** reports whether the attempt started, offered a shorter quiz, found no matches, or failed. When a deck is available, the event can include the available round count and whether the cards came from the provider, local decks, or both. This measures question preparation after pressing Play.
- **Finished** counts a completed quiz once per solo attempt or multiplayer match. A shorter live offer needs another host Start. For solo, accepting a shorter offer keeps the original attempt ID.

Room logs include the first time two players are online, plus rematch, pack, round and repeat counts when a game starts. Solo events are sent from the browser on a best-effort basis and can be lost if the tab closes or the connection fails. For family playtests, treat the counts as approximate. The events omit player names, room codes, session tokens, question text, and answers. Routine request logs are disabled because WebSocket URLs contain room codes.

## Releases

The [GitHub Actions workflow](.github/workflows/quizbolt.yml) runs tests, type checks, a Vite build and a Wrangler dry run on pull requests. Only the current commit on `master` can publish after verification. Production deployments run one at a time. The workflow checks that the public homepage references the expected JavaScript bundle.

For deployment, configure a GitHub environment named `production` restricted to the `master` branch. Store the Cloudflare account ID as the environment variable `CLOUDFLARE_ACCOUNT_ID` and a QuizBolt-only deployment token as the environment secret `CLOUDFLARE_API_TOKEN`. Only the publish step receives these values. Never commit credentials or use a personal Wrangler login in Actions.

For a manual release, verify Workers Free and the target account with the Cloudflare dashboard and `npx wrangler whoami`. Run the verification steps, then `npm run deploy` from the desired revision. A deployment can interrupt active sockets. To verify the live game, run `DEMO_URL=https://quizbolt.didagou.workers.dev DEMO_CHROME_CHANNEL=chrome npm run demo`.

The site is public. Use nicknames and share the room code privately. See [SECURITY.md](SECURITY.md) to report security concerns privately.

### Traffic limits

QuizBolt uses [Cloudflare rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) before it opens rooms or loads decks. Players on a shared network may share an address. To keep a full room able to reconnect, each operation has a separate allowance per client IP and Cloudflare location.

| Operation | Requests per minute |
| --- | ---: |
| Create a room | 12 |
| Join or reconnect | 240 |
| Fetch a solo deck | 60 |
| Search nearby rooms | 60 |
| Send a telemetry event | 240 |

The Worker uses the address only as part of the rate limit key. It does not add it to room data or quiz telemetry. Requests over the limit receive HTTP 429 with a 60-second retry delay. Each connected socket also has a separate allowance of 30 messages per ten-second window. Exceeding it closes that socket.

Cloudflare updates counters asynchronously. These controls reduce bursts, but each dynamic request still reaches the Worker and counts toward account usage. Monitor Workers and Durable Objects usage separately. When deploying a separate copy to the same account, use distinct rate limit namespace IDs in `wrangler.jsonc` to keep counters independent.

### Free quota estimate

A five-round game with four players, each answering once per question, opens four WebSockets. Without reconnects it sends four seat requests, one start and twenty answers. Up to ten question and reveal alarms fire during normal play. Cleanup, rematch countdowns, nearby listings and temporary disconnects can also schedule alarms. Browsers display the remaining time from the shared server deadline. Static assets are free. The service writes one room snapshot per accepted change and also updates its alarm.

[Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) includes 100,000 dynamic requests daily and 10 ms of CPU per invocation. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) includes 100,000 requests, 13,000 GB-seconds, 5 million SQLite rows read and 100,000 rows written daily. Incoming WebSocket messages count at 20:1 for request billing. A continuously active 95-second match at 128 MB would use about 12 GB-seconds before lobby time. Hibernation can reduce that. These are estimates, not measured billing. Exceeding a free quota can interrupt games until reset.
