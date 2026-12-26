# Krikbuzz Live project handoff

This document records the build through the deployed Gemini moderation update, commit `eae3418`. The phase checklist is the source of truth as work continues. [Progress checklist](PROGRESS.md)

## Where the project stands

Krikbuzz Live is a real-time cricket match centre. It runs a seeded T20 match with fictional players and shows live scores, deliveries, next-over predictions, a leaderboard, and match chat. One Express service runs the simulator and serves the React app, HTTP API, and WebSocket from the same URL. [Open the live app](https://krikbuzz-live-yxpv.onrender.com/)

**Phases 1–5 are complete. Phase 6 chat is live, with Gemini moderation verified in production. Groq setup and production verification are the remaining Phase 6 work.** Phases 7 and 8 are required after that. Phase 9 is conditional.

The code and quota changes in `eae3418` deployed on Render. All 23 tests and the production build passed. A live test message that passed the word list was rejected by Gemini, and Google AI Studio recorded the request. [Latest verified commit](https://github.com/adeshrbhat/krikbuzz-live/commit/eae3418abb69b659506a5fcbc17c85324e00dcd7) · [Latest CI run](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51972284036)

## What happened by phase

| Phase | Work delivered | Verification |
| --- | --- | --- |
| 1 · Scaffold and deploy | Set up Express, React/Vite/Tailwind, TypeScript, health, SQL migrations, GitHub Actions, and a Render Free Blueprint. The initial migration created the app schema and seeded `demo` with status `live`. | Tested repeat and concurrent migrations against PostgreSQL 17. Confirmed the hosted database seed and HTTPS health response. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51932592190) |
| 2 · Simulator and scorecard | Added a seeded T20 simulator, persisted delivery history, a shared scorecard, match listing, and HTTP replay. Set up a scoped Supabase runtime login, session pooler, and certificate verification. | Tested rollback, concurrent writes, restart recovery, scoring, and retention. Verified the live scorecard and hosted database connection. Seven tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51934703298) |
| 3 · Realtime | Added the WebSocket hub, replay buffer, heartbeat, send limits, live ball feed, browser reconnects, and a load-test script. | At 360 px the live UI worked. In a 30-second run, 50 viewers received all 650 expected deliveries with zero misses, duplicates, or out-of-order messages. Estimated p95 was 151 ms. The slowest delivery was bounded at 484 ms including clock uncertainty. A separate reconnect replayed both missed balls. Ten tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51938701121) |
| 4 · Authentication | Added bcrypt signup and login, verified bearer tokens, login throttling, fan and admin roles, and an admin control to advance the simulator. Applied the scoped user grants in Supabase after authorization. | At 360 px the admin signed in, advanced a live delivery, and logged out. The live simulator endpoint returned `401` when signed out. Local tests checked fan `403` and login `429`. Fourteen tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51966858807) |
| 5 · Predictions | Added next-over picks, first-attempt locking, transactional scoring, and a public live leaderboard. Applied the scoped prediction grants in Supabase after authorization. | Local checks covered illegal first deliveries, extras, partial overs, voids, retries, rollback, and tie order. At 360 px, a test fan submitted a pick by keyboard and earned 10 points without a reload. Eighteen tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51968890651) |
| 6 · Chat and moderation | Added public chat history, signed-in posting, a sliding-window throttle, word-list moderation, Groq and Gemini adapters, a two-second moderation deadline, and live chat. Applied the scoped chat grants in Supabase after authorization. Configured and deployed a dedicated Gemini free-tier key and request caps. | At 360 px, a signed-out viewer received a fan’s message without reloading. The message persisted and a word-list rejection stayed out of history and the feed. Gemini rejected a separate live message beyond the word list. Groq passed simulated provider tests and awaits a live account setup. Twenty-three tests and the latest build passed. [Latest CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51972284036) |

The public leaderboard contains the **Krikbuzz Demo Fan** test entry with 10 points. The public chat contains a benign smoke-test message from **Krikbuzz Chat Test**.

## How the live app works

### Match data and reconnects

- The simulator runs one fixed T20 match, starts a new `cycle` at the end, and attempts a delivery every 2.5 seconds while the service is awake. Sequences increase across innings, cycles, and restarts.
- PostgreSQL holds the last committed position. The simulator takes a match lock and commits each delivery before broadcasting it. It keeps the newest 5,000 deliveries and every delivery in the active cycle.
- The server and browser use the same scorecard function. Wides and no-balls count toward runs while leaving the legal ball count unchanged. Overs and attempted deliveries are one-based.
- On a WebSocket reconnect, the client sends its last ball `seq`. The server buffers new deliveries during replay, sends committed balls after that sequence, and flushes the buffer in order. A connection without `since` receives new balls only. The browser refreshes the score snapshot when retained history can no longer fill a gap.
- Ball frames have `type: "ball"`, a sequence, and `sentAt` in Unix milliseconds. Leaderboard and chat frames have their own types. The client refreshes recent chat and standings after reconnecting.

### Accounts, picks, and chat

