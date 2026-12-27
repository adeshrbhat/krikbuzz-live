# Krikbuzz Live walkthrough

## Watch and interact

1. Open the live app. The score, deliveries, leaderboard, and recent chat are public. The connection badge shows when the browser is connecting, live, or reconnecting. Use the section links to jump between features. [Open Krikbuzz Live](https://krikbuzz-live-yxpv.onrender.com/)
2. Sign up or log in to predict, chat, and ask questions. Each prediction card shows the eligible cycle, innings, and over. The first attempted delivery locks the over, even on a wide or no-ball.
3. Try a score question or “Who is the top scorer?” in Ask the Match. It reads the current cycle. A prediction or a question about another match receives the unsupported-question response.
4. Admins can select **Advance one ball** in the account panel. The API can advance up to 30 balls in one request. Automatic and manual advances share the simulator queue. [Admin setup](../README.md#accounts-and-admin-use)

## How a reconnecting fan gets missed balls

The browser loads the current cycle and remembers its last applied ball sequence. If it receives ball `120` and disconnects, it reconnects with `/ws?matchId=demo&since=120`.

1. The server subscribes the viewer and buffers new balls while it reads persisted balls with `seq > 120`.
2. If the database returns `121` and `122`, the server sends them in order with commentary. If `123` arrives during the query, the buffer holds it until replay finishes.
3. The server flushes the buffer and skips any sequence already sent. The browser also ignores duplicate sequences.
4. A gap beyond retained history triggers a new HTTP score snapshot. Chat and leaderboard state reload on reconnect, and their messages leave the ball cursor unchanged.

The live simulator always commits a ball before publish. If Render restarts, the next timer tick starts from the database’s latest sequence. [Replay contract](../README.md#live-updates)

## How the app keeps AI answers grounded

Ask maps recognized question wording to a supported intent and reads the most recent committed cycle. It computes the answer using the shared scorecard and match data. For example, if Cedar City’s innings has six runs and two wickets after two legal balls, the service builds “Cedar City are 6/2 after 0.2 overs.” A provider may select an equivalent phrasing whose facts came from that snapshot.

The service validates the entire returned sentence against the allowed phrasings. `999/2`, another team’s name, and reordered runs and wickets fail validation. On timeout, quota exhaustion, or invalid output, the code returns its own verified sentence. The original question stays in the app’s intent parser. Commentary uses the same principle for per-ball names, outcomes, and counts. A stored line must correspond to that specific match position.

## What would happen at 100,000 viewers

The first steady-state pressure would likely be thousands of socket writes per ball, per-connection memory, and bandwidth on one Node process. At 100,000 viewers, the 2.5-second cadence implies about 40,000 frames per second. A burst of reconnects would stress the PostgreSQL pool through handshake validation, score snapshots, and replay. Slow viewers can fill their send buffers and force disconnects and further replay.

The free deployment has been tested with 50 simultaneous viewers. A 100,000-viewer rollout would need measured capacity across multiple fan-out workers, shared snapshot and replay caches, and a single authority advancing the simulator. [Capacity estimates and system boundaries](ARCHITECTURE.md#capacity-and-operational-limits)

## Reproduce the checks

Run the unit and integration tests on freshly migrated disposable PostgreSQL, then build the client. For a public deployment, the load script compares received sequences with persisted sequences and uses the health response to bound clock uncertainty. It fails if it detects a missed, duplicate, out-of-order, or late ball, an invalid frame, or a disconnection. [Local setup](../README.md#run-locally)

```sh
npm test
npm run build
npm run load:test -- https://krikbuzz-live-yxpv.onrender.com 30
```

For mobile review, load the app at 360 CSS pixels and verify keyboard navigation, visible focus, score announcements, signed-out prompts, loading and empty states, request errors, and reconnect behavior. The benchmark and the mobile review cover different parts of the user experience. [WCAG 2.2 text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
