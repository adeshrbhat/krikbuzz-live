# Krikbuzz Live progress

| Phase | Deliverable | Status |
| --- | --- | --- |
| 1 | Scaffold, health endpoint, migrations, CI, free Render deploy | Complete and verified |
| 2 | Simulator, scorecard, matches and balls API | Complete and verified |
| 3 | WebSocket hub, replay, live UI, load test | Complete and verified |
| 4 | Auth and roles | Complete and verified |
| 5 | Predictions and leaderboard | Complete and verified |
| 6 | Chat and moderation | Complete and verified |
| 7 | Commentary and Ask the match | Complete and verified |
| 8 | UI polish, accessibility, integration tests, docs, live load test | Complete and verified |
| 9 | Conditional enhancements | Innings highlights complete and verified |

## Phase 1 checklist

- [x] Add the Express service, React/Vite/Tailwind shell, and health endpoint.
- [x] Add the initial PostgreSQL migration and live `demo` record.
- [x] Add CI and a free Render Blueprint.
- [x] Verify the health contract and production HTTP on Node.js 26.15.1.
- [x] Verify concurrent migration runs, a repeat run, and the live seed on local PostgreSQL 17.
- [x] Apply the migration to Supabase and verify the six tables, migration ledger, and live demo seed.
- [x] Verify GitHub Actions on the Phase 1 deployment commit.
- [x] Verify the public app and exact health response over HTTPS on Render Free.

Supabase and Render are in Virginia.