- Visitors can watch without signing in. Signup creates a `fan`. The configured `admin` can manually advance one to 30 deliveries, using the same queue as the simulator. Bearer tokens last 12 hours. The browser keeps them in memory, so a reload or logout ends its session. Login allows five attempts per IP per minute.
- Signed-in users pick `0-5`, `6-10`, or `11+` runs for the next eligible over. The server chooses the cycle. The first attempted delivery locks the over, including a wide or no-ball. At over 20, the target moves to over 1 of the next innings or cycle.
- Exact picks earn 10 points, adjacent picks earn 3, and opposite picks earn 0. Extras count, a played partial over scores, and unplayed overs are void. Settlement is idempotent and shares the closing ball’s transaction. The leaderboard totals scored picks across cycles, then breaks ties by ascending user ID.
- Chat accepts a trimmed single line of 1–280 characters. Five valid submissions per user per rolling 10 seconds include submissions rejected by moderation. The UI renders names and messages as text. Accepted messages are saved before broadcast and the latest 50 are available on reload.
- The word list runs first. Configured Groq and Gemini calls share one two-second deadline, with Groq as primary when configured. Failed, rate-limited, or unusable provider results fall back to the word list. Rejected chat returns `422` before saving or broadcasting.

## API and WebSocket contract

| Method and path | Access | Body or response |
| --- | --- | --- |
| `GET /api/health` | Public | `200`, `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | `{email,password,name}` → `201` and `{token,user}` |
| `POST /api/auth/login` | Public | `{email,password}` → `200` and `{token,user}` |
| `GET /api/matches` | Public | `{matches}` includes the live `demo` scorecard and sequence bounds |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{balls}` in ascending order, exclusively after `since`. Omit the cursor for retained history. |
| `POST /api/matches/:id/simulate` | Admin bearer token | Optional `{count}` from 1 to 30, default 1 → `200` and `{balls}` |
| `POST /api/matches/:id/predictions` | Bearer token | `{innings,over,bucket}` → `201` and `{prediction}`. Locked or duplicate picks return `409`. |
| `GET /api/matches/:id/leaderboard` | Public | `{leaderboard}` with `userId`, `name`, and `points` |
| `POST /api/matches/:id/chat` | Bearer token | `{text}` → `201` and `{message}`. Invalid text returns `400`, abuse returns `422`, and throttled requests return `429` with `Retry-After`. |
| `GET /api/matches/:id/chat` | Public | `{messages}` with `id`, `name`, `text`, and `createdAt` |
| `/ws?matchId=<id>&since=<seq>` | Public WebSocket | `ball`, `leaderboard`, and `chat` event types |
| `POST /api/matches/:id/ask` | Planned bearer token | Phase 7 reserves `{question}` → `200` and `{answer}`. |

Protected endpoints return `401` without valid auth. An authenticated fan receives `403` on the admin route. Unknown matches return `404`. Preserve these routes, field names, and status values for the external tests.

## Hosting, code, and configuration

