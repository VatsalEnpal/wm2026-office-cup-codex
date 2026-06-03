const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function size(file) {
  return fs.statSync(path.join(root, file)).size;
}

test("visible UI copy focuses on account code login and match predictions", () => {
  const html = read("index.html");
  assert.match(html, /New here/);
  assert.match(html, /Have a code/);
  assert.match(html, /Create account/);
  assert.match(html, /Save your code/);
  assert.match(html, /Pick matches/);
  assert.match(html, /Watch scores/);
  assert.match(html, /Code missing\? Message the person running the game/);
  assert.match(html, /I saved it, go to matches/);
  assert.match(html, /Predict matches/);
  assert.match(html, /Locks before kickoff/);
  assert.match(html, /Individual scoreboard/);
  assert.match(html, /Department scoreboard/);
  assert.match(html, /Department score = average points per account/);
  assert.match(html, /Organizer/);
  assert.match(html, /Add match/);
  assert.match(html, /Sync fixtures/);
  assert.match(html, /Organizer tools require the organizer key/);
  assert.match(html, /Account access codes/);
  assert.match(html, /Your points count for you and\s+your department/);
  assert.doesNotMatch(html, /<a href="#admin">Organizer<\/a>/);
  assert.doesNotMatch(html, /Lost the code|from Admin|Run the room|Room Open|Room map|Side Quest|side quest|crew|Crew|player name|Invite code|invite code|edit link|private link/i);
});

test("risk copy avoids betting and required contribution framing", () => {
  const html = read("index.html");
  assert.match(html, /Unofficial office game/);
  assert.match(html, /No betting/);
  assert.match(html, /No required contribution/);
  assert.doesNotMatch(html, /wager|stake|buy-in|entry fee|cash prize|jackpot|payout|payment/i);
});

test("client copy keeps simple prediction and scoreboard language", () => {
  const js = read("app.js");
  assert.match(js, /Your picks/);
  assert.match(js, /The table/);
  assert.match(js, /Save my picks/);
  assert.match(js, /Signed in as/);
  assert.match(js, /matches are open/);
  assert.match(js, /No pick yet/);
  assert.match(js, /Reset private code/);
  assert.doesNotMatch(js, /Opening opponent|Group opponent|Round of 32|Room connected|players joined|department crew|Side Quest|invite code|invite link|edit link/i);
});

test("client keeps signed-out prediction screen focused on account access", () => {
  const js = read("app.js");
  assert.match(js, /if \(!loggedIn\)/);
  assert.match(js, /Create an account or paste your code first/);
  assert.match(js, /els\.matchList\.innerHTML = ""/);
  assert.doesNotMatch(js, /disabled match cards/i);
});

test("prediction screen uses the backend-selected open match list", () => {
  const js = read("app.js");
  assert.match(js, /const matches = app\.state\.nextFixtures\.length \? app\.state\.nextFixtures/);
  assert.match(js, /const visibleMatches = matches\.length \? matches : \[\]/);
  assert.doesNotMatch(js, /visibleMatches\s*=[\s\S]{0,120}slice\(0,\s*5\)/);
});

