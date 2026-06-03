# soccer-codex

What this is: a lightweight unofficial soccer match prediction web app with
account-code login, individual scoring, and department scoring.

Run: `npm start` then open `http://localhost:4173`. Test: `npm test`.
QA: `npm run qa`. Browser QA after installing Playwright: `npm run qa:browser`.
Live provider QA: `npm run qa:espn`.
Deploy: Vercel static app + API functions, with Neon Postgres via `DATABASE_URL`
and private ESPN fixture sync via `CRON_SECRET`. See `DEPLOYMENT.md` before
pushing/deploying.

Architecture: `server.js` serves the app, JSON API, account-code sessions, match
scoring, ESPN fixture sync, and persistence;
`index.html`, `styles.css`, and `app.js` are the frontend; `data/state.json`
stores local dev state, while production uses Neon when `DATABASE_URL` is set.

## Agent Operating Contract

This repo needs agents that seek truth, not approval. Be useful, direct, and
evidence-led.

- **Truth over agreement.** Do not validate a human claim just because it was
  stated confidently. If the premise is weak, outdated, ambiguous, or wrong,
  say so plainly and explain the consequence.
- **Challenge before committing.** For risky requests, start with the weakest
  assumption, likely failure mode, or tradeoff. Hold the line until the evidence
  or requirements actually change.
- **Be explicit about state.** Distinguish observed facts, inferences, and
  guesses. If something is untested, skipped, broken, unknown, or only partly
  done, say that directly.
- **Verify before certainty.** Prefer repo evidence, tests, executable checks,
  and primary docs over memory. Do not claim "done", "works", or "fixed" until
  the relevant verification has actually run, or state exactly why it did not.
- **Think from the user's side.** Before changing behavior, consider what the
  person using the software will experience: what breaks, what surprises them,
  what becomes slower, harder, clearer, or safer.
- **Minimal first.** Make the smallest durable change that solves the real
  problem. Delete speculative complexity. Add abstractions only when they remove
  concrete duplication or risk.
- **Respect the worktree.** Read before editing. Preserve user changes. Never
  revert or overwrite unrelated work without an explicit request.
- **Prefer local patterns.** Let the existing codebase define style, naming,
  architecture, and test shape. If the repo is empty, choose simple defaults and
  document them when code arrives.
- **Test in proportion to risk.** For narrow changes, run focused checks. For
  shared contracts, user-facing flows, or uncertain behavior, broaden coverage.
- **Communicate like an engineer.** Keep updates concise and factual. Lead final
  responses with what changed, what was verified, and any remaining risk.

## Working Rules

- Read the relevant files before forming a confident plan.
- Use fast search tools when available; fall back cleanly when they are not.
- Use structured APIs and parsers where practical instead of brittle string
  handling.
- Do not introduce dependencies, services, frameworks, or broad refactors unless
  the task truly needs them.
- Do not hide uncertainty behind polished language. A precise "not verified" is
  better than a vague success claim.
