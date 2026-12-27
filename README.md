# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre. One Express service runs the demo simulator and serves the live scores, commentary, predictions, leaderboard, chat, Ask the Match, innings highlights, and their APIs. [Live app](https://krikbuzz-live-yxpv.onrender.com/) · [Live health endpoint](https://krikbuzz-live-yxpv.onrender.com/api/health)

## Feature status

| Feature | Status |
| --- | --- |
| Live scorecard, ball replay, and WebSocket reconnect | Live |
| Fan signup, login, and admin-controlled simulation | Live |
| Next-over predictions and leaderboard | Live |
| Moderated chat and public chat history | Live |
| Ball commentary, grounded Ask, and three innings highlights | Live |
| Offline scorecard, wicket notifications, voice Ask, and Redis fan-out | Optional and planned |

The latest implementation passed 47 automated tests. The Phase 8 live benchmark delivered all 600 expected frames to 50 viewers in 30 seconds, with no misses, duplicates, or disconnects. [Latest implementation CI](https://github.com/adeshrbhat/krikbuzz-live/actions/runs/52086721464) · [Benchmark details](docs/WALKTHROUGH.md#final-verification-on-render) · [HTTP and WebSocket contract](docs/HANDOFF.md#api-and-websocket-contract)

## Run locally

Use the Node.js version pinned in `.node-version`. Copy the environment template to `.env` and set the database connection and JWT secret before running these commands. [`.env.example`](.env.example)

```sh
npm ci
npm run db:migrate
npm test
npm run build
npm start
```

Open [the app](http://localhost:3000) and [the health endpoint](http://localhost:3000/api/health). Health returns HTTP 200 and `{"status":"ok"}`.

To include database integration tests in `npm test`, set `TEST_DATABASE_URL` in the shell to a freshly migrated, disposable PostgreSQL database. The tests insert demo history and temporarily add a constraint to verify rollback.

For live editing, run `npm run dev` and `npm run dev:client` in separate terminals. Open the URL printed by Vite. Its development proxy sends API and WebSocket requests to Express on port 3000 by default.

## Database

Create a free Supabase project. In **Connect**, choose **Session pooler** and copy the URI with your database password substituted. URL-encode special characters in the password. Download the CA certificate from **Database Settings → SSL configuration**. For a local connection, append `sslmode=verify-full&sslrootcert=<URL-encoded certificate path>` to the URI and keep it in `.env` or in your environment. [Supabase connection modes and SSL](https://supabase.com/docs/guides/database/connecting-to-postgres)

Run `npm run db:migrate` from your workstation. It applies pending SQL files from `server/migrations` in filename order and records them transactionally. The initial migration creates the six tables and seeds `demo` as `live`. The tables live in the server-only `krikbuzz` schema. Keep that schema out of Supabase's exposed API schemas.

| Variable | Use |
| --- | --- |
| `PORT` | HTTP port. Defaults to 3000. Render supplies its own value. |
| `DATABASE_URL` | Required PostgreSQL connection URI for the service and migrations. |
| `TEST_DATABASE_URL` | Disposable database for integration tests. GitHub Actions sets it automatically. |
| `JWT_SECRET` | Required random signing secret. Generate at least 32 random bytes. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Set both to seed the admin at startup. The admin password is updated on restart if the configured value changes. |

For AI moderation, commentary, and Ask phrasing, configure either or both provider pairs in Render's environment settings. Use `GROQ_API_KEY` with `GROQ_MODEL=openai/gpt-oss-20b` for the primary model and `GEMINI_API_KEY` with `GEMINI_MODEL=gemini-3.5-flash-lite` for backup. Groq publishes a free limit of 10 requests per minute and 100 per day for that model. Gemini's active limits depend on the project. Use free-tier projects for this deployment. [Groq limits](https://console.groq.com/docs/rate-limits), [Gemini limits](https://aistudio.google.com/docs/rate-limits), [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

## Deploy on Render

1. Push the project to the GitHub repository connected to Render.
2. In the Render Dashboard, create a Blueprint connected to the `main` branch with `render.yaml` at the repository root. Confirm the web service is on the Free plan.
3. Open the deployed service URL and check that `GET /api/health` returns `{"status":"ok"}`.

Set Render's `DATABASE_URL` to the session pooler URI with `sslmode=verify-full` and a dedicated PostgreSQL login. The deployed `krikbuzz_runtime` role can read and lock match rows, read and write balls, and use the columns granted by the auth, prediction, chat, and commentary migrations. Apply migrations separately with the database owner login before deploying the app. [Supabase database roles](https://supabase.com/docs/guides/database/postgres/roles)

Upload the Supabase CA as a Render secret file named `supabase-ca.crt`, and set `NODE_EXTRA_CA_CERTS` to `/etc/secrets/supabase-ca.crt`. [Render secret files](https://render.com/docs/configure-environment-variables), [Node.js CA configuration](https://nodejs.org/api/cli.html#node_extra_ca_certsfile)

Render Free idles after 15 minutes without inbound traffic, so simulation pauses while the service sleeps and resumes after startup. [Render Free limits](https://render.com/docs/free)

## Accounts and admin use

Any visitor can watch the match. Signup always creates a fan account. The auth API returns a bearer token valid for 12 hours. The browser keeps the token in memory, so reloading or logging out ends the browser session. Login allows five attempts per IP per minute and then returns `429` with `Retry-After`.

Use `POST /api/auth/signup` with `{email,password,name}` or `POST /api/auth/login` with `{email,password}`. Both return `{token,user}`. Send the token as `Authorization: Bearer <token>` for protected actions. Missing or invalid authentication returns `401`. An authenticated fan receives `403` when calling the admin simulation route.

Set `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in Render's environment settings before deploying authentication. Generate the signing secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Use a strong admin password within bcrypt's 72-byte limit. Choose an email that has not been registered as a fan. [bcrypt limits](https://github.com/kelektiv/node.bcrypt.js#security-issues-and-concerns)

Log in as the admin and select **Advance one ball**. API clients can send `POST /api/matches/demo/simulate` with an `Authorization: Bearer <token>` header and an optional JSON body such as `{"count":3}`. The count defaults to one and must be an integer from 1 to 30. The response contains the saved balls.

### Evaluator test logins

| Environment | Role | How to sign in |
| --- | --- | --- |
| Live | Viewer | Open the live app in a signed-out window to watch scores, deliveries, standings, chat, and innings highlights. |
| Live | Fan | Choose **Log in or sign up**, then **Sign up**. Use your own test email or a unique address like `reviewer-<unique>@example.test` and choose a password. Sign in with the same details to test predictions, chat, and Ask. |
| Local disposable database | Fan | Sign up as `reviewer-fan@example.test` with the local example password `local-fan-review-only`. Use those details on **Log in**. |
| Local disposable database | Admin | Set `ADMIN_EMAIL=reviewer-admin@example.test` and `ADMIN_PASSWORD=local-admin-review-only` in local `.env` before `npm start`. Sign in with those details and select **Advance one ball**. |

The local example passwords are public test values. Use a private password for every hosted admin account. [Live app](https://krikbuzz-live-yxpv.onrender.com/)

## Demo simulation and replay

`GET /api/matches` includes the current cycle's scorecard. `GET /api/matches/demo/balls?since=123` returns retained balls with sequence numbers greater than 123 in ascending order. Omit `since` for all retained balls.

The simulator plays the same seeded T20 match every cycle. It commits each ball and prunes older history in one transaction. It keeps the newest 5,000 balls and every ball in the active cycle. On restart, it uses the most recent persisted ball to resume the match with the next sequence number. Keep the seeded fixture stable once balls have been persisted.

Wides and no-balls count toward the team score and bowler's runs without using a legal delivery. Byes and leg byes count toward the team score. The scorecard separates those extras from the bowler's no-ball penalty when they occur on the same ball. [MCC Laws of Cricket](https://www.lords.org/mcc/the-laws-of-cricket)

## Live updates

On Render, connect to `wss://<host>/ws?matchId=demo&since=123`. The server first subscribes, then replays retained balls with `seq > 123`, and finally flushes any arrivals it buffered during replay. It skips sequences it already sent. Omit `since` to subscribe to new balls only. Ball frames include `type: "ball"` and a `sentAt` Unix timestamp in milliseconds.

The browser starts from an HTTP snapshot and reconnects with its last applied sequence using exponential backoff and jitter. The server pings connections every 30 seconds and drops stale or backed-up connections. If a reconnect falls behind retained history, the browser reloads the current scorecard. [Render WebSockets](https://render.com/docs/websocket)

## Predictions and leaderboard

Signed-in users can send `POST /api/matches/demo/predictions` with their bearer token and a body such as `{"innings":1,"over":2,"bucket":"6-10"}`. Buckets are `0-5`, `6-10`, and `11+`. The server assigns the cycle and returns `201` with `{prediction}`. The first attempted delivery locks an over, including a wide or no-ball. A closed over or duplicate pick returns `409`. An invalid input or a pick for a later over returns `400`.

Before play starts, innings 1 over 1 is open. During play, the following over is open until its first delivery. During over 20, picks open for over 1 of the next innings or cycle. If an innings ends early, the partial over still scores and pending picks for unplayed overs are voided. All runs count, including extras. Exact picks earn 10 points, adjacent picks earn 3, and opposite picks earn 0.

Anyone can read `GET /api/matches/demo/leaderboard`. The `{leaderboard}` array contains `userId`, `name`, and total `points` for each user with a scored prediction across demo cycles. Entries sort by descending points and then ascending user ID. When points settle, the demo WebSocket sends `{type:"leaderboard",matchId:"demo",leaderboard}` after the ball commits. The browser refreshes the standings on reconnect.

## Match chat

`POST /api/matches/demo/chat` accepts `{text}` with a bearer token. Messages are public and limited to one line of 1–280 characters after trimming. A signed-in user can make five valid submissions per rolling 10 seconds, including submissions rejected by moderation. Extra submissions receive `429` and `Retry-After`. Invalid text returns `400` and abusive text returns `422` before storage or broadcast.

Moderation checks a word list before calling the configured AI providers. Groq and Gemini share a two-second deadline. If both are unavailable, exceed their quotas, or fail to produce a verdict, the word-list result applies. The moderation request sends the message text and classification instructions.

A successful post returns `201` with `{message}` containing `id`, `name`, `text`, and `createdAt`. `GET /api/matches/demo/chat` returns the latest 50 messages in `{messages}`, with the oldest of those first. The WebSocket sends `{type:"chat",matchId:"demo",message}` after storage. The browser refreshes recent history on reconnect and renders names and messages as text.

## Commentary and Ask the Match

Every delivery includes a `commentary` line in HTTP and WebSocket replay and in live ball frames. The template uses the committed ball's names, runs, extras, and wicket. A separate background job asks the provider to select a verified phrasing for up to 20 demo positions per batch. It waits at least a minute between batches, stores only matching lines in `commentary_cache`, and reuses them across cycles and restarts. When a cached line becomes available for a displayed ball, its `{type:"commentary",matchId,seq,line}` update leaves the ball sequence unchanged. Ball publication never waits for the background job.

`POST /api/matches/demo/ask` requires a bearer token and `{question}` of 1–280 characters. It returns `200` and `{answer}`. Ask supports the score, top scorer, top wicket-taker, run rate, named batting and bowling figures, the latest over with a recorded delivery, extras, and the chase target. It uses only the latest committed cycle. Users can specify first or second innings for questions about innings figures. Unsupported questions receive an explanation in the same response shape.

Ask computes facts in code and sends only verified phrasings to the provider. The returned phrasing must exactly match one for the current snapshot, including all names, numbers, and their relationships. A missing or invalid verdict returns the first verified phrasing. Ask shares the same provider quotas as commentary and moderation, with a three-second deadline for its AI request.

## Innings highlights

The score view shows three highlights from the latest completed innings. `GET /api/matches/demo/innings-summary` is public and returns `{summary}`, with the cycle, innings, team, and three highlights, or `summary: null` before the first innings ends. The previous completed innings remains available at the start of a new cycle.

The server computes the highlights from recorded deliveries. The provider selects an exact set of verified phrasings within three seconds. The server shares one request among concurrent viewers and reuses the resulting phrasing in memory when the seeded innings repeats. If the provider is unavailable or changes a fact, the code supplies all three highlights. Ball delivery stays independent of this read.

## AI usage log

OpenAI Codex assisted with development in the Ponytail workflow. This log records the scope of that assistance and the checks run against the resulting code.

| Stage | AI assistance | Verification |
| --- | --- | --- |
| Phases 1–3 | Scaffolded the app and deployment, implemented the simulator and replay, and wrote tests and the load script. | PostgreSQL integration tests, deployed reconnect checks, and a 50-viewer benchmark. |
| Phases 4–6 | Implemented authentication, prediction settlement, chat, and the two moderation adapters. | Role and API tests, live prediction settlement, and production moderation checks for each provider. |
| Phases 7–9 | Implemented grounded commentary, Ask, and innings highlights. Assisted with accessibility checks, documentation, and the final live benchmark. | Invalid model output tests, mobile keyboard and layout checks, delivery replay comparison, and CI. |

At runtime, the shared adapter uses `openai/gpt-oss-20b` on Groq and `gemini-3.5-flash-lite` on Gemini. The application shares provider request limits across AI features.

| Runtime feature | Provider input and output | Fallback |
| --- | --- | --- |
| Chat moderation | Submitted chat text and moderation instructions. The provider returns a structured verdict. | Local word list. |
| Ball commentary | Candidate wording derived from stored deliveries. The provider selects verified text. | Immediate ball template. |
| Ask and innings highlights | Candidate answers or highlights derived from committed match data. The provider selects an approved phrasing or set. | Deterministic wording from the same match facts. |

See the [phase-by-phase verification record](docs/PROGRESS.md) and [provider behavior](docs/ARCHITECTURE.md#authentication-and-provider-limits).

## Load test

```sh
npm run load:test -- https://krikbuzz-live-yxpv.onrender.com 30
```

The script opens 50 viewers and compares each viewer's receipts with the persisted sequence range. It estimates delivery latency using the health endpoint's `X-Server-Time` header and reports a worst-case bound that includes clock uncertainty. It exits nonzero if any viewer disconnects, misses a ball, sees a duplicate or out-of-order delivery, or exceeds the one-second delivery bound.

See the [architecture](docs/ARCHITECTURE.md), [walkthrough](docs/WALKTHROUGH.md), [project handoff](docs/HANDOFF.md), and [phase checklist](docs/PROGRESS.md).
