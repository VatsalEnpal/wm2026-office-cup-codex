# 2026 Direction Research: Match Picks

Observed on 2026-06-02. Recheck before production because API plans, fixtures,
and frontend tooling can change.

## Product Direction

The current app should feel like a bright kinetic football map, not a corporate
form and not a betting dashboard.

Design rules:

- Keep the first screen minimal and useful.
- Use tactile arcade-map shapes, thick borders, score coins, and a moving ball.
- Use motion for state: select, save, lock, score, reveal.
- Avoid copied game assets, official tournament marks, and company branding.
- Do not make motion hide the form, scoreboard, or lock timing.
- Provide reduced-motion behavior.

## Copy Direction

Use plain product language:

- account code
- create account
- log in with code
- predict matches
- individual scoreboard
- department scoreboard
- lock time

Avoid language that makes the app feel like betting, payment, or official
company infrastructure.

## Security Direction

The implementation follows these primary-source principles:

- OWASP Session Management: use meaningless, high-entropy session identifiers
  and protect cookies with HttpOnly, SameSite, and Secure where available.
- OWASP Authentication: treat login secrets like credentials; do not store them
  in plaintext.
- OWASP CSRF Prevention: protect state-changing authenticated requests with a
  server-generated token.
- OWASP Authorization: check authorization server-side on every request.

## Data Direction

- Seed fixtures from a dated manual FIFA schedule snapshot until an organizer
  approves an automated source.
- Update results through Admin for v1.
- If a fixture API is added later, cache it server-side. Do not call external
  APIs from every browser page load.
- If forecast or market data is added later, strip bookmaker names, odds prices,
  links, and calls to action. Present only neutral non-actionable signals.

## Sources

- OWASP Session Management Cheat Sheet:
  https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP Authentication Cheat Sheet:
  https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Cross-Site Request Forgery Prevention Cheat Sheet:
  https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- OWASP Authorization Cheat Sheet:
  https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- FIFA World Cup 2026 match schedule:
  https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/articles/match-schedule-fixtures-results-teams-stadiums
- MDN CSS scroll-driven animations:
  https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Scroll-driven_animations
- Motion:
  https://www.motion.dev/
