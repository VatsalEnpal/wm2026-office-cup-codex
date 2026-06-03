# Deployment Checklist

This app is designed for Vercel + Neon.
Read `PRIVACY.md` before sharing the deployed link internally.
The frontend is intentionally self-contained: no CDN scripts, web fonts,
analytics, or remote media.

## Live Data

- Primary provider: ESPN public soccer scoreboard API.
- Endpoint used by the backend:
  `GET /scoreboard?dates=20260611-20260719&limit=300`.
- Auth: none.
- Do not add an ESPN key or any other live-data API key.
- Live provider QA: `npm run qa:espn`. It writes
  `artifacts/qa/espn-live-report.json` and
  `artifacts/qa/espn-live-report.md` with the endpoint, no-key auth shape, raw
  response paths checked, normalized fields, and first fixtures seen.
- The ESPN response can include odds/sportsbook data. The backend intentionally
  ignores those fields and only persists event id, teams, kickoff, stage,
  status, scores, and winner.
- Sync entry points:
  - Private Vercel cron: `GET /api/cron/sync`
  - Organizer button: `POST /api/admin/sync`
- Public reads such as `/api/state` do not write state or trigger fixture sync.
- Sync responses include a `sync` object. Provider failures return HTTP 502 and
  save the failure in `lastFixtureSyncStatus` for `/api/health` and organizer
  visibility.

## Required Vercel Environment Variables

- `DATABASE_URL`: created by the Neon integration.
- `ADMIN_PASSWORD`: long random organizer key.
- `CRON_SECRET`: long random cron secret.

Generate `ADMIN_PASSWORD` and `CRON_SECRET` as two different values:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Store them only in Vercel environment variables and GitHub repository secrets.
Do not commit them, paste them into workflow inputs, or reuse the same value for
both variables.

Optional:

- `FIXTURE_SYNC_INTERVAL_MS=1800000`
- `FIXTURE_SYNC_DISABLED=1` only if you intentionally disable live sync.

## Important Vercel Plan Note

The repo uses a daily cron in `vercel.json` so it can deploy on Vercel Hobby.
Vercel sends `Authorization: Bearer $CRON_SECRET` to cron endpoints when
`CRON_SECRET` is configured, which matches the backend guard.
Vercel also recommends treating cron work as idempotent because duplicate or
concurrent invocations can happen. The backend retries one stale sync write and
merges fixtures by ESPN event id, so a duplicate cron/admin sync should not
corrupt picks or replace participant data.
Normal account, login, logout, and prediction writes also retry stale state once
from a fresh Neon row snapshot, so two colleagues clicking at the same time
should not lose a valid pick because of the single-row state store.
Organizer settings, result entry, code reset, and account removal writes use the
same retry pattern.

For live-ish result updates on a Vercel plan that supports sub-daily cron
schedules, change the schedule to `*/30 * * * *`. On Hobby, use the daily cron
plus the organizer Sync fixtures button when you want an immediate refresh.

## Tomorrow Flow

1. Run the local pre-push gate:

   ```bash
   cd /Users/Vatsal.Bhatt/Code/personal/soccer-codex
   npm run qa:prepush
   ```

   Check `artifacts/qa/release-report.md`. It should say `Status: passed` and
   list the remaining external gates.

   Check `artifacts/qa/handoff-report.md` for the exact GitHub/Vercel commands,
   required env vars, and external gates still needing a network/browser/deploy
   environment. If it reports a stale release, rerun `npm run qa:release` and
   then `npm run qa:handoff`.

   If your terminal has network access, run the live ESPN gate too:

   ```bash
   npm run qa:espn
   ```

   Check `artifacts/qa/espn-live-report.md`. It should say `Status: passed`.

   If your terminal can launch Chromium, run browser QA too:

   ```bash
   npm run qa:browser
   ```

   Check `artifacts/qa/deep-report.json`. It should have `"ok": true`.
   The handoff report marks ESPN, browser, and remote smoke artifacts stale if
   source files changed after those runs.

2. Put the folder in Git and push it to GitHub:

   ```bash
   git init
   git add .
   git commit -m "Build Match Picks 2026"
   git branch -M main
   git remote add origin git@github.com:<your-org-or-user>/<repo-name>.git
   git push -u origin main
   ```

3. Import the GitHub repo into Vercel.
4. Add Neon from the Vercel Marketplace/integration and confirm `DATABASE_URL`
   exists in Vercel env vars.
5. Add `ADMIN_PASSWORD` and `CRON_SECRET` in Vercel env vars.
6. Deploy.
7. Open `/api/health`. It should return `"ok": true`, `config.storage:
   "postgres"`, and a passing `state-read` check.
8. Trigger `/api/cron/sync` from Vercel cron or use the organizer Sync fixtures
   button once. If sync returns 502, check `lastFixtureSyncStatus`.
9. Run the remote smoke against the deployed URL:

   ```bash
   QA_REMOTE_URL=https://your-vercel-app.vercel.app \
   QA_REMOTE_ADMIN_PASSWORD='same value as ADMIN_PASSWORD' \
   QA_REMOTE_CRON_SECRET='same value as CRON_SECRET' \
   npm run qa:remote
   ```

   This verifies `/api/health`, Neon/Postgres storage and state reads, API security headers,
   public state without secret leakage, signup, secure session cookie flags,
   unauthorized admin/cron rejection, cross-origin write blocking, CSRF enforcement,
   one optional prediction save if an open match exists, private cron fixture sync when
   `QA_REMOTE_CRON_SECRET` is set, ESPN source evidence, normalized fixture previews,
   admin state access, and test-account cleanup.
   It writes `artifacts/qa/remote-report.json` and
   `artifacts/qa/remote-report.md`; the report records the target origin and
   checks but does not store the admin or cron secret.

10. Optional: run the GitHub Actions QA workflow manually with `remote_url` set
   to the deployed Vercel URL. Add repository secrets
   `QA_REMOTE_ADMIN_PASSWORD` and `QA_REMOTE_CRON_SECRET` so the remote job can
   verify cleanup and private cron sync. The remote job requires both secrets.
   Push/PR CI runs `npm run qa:release`,
   `npm run qa:espn`, `npm run qa:browser`, and `npm run qa:handoff`, then
   uploads `artifacts/qa`.
   The manual remote job uploads its Vercel/Neon smoke evidence as
   `remote-qa-artifacts`, even when the smoke fails.

## QA Commands

- Deterministic backend/static QA: `npm run qa`
- Deployment contract QA: `npm run qa:deploy`
- Repeated backend/static loop: `QA_SKIP_BROWSER=1 QA_LOOP_MAX=3 npm run qa:loop`
- One-command local pre-push gate: `npm run qa:prepush`
- Local pre-push release gate: `npm run qa:release`
- Deploy handoff artifact: `npm run qa:handoff`
- Live ESPN smoke, including normalized-field checks and
  `artifacts/qa/espn-live-report.md`: `npm run qa:espn`
- Browser click/screenshot QA with timestamped `artifacts/qa/deep-report.json`:
  `npm run qa:browser`
- Deployed Vercel/Neon smoke, requiring all three env vars: `QA_REMOTE_URL=https://... QA_REMOTE_ADMIN_PASSWORD='...' QA_REMOTE_CRON_SECRET='...' npm run qa:remote`
- Manual GitHub Actions deployed smoke: run the QA workflow with `remote_url`
  and repository secrets `QA_REMOTE_ADMIN_PASSWORD`, `QA_REMOTE_CRON_SECRET`.
  Download `remote-qa-artifacts` to inspect the deployed smoke report.