| Area | Location or current setup |
| --- | --- |
| Repository and CI | `main`, with the verified Node version pinned to 26.15.1. CI uses Vitest, Supertest, and disposable PostgreSQL 17. [GitHub repository](https://github.com/adeshrbhat/krikbuzz-live) |
| Production | Render Free in Virginia, connected to `main`. The Blueprint runs the production build and checks `/api/health`. Free-tier idle sleep pauses the simulator, which resumes from the last committed delivery. [Render dashboard](https://dashboard.render.com/web/srv-dcnp53cipgvc73d988a0/deploys) · [Public health endpoint](https://krikbuzz-live-yxpv.onrender.com/api/health) |
| Database | Supabase in Virginia. Render connects through the session pooler as `krikbuzz_runtime`, using TLS with `sslmode=verify-full` and the project CA. App tables are in the private `krikbuzz` schema. [Supabase project](https://supabase.com/dashboard/project/gedbmdczyffjndowqspn) |
| Schema and grants | `001_initial.sql` creates `users`, `matches`, `balls`, `predictions`, `chat_messages`, and `commentary_cache`. `002_auth_grants.sql`, `003_prediction_grants.sql`, and `004_chat_grants.sql` grant the runtime login only the operations needed for auth, picks, and chat. A migration ledger records applied files. [Migration directory](../server/migrations/) |
| Server and client | HTTP routes live in `server/app.ts`, simulation in `server/demo-match.ts` and `server/simulator.ts`, real-time delivery in `server/websocket.ts`, and provider calls in `server/llm.ts`. React screens and the reconnecting client live in `client/src`. Shared types and scorecard logic live in `shared`. |
| Gemini | `gemini-3.5-flash-lite` is configured on Render using a dedicated key on a free project. The verified quota is 15 requests/minute, 250,000 input tokens/minute, and 500 requests/day. The app caps requests at 15/minute and 500/day for this model. [Google AI Studio limits](https://aistudio.google.com/rate-limit) |
| Groq | `openai/gpt-oss-20b` is supported by the adapter and is the intended primary model. The published free limit is 10 requests/minute and 100 requests/day, which the app caps for that model. The live service is waiting for a dedicated key and a production check. [Groq limits](https://console.groq.com/docs/rate-limits) |

Use the database owner to apply migrations before deploying code that depends on them. The app uses the scoped runtime login. Keep credentials in local `.env` or Render’s protected settings. [Setup guide](../README.md) · [Environment template](../.env.example)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Local connection or Render’s scoped Supabase pooler connection |
| `TEST_DATABASE_URL` | Fresh, disposable PostgreSQL database for integration tests |
| `JWT_SECRET` | Required signing secret of at least 32 bytes |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional seeded admin account |
| `NODE_EXTRA_CA_CERTS` | Render’s certificate path `/etc/secrets/supabase-ca.crt` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Pending primary provider credentials and model |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Configured Gemini credentials and model |
| `PORT` | Local default 3000. Render sets its own port. |

## How to run and verify

Use Node.js 26.15.1. Copy `.env.example` to `.env` and configure a local database and signing secret. Set `TEST_DATABASE_URL` in your shell to the same freshly migrated, disposable test database when running the full suite. The integration tests change test data and constraints, so use a disposable database for them.

```sh
npm ci
npm run db:migrate
npm test
npm run build
npm start
```

`npm run dev` and `npm run dev:client` run the Express and Vite development servers in separate terminals. The load test below opens 50 clients for 30 seconds and checks delivery latency, sequence gaps, and duplicates.

```sh
npm run load:test -- https://krikbuzz-live-yxpv.onrender.com 30
```

The published load result is from Phase 3. The end-to-end load test on the finished app remains part of Phase 8.

## What to do next

### Finish Phase 6 now

1. Finish signing into Groq with the account you want to use for this project. At the last check, the Groq tab was waiting for the user to select a Google account. [Groq key dashboard](https://console.groq.com/keys)
2. Create a dedicated free-tier key. In Render, add it as `GROQ_API_KEY` and set `GROQ_MODEL` to `openai/gpt-oss-20b`. Keep the existing Gemini settings for fallback. Save and verify the deployment succeeds. [Render environment](https://dashboard.render.com/web/srv-dcnp53cipgvc73d988a0/env)
3. Verify the deployed app’s primary Groq path with a chat moderation check and confirm usage on the Groq side. The tests already exercise quota fallback, provider errors, and the shared deadline with simulated responses. Report live checks separately from those tests.
4. Record the evidence in `docs/PROGRESS.md`, mark Phase 6 complete, and wait for approval to start Phase 7.

### Phase 7 · AI commentary and Ask the Match

- Produce a line of commentary from each committed ball’s data. Serve a deterministic template immediately while background jobs generate lines in batches of 20 for the fixed demo. Cache generated lines by innings, over, and delivery and reuse them between cycles. Validate names, numbers, and outcomes. Keep generation away from the delivery path, including when a provider is slow or unavailable.
- Include commentary in ball replay and use a separate `commentary` event type for live commentary updates. Preserve the existing ball payload fields and ball sequencing.
- Implement the signed-in `POST /api/matches/:id/ask` route and an Ask box. Support score, top scorer, top wicket-taker, run rate, batter or bowler figures, last over, extras, and target. Derive the facts in code from the current cycle’s stored balls, give the model those facts to phrase, and validate every number and name in its answer. Use a template if the answer fails validation, the provider errors, or the request times out. Explain when predictions, opinions, or other matches cannot be answered from the match data.
- Treat questions and chat as untrusted input. Reuse the provider interface and quota handling. Add tests for invented names and numbers, unsupported questions, timeout and quota fallback, and the Ask contract. Verify the feature on Render before closing the phase.

### Phase 8 · Polish, integration tests, and documentation

- Review the full UI at 360 px, including loading, empty and error states, reconnect status, keyboard and focus behavior, labels, contrast, and live announcements. Cover scorecard, delivery feed, auth, prediction lock state, leaderboard, chat, and Ask.
- Complete API, auth, and WebSocket contract tests. Rerun the 50-viewer load test on the full deployed app and report actual misses, duplicates, and latency against the one-second target.
- Finalize `README.md` and create `docs/ARCHITECTURE.md` and `docs/WALKTHROUGH.md`. Explain how clients recover missed balls, how answer validation prevents invented statistics, and where the architecture would bottleneck at 100,000 fans. Distinguish the measured 50-viewer result from the 100,000-fan design discussion.

### Phase 9 · Optional enhancements

Consider this phase only after the core phases pass and the user approves. The original options are an AI innings summary with three highlights, Redis pub/sub gated by `REDIS_URL` with a single simulator, an offline scorecard PWA, wicket push notifications, and voice Ask.

## Working agreement

Work one phase at a time. Run the checks, fix failures, commit, report evidence and any remaining gaps, and wait for explicit approval before starting the next phase. Keep free-tier resources and current environment documentation. Store secrets outside Git and preserve the public contract. [Repository instructions](../AGENTS.md)
