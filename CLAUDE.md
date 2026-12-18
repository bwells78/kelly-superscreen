# Superscreen: notes for AI coding assistants

A family wall display: a 1920×1080 touchscreen web page plus one Vercel serverless function.

- **No build step.** `public/` is served as-is (plain ES modules). `api/index.js` is the only function; `vercel.json` rewrites `/api/<path>` to it as `?path=<path>`.
- **Household settings live in `lib/config.js`.** Never hard-code names, places or colours elsewhere; read them from config (the screen gets `people`, `family`, `household` etc. from `/api/state`).
- **Secrets live in env vars** (see `.env.example`). Never commit them or put them in config.
- **Preview changes with `npm run demo`** (http://localhost:4180/?k=demo; `&at=09:00` fakes the time). If you add a field to `/api/state`, add sample data to `scripts/demo.mjs` too. Run `npm test` after touching calendar or lane logic.
- **Database:** Neon Postgres, tables prefixed `frame_`, created on first request by `ensureSchema()` in `lib/db.js`. Add new tables to `SCHEMA` there. Use `cached(key, maxAgeMs, loader)` for anything fetched from the internet.
- **Keep the database asleep.** Neon's free plan bills awake time and sleeps after 5 idle minutes. Don't add polls that touch the database more often than every 5 minutes.
- **Design:** paper (#F2EEE6) and ink (#111), Archivo for UI and Instrument Serif for display, one colour per person via the `--c`, `--c-rgb` and `--c-ink` CSS variables. Everything must be readable from across a kitchen and tappable by a small finger.
- **Privacy:** event notes are used for lane rules but never sent to the screen. Keep it that way.
- Deploys: `vercel deploy --prod`. The screen notices the new version within 2 minutes and reloads itself.
