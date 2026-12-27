# Krikbuzz Live project handoff

This document records the core build and the first optional Phase 9 feature, verified innings highlights on commit `8eed65b`. The phase checklist is the source of truth as work continues. [Progress checklist](PROGRESS.md)

## Where the project stands

Krikbuzz Live is a real-time cricket match centre. It runs a seeded T20 match with fictional players and shows live scores, deliveries, commentary, next-over predictions, a leaderboard, match chat, and Ask the Match. One Express service runs the simulator and serves the React app, HTTP API, and WebSocket from the same URL. [Open the live app](https://krikbuzz-live-yxpv.onrender.com/)

**All eight core phases and the optional innings highlights are live.** The final 360 px checks and 50-viewer benchmark passed. Further Phase 9 features are optional.

All 47 tests and the production build passed for the highlights release. In the Phase 8 benchmark, 50 viewers received all 600 expected deliveries, with estimated p95 latency of 244 ms and a 374 ms maximum including clock uncertainty. [Highlights CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52086721464) · [Phase 8 benchmark](WALKTHROUGH.md#final-verification-on-render)

## What happened by phase

| Phase | Work delivered | Verification |
| --- | --- | --- |
| 1 · Scaffold and deploy | Set up Express, React/Vite/Tailwind, TypeScript, health, SQL migrations, GitHub Actions, and a Render Free Blueprint. The initial migration created the app schema and seeded `demo` with status `live`. | Tested repeat and concurrent migrations against PostgreSQL 17. Confirmed the hosted database seed and HTTPS health response. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51932592190) |
| 2 · Simulator and scorecard | Added a seeded T20 simulator, persisted delivery history, a shared scorecard, match listing, and HTTP replay. Set up a scoped Supabase runtime login, session pooler, and certificate verification. | Tested rollback, concurrent writes, restart recovery, scoring, and retention. Verified the live scorecard and hosted database connection. Seven tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51934703298) |
| 3 · Realtime | Added the WebSocket hub, replay buffer, heartbeat, send limits, live ball feed, browser reconnects, and a load-test script. | At 360 px the live UI worked. In a 30-second run, 50 viewers received all 650 expected deliveries with zero misses, duplicates, or out-of-order messages. Estimated p95 was 151 ms. The slowest delivery was bounded at 484 ms including clock uncertainty. A separate reconnect replayed both missed balls. Ten tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51938701121) |
| 4 · Authentication | Added bcrypt signup and login, verified bearer tokens, login throttling, fan and admin roles, and an admin control to advance the simulator. Applied the scoped user grants in Supabase after authorization. | At 360 px the admin signed in, advanced a live delivery, and logged out. The live simulator endpoint returned `401` when signed out. Local tests checked fan `403` and login `429`. Fourteen tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51966858807) |
| 5 · Predictions | Added next-over picks, first-attempt locking, transactional scoring, and a public live leaderboard. Applied the scoped prediction grants in Supabase after authorization. | Local checks covered illegal first deliveries, extras, partial overs, voids, retries, rollback, and tie order. At 360 px, a test fan submitted a pick by keyboard and earned 10 points without a reload. Eighteen tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51968890651) |
| 6 · Chat and moderation | Added public chat history, signed-in posting, a sliding-window throttle, word-list moderation, Groq and Gemini adapters, a two-second moderation deadline, and live chat. Applied the scoped chat grants in Supabase after authorization. Configured dedicated free-tier keys and request caps for Groq and Gemini. | At 360 px, a signed-out viewer received a fan’s message without reloading. A word-list rejection stayed out of history and the feed. Both providers rejected separate live messages that passed the word list. Twenty-three tests and the latest build passed. [Latest CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52056134721) |
| 7 · Commentary and Ask the Match | Added immediate ball commentary, a persisted cache filled in background batches, and an Ask box backed by current-cycle facts. Applied the scoped commentary cache grant in Supabase. | At 360 px, a keyboard-submitted answer matched the scorecard and a prediction question was declined. Verified a 20-position cache batch, 375 deliveries with valid replay commentary across two cycles, and three sequenced WebSocket deliveries with commentary. Forty-two tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52057814822) |
| 8 · Polish and final checks | Added keyboard section links, targeted score announcements, focus retention, stable account transitions, and an integration check spanning auth, socket replay, prediction settlement, and Ask. Completed the setup, architecture, and walkthrough docs. | Verified the full 360 px review and the 50-viewer benchmark with all 600 expected frames and zero misses, duplicates, or disconnects. Forty-three tests and the build passed. [Verification details](WALKTHROUGH.md#final-verification-on-render) |
| 9 · Innings highlights | Added three verified highlights for the latest completed innings, with template fallback and reuse across repeated cycles. | The live API matched recorded balls, and all three highlights fit at 360 px. Forty-seven tests and the build passed. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52086721464) |

The public leaderboard contains the **Krikbuzz Demo Fan** test entry with 10 points. The public chat contains a benign smoke-test message from **Krikbuzz Chat Test**.

## How the live app works

### Match data and reconnects

- The simulator runs one fixed T20 match, starts a new `cycle` at the end, and attempts a delivery every 2.5 seconds while the service is awake. Sequences increase across innings, cycles, and restarts.
- PostgreSQL holds the last committed position. The simulator takes a match lock and commits each delivery before broadcasting it. It keeps the newest 5,000 deliveries and every delivery in the active cycle.
- The server and browser use the same scorecard function. Wides and no-balls count toward runs while leaving the legal ball count unchanged. Overs and attempted deliveries are one-based.
- On a WebSocket reconnect, the client sends its last ball `seq`. The server buffers new deliveries during replay, sends committed balls after that sequence, and flushes the buffer in order. A connection without `since` receives new balls only. The browser refreshes the score snapshot when retained history can no longer fill a gap.
- Ball frames have `type: "ball"`, a sequence, and `sentAt` in Unix milliseconds. Leaderboard and chat frames have their own types. The client refreshes recent chat and standings after reconnecting.

