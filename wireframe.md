# Wireframe Brief v1: Match Picks 2026

## Status

Implemented prototype direction. The approved product shape is account-code
login plus per-match predictions.

## Screen 1: Account

Goal: a colleague can start without reading rules.

Desktop layout:

```text
+-----------------------------------------------------------------------+
| Match Picks                                             Account Predict|
|-----------------------------------------------------------------------|
|                                                                       |
|  Match Picks 2026                 +-------------------------------+   |
|  Create your account once,        | Create account                 |   |
|  keep the account code,           | Name                           |   |
|  predict upcoming matches.        | Department                     |   |
|                                   | Notice checkbox                |   |
|  [ Predict matches ]              | [ Create account ]             |   |
|  [ View scoreboard ]              +-------------------------------+   |
|                                   | Have a code?                   |   |
|                                   | Account code                   |   |
|                                   | [ Log in ]                     |   |
|                                   +-------------------------------+   |
+-----------------------------------------------------------------------+
```

States:

- Logged out: show create-account and code-login panels.
- Account created: show account code in a copyable field, then move user to
  predictions.
- Logged in: show name, department, and a direct action to predictions.

## Screen 2: Predict

Goal: show only the matches that need action, plus enough table context to make
the score meaningful.

```text
+-----------------------------------------------------------------------+
| Predict matches                         Locks 1 hour before kickoff    |
|-----------------------------------------------------------------------|
| Your picks                           The table                         |
| Choose who wins. Draws count too.    You are #12.                      |
| Group A | Mexico [Draw] South Africa #11 Marco 23 pts                  |
| Group B | Canada [Draw] Bosnia       #12 You   21 pts                  |
| [ Save my picks ]                    [ Full table ]                    |
+-----------------------------------------------------------------------+
```

Rules:

- Logged-out users see only the sign-in prompt, not disabled match cards.
- Group-stage match cards show home, draw, away.
- Knockout match cards show home, away.
- Locked cards stay visible but disabled.
- Save confirms in place by updating "Picks saved".

## Screen 3: Scoreboard

Goal: make the two winner tracks obvious.

```text
+-----------------------------------------------------------------------+
| Scoreboard                                                            |
| Accounts  Predictions  Completed matches                              |
|-----------------------------------------------------------------------|
| Individual scoreboard             Department scoreboard                |
| #1 Sam | Operations | 9 pts        #1 Operations | 6.5 avg             |
| #2 Lee | Product    | 6 pts        #2 Product    | 5.0 avg             |
|                                                                       |
| Upcoming lock times              Pick totals after lock                |
+-----------------------------------------------------------------------+
```

Scoring:

- Correct result is 3 points.
- Department ranking uses average points first, then total points.

## Screen 4: Admin

Goal: organizer can run the game without touching code for common tasks.

Admin actions:

- Enter admin key.
- Set lock window.
- Export CSV.
- Add a match.
- Set match status and result.
- Reset an account code.
- Remove an account.

Known gap:

- Fixture editing is intentionally basic. Bulk import, venues, and source
  metadata can be added later if needed.

## Motion System

- Background football-map motion remains decorative and slow.
- UI motion is reserved for screen changes, card hover, selected pick, and save
  state.
- `prefers-reduced-motion` and the Motion toggle reduce animation to static
  poster behavior.
