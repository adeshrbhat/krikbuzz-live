# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre in development. Phase 1 serves the React shell and the health endpoint from a single Express service.

## Run locally

Use the Node.js LTS version pinned in `.node-version` to install, verify, and start the app.

```sh
npm ci
npm test
npm run build
npm start
```

Open [the app](http://localhost:3000) and [the health endpoint](http://localhost:3000/api/health). Health returns HTTP 200 and `{"status":"ok"}`.

For live editing, run `npm run dev` and `npm run dev:client` in separate terminals. Open the URL printed by Vite. Its development proxy sends API requests to Express on port 3000 by default.

## Database

Create a free Supabase project. In **Connect**, choose **Session pooler** and copy the URI with your database password substituted. URL-encode special characters in the password and append `sslmode=verify-full` as a query parameter. Keep the URI in a local `.env` copied from `.env.example`, or set it in your environment. [Supabase connection modes and SSL](https://supabase.com/docs/guides/database/connecting-to-postgres)

Run `npm run db:migrate` from your workstation. It applies pending SQL files from `server/migrations` in filename order and records them transactionally. The initial migration creates the six tables and seeds `demo` as `live`. The tables live in the server-only `krikbuzz` schema. Keep that schema out of Supabase's exposed API schemas.

| Variable | Use |
| --- | --- |
| `PORT` | HTTP port. Defaults to 3000. Render supplies its own value. |
| `DATABASE_URL` | PostgreSQL connection URI for migrations. Required to run them. |

Phase 4 will use `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` for auth and admin seeding. Phases 6–7 will use `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, and `GEMINI_MODEL`. Candidate free models are `openai/gpt-oss-20b` and `gemini-3.5-flash-lite`. Verify model availability and active quotas with the provider accounts when wiring them up. [Groq limits](https://console.groq.com/docs/rate-limits), [Gemini limits](https://aistudio.google.com/docs/rate-limits)

## Deploy on Render

1. Push the project to the GitHub repository connected to Render.
2. In the Render Dashboard, create a Blueprint connected to the `main` branch with `render.yaml` at the repository root. Confirm the web service is on the Free plan.
3. Open the deployed service URL and check that `GET /api/health` returns `{"status":"ok"}`.

The Phase 1 health check and client shell can deploy before Supabase is connected. Apply migrations separately from a workstation before enabling the simulator. Render Free idles after 15 minutes without inbound traffic, so simulation will pause while the service sleeps and resume after startup. [Render Blueprint setup](https://render.com/docs/infrastructure-as-code), [Render Free limits](https://render.com/docs/free)

See the [phase checklist and contract assumptions](docs/PROGRESS.md).