### Commentary and grounded answers

- Every ball has a commentary template computed from its committed data. A background job adds verified phrasings for up to 20 fixed match positions at a time. It stores accepted lines by match, innings, over, and delivery and reuses them between cycles. HTTP and WebSocket replay include the line. Later `commentary` events update the displayed line without advancing the ball cursor.
- Ask maps supported questions to an intent and computes the answer from the latest committed cycle. The provider can choose among equivalent, code-verified phrasings. An exact validation check covers each name, number, and relationship between them. A deterministic phrasing is returned on a timeout or invalid response.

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
| `GET /api/matches/demo/innings-summary` | Public | `{summary}` with the cycle, innings, team, and three highlights, or `null` before the first innings ends |
| `/ws?matchId=<id>&since=<seq>` | Public WebSocket | `ball`, `leaderboard`, `chat`, and `commentary` event types |
| `POST /api/matches/:id/ask` | Bearer token | `{question}` → `200` and `{answer}` grounded in the current cycle |

Protected endpoints return `401` without valid auth. An authenticated fan receives `403` on the admin route. Unknown matches return `404`. Preserve these routes, field names, and status values for the external tests.

## Hosting, code, and configuration

| Area | Location or current setup |
| --- | --- |
| Repository and CI | `main`, with the verified Node version pinned to 26.15.1. CI uses Vitest, Supertest, and disposable PostgreSQL 17. [GitHub repository](https://github.com/adeshrbhat/krikbuzz-live) |
| Production | Render Free in Virginia, connected to `main`. The Blueprint runs the production build and checks `/api/health`. Free-tier idle sleep pauses the simulator, which resumes from the last committed delivery. [Render dashboard](https://dashboard.render.com/web/srv-dcnp53cipgvc73d988a0/deploys) · [Public health endpoint](https://krikbuzz-live-yxpv.onrender.com/api/health) |
| Database | Supabase in Virginia. Render connects through the session pooler as `krikbuzz_runtime`, using TLS with `sslmode=verify-full` and the project CA. App tables are in the private `krikbuzz` schema. [Supabase project](https://supabase.com/dashboard/project/gedbmdczyffjndowqspn) |
| Schema and grants | `001_initial.sql` creates `users`, `matches`, `balls`, `predictions`, `chat_messages`, and `commentary_cache`. Migrations `002`–`005` grant the runtime login only the operations needed for auth, picks, chat, and commentary. A migration ledger records applied files. [Migration directory](../server/migrations/) |
| Server and client | HTTP routes live in `server/app.ts`, simulation in `server/demo-match.ts` and `server/simulator.ts`, real-time delivery in `server/websocket.ts`, and provider calls in `server/llm.ts`. React screens and the reconnecting client live in `client/src`. Shared types and scorecard logic live in `shared`. |
| Gemini | `gemini-3.5-flash-lite` is configured on Render using a dedicated key on a free project. The verified quota is 15 requests/minute, 250,000 input tokens/minute, and 500 requests/day. The app caps requests at 15/minute and 500/day for this model. [Google AI Studio limits](https://aistudio.google.com/rate-limit) |
| Groq | `openai/gpt-oss-20b` is the verified primary model on Render. The free organization showed 10 requests/minute, 100 requests/day, 8,000 tokens/minute, and 200,000 tokens/day. The app caps requests at 10/minute and 100/day for this model. [Groq limits](https://console.groq.com/docs/rate-limits) |

Use the database owner to apply migrations before deploying code that depends on them. The app uses the scoped runtime login. Keep credentials in local `.env` or Render’s protected settings. [Setup guide](../README.md) · [Environment template](../.env.example)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Local connection or Render’s scoped Supabase pooler connection |
| `TEST_DATABASE_URL` | Fresh, disposable PostgreSQL database for integration tests |
| `JWT_SECRET` | Required signing secret of at least 32 bytes |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional seeded admin account |
| `NODE_EXTRA_CA_CERTS` | Render’s certificate path `/etc/secrets/supabase-ca.crt` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Configured primary provider credentials and model |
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

The finished app’s benchmark results and the design estimates for larger audiences are in the walkthrough. [Benchmark results](WALKTHROUGH.md#final-verification-on-render) · [Architecture](ARCHITECTURE.md)

## What to do next

The core app is ready to use or share. The walkthrough includes the fan and admin flows, mobile checks, and measured load-test results. [Live app](https://krikbuzz-live-yxpv.onrender.com/) · [Walkthrough](WALKTHROUGH.md)

### Phase 9 · Optional enhancements

**Innings highlights are complete.** The live score view shows three facts from the latest completed innings. The provider can select a verified wording, and the app supplies the same facts from a template when needed.

The other optional features are an offline scorecard PWA, wicket push notifications, voice Ask, and Redis-backed live delivery gated by `REDIS_URL` with a single active simulator.

## Working agreement

Work one phase at a time. Run the checks, fix failures, commit, report evidence and any remaining gaps, and wait for explicit approval before starting the next phase. Keep free-tier resources and current environment documentation. Store secrets outside Git and preserve the public contract. [Repository instructions](../AGENTS.md)
