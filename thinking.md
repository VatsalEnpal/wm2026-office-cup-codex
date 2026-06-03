# Thinking Notes

## Current Decision

The product is no longer a one-time champion prediction flow. It is a match
prediction app with lightweight account-code login.

## Why This Direction

- The user wanted a simpler mental model than a gated shared event.
- Account code login avoids email, company SSO, and password recovery.
- Per-match predictions keep people returning during the tournament.
- Individual and department scoreboards match the two-winner requirement.

## UX Principles

- Put account access first.
- Do not show disabled prediction cards to signed-out users. Show one direct
  account prompt instead.
- After sign-in, show a focused set of upcoming matches and nearby table
  context instead of a long fixture wall.
- Make lock timing visible on every match row.
- Keep copy direct and task-first.
- Keep playful graphics in the shell, not in the instructions.

## Backend Principles

- Store account codes with a password-style hash.
- Use server sessions, not localStorage tokens.
- Require CSRF for logged-in writes.
- Keep admin power separate from participant sessions.
- Exclude secrets from all exports and public state.
- Do not let public reads trigger external fixture sync or state writes.
- Use versioned state writes so concurrent saves fail clearly instead of
  silently overwriting each other.

## Open Work

- Verify ESPN fixture sync against live tournament data after deploy.
- Expand the organizer fixture editor if bulk import, venues, or source
  metadata are needed.
- Add browser-based visual regression tests when local Playwright/server tooling
  is available.
- Verify Neon persistence through Vercel before using this with the full
  company.
- Verify the Vercel cron route uses `CRON_SECRET` and updates ESPN fixtures
  without public write access.
