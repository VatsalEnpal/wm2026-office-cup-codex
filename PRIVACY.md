# Privacy And Risk Notes

This is an unofficial office game, not a company product.

## What It Collects

- Display name.
- Department name.
- Match picks and resulting points.
- Server session token in an HttpOnly cookie.

It does not collect email, password, company login, payment details, or required
contribution details.

## What Is Public To Anyone With The Link

- Scoreboards.
- Display names.
- Departments.
- Points, correct picks, and pick totals.

Account codes, session tokens, CSRF tokens, admin secrets, cron secrets, and
database credentials must never appear in public JSON, scoreboards, or CSV exports.
Admin secrets, cron secrets, and database credentials belong only in Vercel
environment variables or GitHub repository secrets.

## Account Codes

Account codes are private login credentials. The app shows the code once at
signup, stores only a password-style hash, and lets the organizer reset the code
from the private organizer view.

## Deletion And Cleanup

The organizer can remove an account from the private organizer view. Removal
clears that participant from standings, removes their predictions, clears their
private code data, and removes active sessions.

## Boundaries

- No company branding.
- No company login or email lookup.
- No payment collection.
- No betting, odds promotion, sportsbook links, or prize-money language.
- ESPN fixture data is used only for neutral match/result fields.
