# Match Picks 2026

Unofficial soccer match prediction app for a small internal office game.

- Account-code login, no email/password/SSO.
- Individual and department scoreboards.
- ESPN no-key fixture/results sync.
- Vercel + Neon deployment shape.
- Self-contained frontend: no CDN scripts, web fonts, analytics, or remote media.

This is not a company product, not betting, and does not collect payments.
Read [PRIVACY.md](PRIVACY.md) for the data, visibility, deletion, and risk
boundaries before sharing the app.
No live-data API key is required.

## Local Run

```bash
npm install
npm start
```

Open `http://localhost:4173`.

## QA

```bash
npm run qa:prepush
npm run qa:release
npm run qa
QA_SKIP_BROWSER=1 QA_LOOP_MAX=3 npm run qa:loop
npm run qa:deploy
```

Use `npm run qa:prepush` before committing or pushing. It runs the local
release gate and then writes a fresh handoff report. `npm run qa:release` runs deploy readiness,
deterministic QA, and the repeated backend loop. It does not run the external
gates that need network, a browser-capable host, or a deployed Vercel URL.
It writes `artifacts/qa/release-report.json` and
`artifacts/qa/release-report.md`.
Run `npm run qa:handoff` after the release gate to write
`artifacts/qa/handoff-report.md`, which lists the GitHub/Vercel commands,
required Vercel env vars, and remaining external gates without storing secrets.
It fails if the release report is stale relative to the current source files.

Optional checks:

```bash
npm run qa:espn
npm run qa:browser
npm run qa:handoff
```

`npm run qa:espn` writes `artifacts/qa/espn-live-report.json` and
`artifacts/qa/espn-live-report.md` with the ESPN endpoint, no-key auth shape,
raw response paths checked, normalized fields, and first fixtures seen.
`npm run qa:browser` writes `artifacts/qa/deep-report.json` with timestamps,
clicked-flow steps, and screenshot names. The handoff report marks ESPN,
browser, and remote smoke artifacts stale if source files changed after those
runs.

After a Vercel deploy with Neon attached, run the remote smoke:

```bash
QA_REMOTE_URL=https://your-vercel-app.vercel.app \
QA_REMOTE_ADMIN_PASSWORD='same value as ADMIN_PASSWORD' \
QA_REMOTE_CRON_SECRET='same value as CRON_SECRET' \
npm run qa:remote
```

GitHub Actions also has an optional manual `workflow_dispatch` remote smoke.
Push/PR CI runs the same local release gate, then live ESPN and browser QA.
It also runs `npm run qa:handoff` with `if: always()` so `qa-artifacts`
includes a handoff report when an external gate fails.
Run the QA workflow manually with `remote_url` set to the deployed Vercel URL. Add
repository secrets `QA_REMOTE_ADMIN_PASSWORD` and `QA_REMOTE_CRON_SECRET`;
the remote smoke requires them for cleanup and private cron sync. The remote smoke
also checks API security headers, session cookie flags, unauthorized admin/cron
rejection, CSRF enforcement, public JSON secret leakage, and normalized ESPN
fixture preview evidence from the private cron sync.
It writes `artifacts/qa/remote-report.json` and
`artifacts/qa/remote-report.md` without storing the admin or cron secret.
The manual remote GitHub Actions job uploads those files as
`remote-qa-artifacts`, including failed smoke reports.

## Deploy

Use Vercel + Neon. Read [DEPLOYMENT.md](DEPLOYMENT.md) before deploying.
Read [PRIVACY.md](PRIVACY.md) before sharing the link internally.

Required Vercel environment variables:

- `DATABASE_URL`
- `ADMIN_PASSWORD`
- `CRON_SECRET`

Generate `ADMIN_PASSWORD` and `CRON_SECRET` as separate random values and keep
them only in Vercel environment variables and GitHub repository secrets. See
[DEPLOYMENT.md](DEPLOYMENT.md) for the exact command.

After deploy, open `/api/health`. It should return `"ok": true`.
Then run `npm run qa:remote` with `QA_REMOTE_URL`, `QA_REMOTE_ADMIN_PASSWORD`,
and `QA_REMOTE_CRON_SECRET` to verify the deployed Postgres-backed app, signup
flow, CSRF, ESPN fixture sync, normalized fixture previews, cleanup, and the
remote report artifact.