[Live app](https://krikbuzz-live-yxpv.onrender.com/) · [Health endpoint](https://krikbuzz-live-yxpv.onrender.com/api/health) · [Deployment CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51932592190)

## Phase 2 checklist

- [x] Build the seeded simulator and store each delivery before returning it.
- [x] Add match and ball replay endpoints, a shared scorecard, and a score snapshot.
- [x] Verify cricket scoring, database rollback, concurrent ball writes, restart recovery, and retention.
- [x] Verify the deployed simulator against the hosted database and check the scorecard in a browser.

The seven tests and production build passed on Node.js 26.15.1. Render connects to the Supabase session pooler using the scoped `krikbuzz_runtime` role and the project's CA certificate. [Phase 2 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51934703298)

## Phase 3 checklist

- [x] Add post-commit WebSocket delivery, buffered replay, heartbeat, and send limits.
- [x] Add a live scorecard, delivery feed, and reconnect handling.
- [x] Add a 50-viewer load-test script.
- [x] Verify replay during reconnect, including a delivery arriving during replay.
- [x] Verify the deployed UI at 360 px and the 50-viewer load target.

The 30-second run against Render received all 650 expected deliveries across 50 viewers, with zero misses, duplicates, or out-of-order messages. Estimated p95 delivery latency was 151 ms. The slowest delivery was bounded at 484 ms including clock uncertainty. A separate live reconnect resumed at the next sequence and replayed both missed balls. All 10 tests and the production build passed. [Phase 3 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51938701121)

## Phase 4 checklist

- [x] Add bcrypt signup and login, verified bearer tokens, and login rate limiting.
- [x] Seed the configured admin and gate manual simulation on the stored role.
- [x] Add accessible login, signup, logout, and an admin control to the scorecard.
- [x] Verify auth and role failures and run tests against disposable PostgreSQL.
- [x] Apply hosted permissions, configure Render secrets, and verify the live auth flow.

All 14 tests and the production build passed. On Render, the admin signed in at 360 px, advanced a ball that appeared in the live feed, and logged out. The live simulator endpoint rejects signed-out requests with 401. The local integration tests verify fan requests receive 403 and the login throttle returns 429. [Phase 4 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51966858807)

## Phase 5 checklist

- [x] Add authenticated picks, first-delivery locking, and idempotent over settlement.
- [x] Add the public leaderboard, live updates, and prediction card.
- [x] Verify API errors, extras, partial overs, voided picks, settlement rollback, and live delivery locally.
- [x] Apply the scoped Supabase migration and verify the runtime permissions.
- [x] Verify deployed predictions and leaderboard at 360 px.

All 18 tests and the production build passed on Node.js 26.15.1. The restricted database role passed insert, settlement, and leaderboard checks. Render deployed `b568dbd`. At 360 px, a test fan submitted a pick by keyboard, received 10 points in the live leaderboard without reloading, and stayed visible in the public standings after logout. [Phase 5 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51968890651)

## Phase 6 checklist

- [x] Add public match chat history and authenticated posting with a sliding-window limit.
- [x] Add word-list moderation, Groq and Gemini adapters, and live chat UI.
- [x] Verify validation, moderation, quota fallback, persistence, and live chat delivery locally.
- [x] Apply and verify the scoped Supabase chat migration.
- [x] Configure and verify Gemini moderation on Render.
- [x] Configure and verify Groq moderation on Render.
- [x] Check chat at 360 px and verify production delivery, history, and word-list moderation.

All 22 tests and the production build passed for `15fbbd8`. At 360 px, a fan sent a message by keyboard and a separate signed-out viewer received it live. Reloading confirmed the approved message was saved and the rejected message was absent. [Phase 6 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51970668644)

Gemini 3.5 Flash-Lite rejected a live test message that passed the word list. The Google AI Studio dashboard recorded the request and showed a free project quota of 15 requests per minute, 250,000 input tokens per minute, and 500 requests per day.

Groq `openai/gpt-oss-20b` is the primary provider in production, with Gemini configured as backup. Groq's free project recorded the call and Render logged a validated response from `api.groq.com`. The live chat rejected the test phrase and it stayed absent from public history after reload. Render records the provider hostname on a validated result. The active Groq base limits were 10 requests per minute and 100 requests per day. All 23 tests and the build passed. Provider failover was tested with simulated responses. [Phase 6 provider verification CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52056134721)

## Phase 7 checklist

- [x] Add immediate ball commentary, background batches, caching by match position, and replay.
- [x] Add authenticated Ask with current-cycle facts, verified phrasings, and the Ask box.
- [x] Verify grounding, replay, background isolation, caching, and the API on PostgreSQL.
- [x] Apply and verify the scoped hosted commentary migration.
- [x] Verify commentary and Ask on Render at 360 px.

All 42 tests and the production build passed. At 360 px, a signed-in fan submitted a score question by keyboard and received a verified phrasing that matched the live scorecard. An unsupported prediction question received an explanation, and signed-out Ask returned `401`. Supabase recorded a 20-position Groq commentary batch. The public replay returned 375 deliveries with valid commentary, including 40 generated phrasings across two cycles. A WebSocket resumed at `3869` and delivered `3869`, `3870`, and `3871` in order with commentary. The cache fills progressively while the service runs. [Phase 7 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52057814822)

## Phase 8 checklist

- [x] Add section navigation and polish score announcements, control focus, and account transitions.
- [x] Add an integration check for signed-in picks, socket reconnect, settlement, and Ask.
- [x] Finalize the README and add the architecture and walkthrough.
- [x] Verify the full suite and mobile loading, empty, error, and reconnect states with the built UI at 360 px.
- [x] Verify the live keyboard and account flows at 360 px.
- [x] Run the 50-viewer benchmark against the finished app on Render.

All 43 tests and the production build passed. The 360 px review verified keyboard navigation, visible focus, a single chat and Ask section after account changes, and prediction focus across an over change. The deployed `5aad8e8` build delivered all 600 expected frames to 50 viewers over 30 seconds with zero misses, duplicates, out-of-order frames, invalid messages, or disconnects. Estimated p95 was 244 ms, and the slowest delivery was bounded at 374 ms including clock uncertainty. [Phase 8 CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52059427066) · [Verification details](WALKTHROUGH.md#final-verification-on-render)

## Phase 9 · Innings highlights

- [x] Build three verified highlights from the latest completed innings.
- [x] Show the summary in the score view with a deterministic fallback.
- [x] Verify grounded phrasing, cycle rollover, caching, and the public endpoint.
- [x] Verify the deployed mobile summary against recorded match data.

All 47 tests and the production build passed. The live endpoint returned three highlights that matched the committed delivery replay. At 360 px, the public score view showed all three without horizontal overflow. [CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52086721464)

The offline scorecard, wicket notifications, voice Ask, and Redis-backed live delivery are separate optional features.

## Contract assumptions for later phases

- Ball replay uses an exclusive nonnegative integer `since` cursor. When omitted, HTTP returns retained history and WebSocket streams new balls only. If a cursor predates retention, replay starts at the oldest retained ball. The simulator will keep the newest 5,000 demo balls and every ball in the current cycle.
- Overs and deliveries are one-based. Delivery counts attempted balls within an over, including wides and no-balls. The legal flag determines progress toward six legal balls.
- For response shapes left open by the spec, use `{matches}` and `{leaderboard}` envelopes, and camelCase JSON fields such as `batRuns` and `extraType`. A WebSocket ball adds `type: "ball"` and `sentAt` in Unix milliseconds. Unknown match IDs return 404.
- Read-only match data and the WebSocket are public. Bearer auth applies to the match POST actions. Successful signup, prediction, and chat creation return 201. Successful login, Ask, and simulate return 200.
- The `demo` match stays `live` across cycles. Render's idle sleep and restarts interrupt the in-process timer. Restart resumes from the last persisted ball.
