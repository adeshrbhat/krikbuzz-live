# Krikbuzz Live architecture

Krikbuzz Live serves a seeded cricket match from one Node.js process. In production, a Render Free web service runs Express and `ws`, serves the React build, and connects to a Supabase PostgreSQL project in the same region. [Live app](https://krikbuzz-live-yxpv.onrender.com/) · [Setup and deployments](../README.md)

```mermaid
flowchart LR
    Browser[React browser]
    Render[Express, WebSocket hub, and simulator]
    Postgres[(Supabase PostgreSQL)]
    Models[Groq with Gemini backup]
    Browser <-->|HTTP and WebSocket| Render
    Render <-->|Session pooler with TLS| Postgres
    Render -->|Bounded JSON requests| Models
```

## Application boundaries

| Area | Main code | Responsibility |
| --- | --- | --- |
| Browser | [client/src](../client/src/) | Renders scores, deliveries, accounts, picks, leaderboard, chat, and Ask. Applies WebSocket sequences and requests a fresh snapshot if it cannot replay a gap. |
| HTTP and auth | [app.ts](../server/app.ts), [auth.ts](../server/auth.ts) | Validates input, verifies bearer tokens against stored users, restricts simulation to admins, and serves the Vite build. |
| Simulation and scoring | [simulator.ts](../server/simulator.ts), [matches.ts](../server/matches.ts), [predictions.ts](../server/predictions.ts) | Serializes deliveries and predictions, commits balls and settlements, and resumes from the last committed record. |
| Realtime | [websocket.ts](../server/websocket.ts), [live-match.ts](../client/src/live-match.ts) | Buffers during replay, removes duplicate sequences, limits send buffers, and reconnects with jitter. |
| Match facts and model calls | [scorecard.ts](../shared/scorecard.ts), [ask.ts](../server/ask.ts), [commentary.ts](../server/commentary.ts), [innings-summary.ts](../server/innings-summary.ts), [llm.ts](../server/llm.ts) | Computes facts from recorded deliveries, validates AI responses, applies deadlines and quota limits, and caches verified wording. |

## Data model

| Table | Primary key | Relationships and purpose |
| --- | --- | --- |
| `users` | `id` | Owns predictions and chat messages. Email is unique case-insensitively. Stores the role and bcrypt password hash. |
| `matches` | `id` | Parent of balls, predictions, messages, and commentary. Stores team names and status. |
| `balls` | `(match_id, seq)` | References `matches`. A separate unique key covers the match, cycle, innings, over, and delivery position. |
| `predictions` | `(match_id, cycle, innings, over_number, user_id)` | References `matches` and `users`. Stores one pick per user per over and its settlement. |
| `chat_messages` | `id` | References `matches` and `users`. Stores accepted messages and timestamps. |
| `commentary_cache` | `(match_id, innings, over_number, delivery)` | References `matches`. A fixed fixture position can reuse the same verified wording across cycles. |
| `schema_migrations` | `filename` | Records which migrations were applied. |

Scorecards and innings highlights are derived from recorded balls. [Initial schema](../server/migrations/001_initial.sql)

## Persistence and ordering

- The private `krikbuzz` schema holds `matches`, `balls`, `users`, `predictions`, `chat_messages`, and `commentary_cache`. `schema_migrations` records applied files. The database owner applies migrations, and Render connects as a scoped `krikbuzz_runtime` login through the session pooler. [SQL migrations](../server/migrations/)
- The `demo` fixture repeats every cycle. Ball sequences increase across cycles. The database keeps the newest 5,000 balls and the complete active cycle. The API and browser use the same scorecard logic.
- Timer advances, admin advances, and prediction submissions share a process queue. A PostgreSQL match row lock also serializes writes during a deployment overlap. The first attempted delivery locks an over, and the closing delivery stores its prediction points in the same transaction.
- The hub publishes balls and scoring changes after commit. A chat message is validated, throttled, and moderated before storage and broadcast. A viewer can reconstruct match state from HTTP and reconnect from a ball sequence. Chat history and leaderboard standings refresh independently.
- Commentary cache inserts use the match’s foreign key without taking the exclusive lock used for simulation. A slow provider stays in the background while live play uses an immediate line derived from the ball. Cached copy can later update that line through a separate `commentary` event.

## Authentication and provider limits

- Signup creates fans, bcrypt hashes passwords, and the API checks the stored role for admin actions. Tokens expire after 12 hours. The browser holds its token in memory, so a reload returns it to the signed-out view.
- Login throttling, chat throttling, model request caps, and WebSocket subscriptions live in the single process. A restart clears those counters and connections. PostgreSQL preserves balls, picks, chat, and commentary. Provider quotas still apply after a restart.
- Chat sends only its submitted text and moderation instructions to the configured provider. Ask classifies intent in code and sends only approved answer phrasings. Commentary sends approved phrasings for a batch of fixed match positions. Provider failures fall back to the word list or a deterministic template as appropriate.
- Groq is configured as primary with Gemini as backup. Calls share one adapter and request budget. The chat deadline is two seconds and the Ask deadline is three seconds. The background commentary worker waits at least a minute between batches.

## Capacity and operational limits

One active Render Free service is the intended deployment. Idle sleep pauses the simulator and restarts resume from PostgreSQL. The service has a five-connection database pool, a 2 MiB send-buffer cap per viewer, and a 256-ball replay buffer per viewer. Render Free also has shared usage and uptime constraints. [Render Free limits](https://render.com/docs/free) · [Render WebSockets](https://render.com/docs/websocket)

At 100,000 simultaneous viewers, the likely first steady-state limits would be WebSocket connection memory, event-loop work, and outbound bandwidth on a single instance. At one ball per 2.5 seconds, the hub would fan out about 40,000 ball frames per second. A representative serialization of the seeded fixture averaged 289 bytes per frame, so the JSON payload alone would be about 11.6 MB/s before WebSocket, TLS, chat, and leaderboard overhead. A mass reconnect would also put pressure on PostgreSQL through match validation, HTTP snapshot requests, and replay reads. These are estimates. The live benchmark measures 50 viewers from one client machine.

A larger design would keep a single simulator, distribute fan-out across multiple WebSocket workers, and serve shared snapshots and history from a cache. It would need fleet-wide limits and independent tests for reconnect bursts and slow readers. [Benchmark and walkthrough](WALKTHROUGH.md)
