# Goal: Match Picks 2026 Web App

## One-Line Product

Build a lightweight unofficial soccer match prediction app where colleagues
create an account with name and department, log back in with a private account
code, predict upcoming match results, and compete on individual and department
scoreboards.

## Current Product Model

- First screen is account access: create account or log in with account code.
- Signup collects display name and department only.
- The app generates an account code once; users keep that code for future login.
- No company login, no email, no password, no payment collection, and no betting
  framing.
- Signed-out prediction screen shows only the account prompt. Signed-in
  prediction screen shows a focused short list of open matches: up to 10 during
  the group stage and up to 5 during knockouts.
- Each match locks before kickoff according to the configured lock window. The
  default is 60 minutes.
- Group-stage matches allow home, draw, or away. Knockout matches allow home or
  away.
- Correct result = 3 points.
- Individual scoreboard ranks by total points, then correct picks, then picks
  submitted.
- Department scoreboard ranks by average points first, then total points.

## Security And Privacy Shape

- Account codes are treated like passwords and stored with `scrypt`, never in
  plaintext.
- Browser login uses opaque server sessions in an HttpOnly, SameSite=Lax cookie.
- Mutating participant requests require a CSRF token.
- Admin actions require the server-side admin key.
- Signup, login, and prediction saves are rate-limited in memory.
- CSV export excludes account codes, hashes, sessions, CSRF tokens, and admin
  secrets.
- Anyone with the app link can see the scoreboard. This is intentional and must
  stay clear in copy.

## UX Direction

- Keep the bright arcade-map / football-poster visual direction.
- Keep motion purposeful: selected pick, save state, lock state, board changes.
- Do not make the user understand a complex tournament concept before signing
  in.
- Avoid product metaphors that obscure the task. Use direct labels:
  account code, predict matches, scoreboard, department.
- The core loop should be obvious in under 10 seconds:
  create account, save code, predict matches, check scoreboard.

## Build Notes

- `server.js` contains the JSON API, local state persistence, sessions, scoring,
  fixture lock rules, ESPN fixture sync, Neon persistence, and admin endpoints.
- `index.html`, `styles.css`, and `app.js` contain the frontend.
- `data/state.json` is local persisted state. Production uses Neon Postgres
  when `DATABASE_URL`, `POSTGRES_URL`, or `POSTGRES_PRISMA_URL` is present.
- Vercel deploy shape: static frontend, `api/[...path].js` function wrapper,
  Neon through Vercel Marketplace, `ADMIN_PASSWORD`, and `CRON_SECRET`
  configured as env vars.
- Public state reads do not trigger fixture sync. Sync runs through organizer
  action or the private `/api/cron/sync` Vercel cron route.
- Run with `npm start`.
- Test with `npm test`.
- Run the local QA pipeline with `npm run qa`.
- Run live ESPN provider QA with `npm run qa:espn`.
- Run screenshot/overflow QA with `npm run qa:browser` after Playwright is
  installed locally or in the GitHub Actions Linux browser job.

## Next Real Improvements

- Validate ESPN fixture sync against live tournament data after deploy with
  `npm run qa:remote`, including normalized fixture preview evidence.
- Verify the Neon-backed Vercel runtime with a real `DATABASE_URL`.
- Verify the private Vercel cron runs with `CRON_SECRET`.
- Expand the organizer fixture editor if this needs bulk import or venue/source
  metadata.
- Add Playwright visual QA once local browser/server tooling is available.
