# Krikbuzz Live progress

| Phase | Deliverable | Status |
| --- | --- | --- |
| 1 | Scaffold, health endpoint, migrations, CI, free Render deploy | Complete and verified |
| 2 | Simulator, scorecard, matches and balls API | Verified locally. Render deploy pending. |
| 3 | WebSocket hub, replay, live UI, load test | Pending |
| 4 | Auth and roles | Pending |
| 5 | Predictions and leaderboard | Pending |
| 6 | Chat and moderation | Pending |
| 7 | Commentary and Ask the match | Pending |
| 8 | UI polish, accessibility, integration tests, docs, live load test | Pending |
| 9 | Conditional enhancements | Pending |

## Phase 1 checklist

- [x] Add the Express service, React/Vite/Tailwind shell, and health endpoint.
- [x] Add the initial PostgreSQL migration and live `demo` record.
- [x] Add CI and a free Render Blueprint.
- [x] Verify the health contract and production HTTP on Node.js 26.15.1.
- [x] Verify concurrent migration runs, a repeat run, and the live seed on local PostgreSQL 17.
- [x] Apply the migration to Supabase and verify the six tables, migration ledger, and live demo seed.
- [x] Verify GitHub Actions on the Phase 1 deployment commit.
- [x] Verify the public app and exact health response over HTTPS on Render Free.

Supabase and Render are in Virginia. Render stores the session-pooler URI as `DATABASE_URL`. The phase 2 simulator will be the first deployed process to use that connection.

[Live app](https://krikbuzz-live-yxpv.onrender.com/) · [Health endpoint](https://krikbuzz-live-yxpv.onrender.com/api/health) · [Deployment CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/51932592190)

## Phase 2 checklist

- [x] Build the seeded simulator and store each delivery before returning it.
- [x] Add match and ball replay endpoints, a shared scorecard, and a score snapshot.
- [x] Verify cricket scoring, database rollback, concurrent ball writes, restart recovery, and retention.
- [ ] Verify the deployed simulator against the hosted database.

## Contract assumptions for later phases

- Ball replay uses an exclusive nonnegative integer `since` cursor. When omitted, HTTP returns retained history and WebSocket streams new balls only. If a cursor predates retention, replay starts at the oldest retained ball. The simulator will keep the newest 5,000 demo balls and every ball in the current cycle.
- Overs and deliveries are one-based. Delivery counts attempted balls within an over, including wides and no-balls. The legal flag determines progress toward six legal balls.
- For response shapes left open by the spec, use `{matches}` and `{leaderboard}` envelopes, and camelCase JSON fields such as `batRuns` and `extraType`. A WebSocket ball is the same ball record with `type: "ball"`. Unknown match IDs return 404.
- Read-only match data and the WebSocket are public. Bearer auth applies to the match POST actions. Successful signup, prediction, and chat creation return 201. Successful login, Ask, and simulate return 200.
- The `demo` match stays `live` across cycles. Render's idle sleep and restarts interrupt the in-process timer. Restart resumes from the last persisted ball.