test("scoreboard keeps lock times compact and arcade direction final", () => {
  const html = read("index.html");
  const js = read("app.js");
  const css = read("styles.css");
  assert.match(html, /Next locks/);
  assert.doesNotMatch(html, /Upcoming lock times/);
  assert.match(js, /nextFixtures[\s\S]+slice\(0, 5\)/);
  assert.match(css, /Final arcade-map direction/);
  assert.match(css, /color-scheme: light/);
  assert.match(css, /#fixtureList li::before/);
  assert.match(css, /\.board-grid \{\s+grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
});

test("frontend preserves reduced-motion controls and preferences", () => {
  const html = read("index.html");
  const js = read("app.js");
  const css = read("styles.css");
  assert.match(html, /id="motionToggle"[^>]+aria-pressed="false"/);
  assert.match(js, /function setMotionReduced\(reduced\)/);
  assert.match(js, /document\.documentElement\.classList\.toggle\("reduce-motion", reduced\)/);
  assert.match(js, /document\.body\.classList\.toggle\("reduce-motion", reduced\)/);
  assert.match(js, /els\.motionToggle\.setAttribute\("aria-pressed", String\(reduced\)\)/);
  assert.match(js, /window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(js, /prefersReduced\.addEventListener\("change"/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /html\.reduce-motion[\s\S]+animation-duration: 0\.001ms !important/);
  assert.match(css, /body\.reduce-motion[\s\S]+transition-duration: 0\.001ms !important/);
});

test("frontend keeps mobile layout safeguards for dense prediction and board views", () => {
  const html = read("index.html");
  const css = read("styles.css");
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(css, /overflow-x: hidden/);
  assert.match(css, /@media \(max-width: 920px\)[\s\S]+\.play-grid,\s+\.board-grid \{\s+grid-template-columns: 1fr/);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]+\.nav-shell nav \{\s+width: 100%/);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]+\.summary-row span,\s+\.board-table \.dept-row \{\s+grid-template-columns: 1fr/);
  assert.match(css, /\.pick-options label \{\s+min-width: 0/);
  assert.match(css, /\.board-table \.dept-row[\s\S]+minmax\(0, 1fr\)/);
});

test("frontend keeps core accessibility and status semantics", () => {
  const html = read("index.html");
  const js = read("app.js");
  assert.match(html, /<a class="skip-link" href="#predict">Skip to match predictions<\/a>/);
  assert.match(html, /<nav aria-label="App screens">/);
  assert.match(html, /<main>/);
  assert.match(html, /section class="screen account-screen is-active" id="account" aria-labelledby="account-title"/);
  assert.match(html, /section class="screen predict-screen" id="predict" aria-labelledby="predict-title"/);
  assert.match(html, /section class="screen scoreboard-screen" id="scoreboard" aria-labelledby="scoreboard-title"/);
  assert.match(html, /section class="screen admin-screen" id="admin" aria-labelledby="admin-title"/);
  assert.match(html, /class="world" aria-hidden="true"/);
  assert.match(html, /id="signupError" tabindex="-1" hidden/);
  assert.match(html, /id="loginError" tabindex="-1" hidden/);
  assert.match(html, /id="codeCard" hidden aria-live="polite"/);
  assert.match(html, /id="copyStatus" role="status"/);
  assert.match(html, /id="adminStatus" role="status"/);
  assert.match(js, /role="radiogroup" aria-label="\$\{escapeAttr/);
  assert.match(js, /aria-label="Match status"/);
  assert.match(js, /aria-label="Result"/);
});

test("frontend stays self-contained and lightweight", () => {
  const html = read("index.html");
  const js = read("app.js");
  const css = read("styles.css");
  const frontend = `${html}\n${js}\n${css}`;
  assert.ok(size("index.html") < 25_000, "index.html should stay small.");
  assert.ok(size("app.js") < 60_000, "app.js should stay small enough for fast first load.");
  assert.ok(size("styles.css") < 90_000, "styles.css should stay small enough for fast first load.");
  assert.match(html, /<link rel="stylesheet" href="styles\.css">/);
  assert.match(html, /<script src="app\.js"><\/script>/);
  assert.doesNotMatch(frontend, /https?:\/\/|@import|fonts\.googleapis|cdn\.|unpkg|jsdelivr|analytics|gtag/i);
  assert.doesNotMatch(html, /<script[^>]+src=["']https?:\/\//i);
  assert.doesNotMatch(css, /url\(["']?https?:\/\//i);
});

test("vercel deploy config stays hobby-safe by default", () => {
  const config = JSON.parse(read("vercel.json"));
  assert.deepEqual(config.crons, [{
    path: "/api/cron/sync",
    schedule: "0 6 * * *",
  }]);
  const securityHeaders = Object.fromEntries(config.headers[0].headers.map((header) => [header.key, header.value]));
  assert.match(securityHeaders["Content-Security-Policy"], /default-src 'self'/);
  assert.match(securityHeaders["Content-Security-Policy"], /object-src 'none'/);
  assert.match(securityHeaders["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.equal(securityHeaders["X-Content-Type-Options"], "nosniff");
  assert.equal(securityHeaders["X-Frame-Options"], "DENY");
  const docs = read("DEPLOYMENT.md");
  assert.match(docs, /daily cron/);
  assert.match(docs, /CRON_SECRET/);
  assert.match(docs, /Bearer/);
});
