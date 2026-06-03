const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function readJson(file) {
  return JSON.parse(read(file));
}

function assertIncludes(text, pattern, label) {
  assert.match(text, pattern, label);
}

function assertExcludes(text, pattern, label) {
  assert.doesNotMatch(text, pattern, label);
}

const legacyFixtureProviderPattern = new RegExp([
  ["API", "_", "FOOTBALL"].join(""),
  ["API", "SPORTS"].join(""),
  ["api", "-", "football"].join(""),
  ["API", "-", "Football"].join(""),
  ["api", "-", "sports"].join(""),
].join("|"), "i");

const packageJson = readJson("package.json");
const vercelJson = readJson("vercel.json");
const envExample = read(".env.example");
const workflow = read(".github/workflows/qa.yml");
const server = read("server.js");
const deployment = read("DEPLOYMENT.md");
const readme = read("README.md");
const privacy = read("PRIVACY.md");
const gitignore = read(".gitignore");
const allText = [
  envExample,
  workflow,
  server,
  deployment,
  readme,
  privacy,
  read("AGENTS.md"),
  read("goal.md"),
  read("thinking.md"),
  read("index.html"),
  read("app.js"),
  read("styles.css"),
].join("\n");
const keyScanText = [
  allText,
  read("scripts/qa-deploy-ready.js"),
  read("scripts/qa-espn-live.js"),
  read("scripts/qa-remote.js"),
].join("\n");
const userFacingText = [
  read("index.html"),
  read("app.js"),
].join("\n");

assert.equal(packageJson.engines.node, "22.x", "Vercel should use Node 22.");
assertIncludes(packageJson.scripts.check, /qa-deploy-ready\.js/, "check script should include deploy readiness.");
assert.equal(packageJson.scripts["qa:espn"], "node scripts/qa-espn-live.js", "ESPN live QA script should exist.");
assert.equal(packageJson.scripts["qa:browser"], "node scripts/qa-browser-deep.js", "Browser QA script should exist.");
assert.equal(packageJson.scripts["qa:handoff"], "node scripts/deploy-handoff.js", "Deploy handoff script should exist.");
assert.equal(packageJson.scripts["qa:prepush"], "npm run qa:release && npm run qa:handoff", "Pre-push gate should run release and then handoff.");
assert.equal(packageJson.scripts["qa:remote"], "node scripts/qa-remote.js", "Remote deploy QA script should exist.");
assert.equal(packageJson.scripts["qa:release"], "node scripts/qa-release.js", "Local release gate should exist.");
assertIncludes(packageJson.scripts.check, /qa-release\.js/, "check script should syntax-check release gate.");
assertIncludes(packageJson.scripts.check, /deploy-handoff\.js/, "check script should syntax-check deploy handoff.");

assert.deepEqual(vercelJson.crons, [{
  path: "/api/cron/sync",
  schedule: "0 6 * * *",
}], "Default Vercel cron should be Hobby-safe.");

const vercelSecurityHeaders = Object.fromEntries(vercelJson.headers[0].headers.map((header) => [header.key, header.value]));
assertIncludes(vercelSecurityHeaders["Content-Security-Policy"], /default-src 'self'/, "Vercel should set same-origin CSP.");
assertIncludes(vercelSecurityHeaders["Content-Security-Policy"], /object-src 'none'/, "Vercel should block object embeds.");
assertIncludes(vercelSecurityHeaders["Content-Security-Policy"], /frame-ancestors 'none'/, "Vercel should block framing.");
assert.equal(vercelSecurityHeaders["X-Content-Type-Options"], "nosniff", "Vercel should prevent content-type sniffing.");
assert.equal(vercelSecurityHeaders["X-Frame-Options"], "DENY", "Vercel should deny framing.");

for (const name of ["ADMIN_PASSWORD", "DATABASE_URL", "CRON_SECRET"]) {
  assertIncludes(envExample, new RegExp(`^${name}=`, "m"), `${name} should be documented in .env.example.`);
  assertIncludes(deployment, new RegExp(`\\b${name}\\b`), `${name} should be documented in deployment checklist.`);
}
assertIncludes(envExample, /randomBytes\(32\)/, ".env.example should show a strong random secret generation command.");
assertIncludes(deployment, /two different values/, "Deployment docs should require separate admin and cron secrets.");
assertIncludes(deployment, /Do not commit them/, "Deployment docs should warn not to commit secrets.");

for (const ignored of ["node_modules/", "artifacts/", "data/state.json", ".env", ".vercel/"]) {
  assertIncludes(gitignore, new RegExp(`(^|\\n)${ignored.replace(".", "\\.").replace("/", "\\/")}`), `${ignored} should be gitignored.`);
}

assertIncludes(server, /ESPN_SCOREBOARD_URL/, "Server should use ESPN scoreboard source.");
assertIncludes(server, /site\.api\.espn\.com\/apis\/site\/v2\/sports\/soccer\/fifa\.world\/scoreboard/, "Server should point to ESPN World Cup scoreboard.");
assertIncludes(server, /Authorization: Bearer \$CRON_SECRET|Cron secret required|CRON_SECRET/, "Server/docs should enforce cron secret.");
assertIncludes(server, /DATABASE_URL is required on Vercel/, "Vercel should fail loudly without Neon database config.");
assertIncludes(server, /storage:\s*usePostgres\(\)\s*\?\s*"postgres"\s*:\s*"local-json"/, "Health config should report active storage backend.");
assertIncludes(server, /CREATE TABLE IF NOT EXISTS app_state[\s\S]+state jsonb NOT NULL[\s\S]+version integer NOT NULL/s, "Postgres storage should create a versioned state table.");
assertIncludes(server, /SELECT state, version FROM app_state/, "Postgres reads should fetch state and version together.");
assertIncludes(server, /WHERE id = \$\{STATE_ROW_ID\} AND version = \$\{Number\(expectedVersion\)\}/, "Postgres writes should guard on expected version.");
assertIncludes(server, /RETURNING version/, "Postgres writes should return the stored version.");
assertIncludes(server, /async function mutateState/, "Participant writes should use retryable state mutation support.");
assertIncludes(server, /syncFixturesAndPersist/, "Fixture sync should retry stale writes for duplicate cron/admin syncs.");
assert.equal((server.match(/await writeState\(state\)/g) || []).length, 2, "Direct state writes should stay inside retry helpers.");
assertIncludes(server, /Content-Security-Policy/, "Server should send security headers.");
assertIncludes(server, /X-Content-Type-Options/, "Server should prevent content-type sniffing.");
assertIncludes(server, /Cache-Control.+no-store/s, "Dynamic server responses should disable caching.");
assertIncludes(server, /Cross-origin request blocked/, "Mutating API routes should reject mismatched origins.");
assertIncludes(server, /function timingSafeHashString/, "Server should have a hash-then-timing-safe helper for secret comparisons.");
assertIncludes(server, /function requireAdmin[\s\S]+timingSafeHashString/, "Admin guard should compare organizer key through timing-safe hashes.");
assertIncludes(server, /function requireCron[\s\S]+timingSafeHashString/, "Cron guard should compare bearer secret through timing-safe hashes.");
assertIncludes(server, /forwardedProto === "https"/, "Session cookie should become Secure behind HTTPS.");
assertIncludes(server, /SameSite=Lax/, "Session cookie should use SameSite=Lax.");
assertIncludes(server, /HttpOnly/, "Session cookie should be HttpOnly.");
assertIncludes(server, /\/api\/health/, "Server should expose health endpoint.");
assertIncludes(server, /name:\s*"state-read"/, "Health endpoint should report state-read status.");
assertIncludes(deployment, /Authorization: Bearer \$CRON_SECRET/, "Deployment docs should explain Vercel cron auth.");
assertIncludes(deployment, /Do not add an ESPN key/, "Deployment docs should state live data needs no API key.");
assertIncludes(deployment, /duplicate or\s+concurrent invocations/, "Deployment docs should call out duplicate cron behavior.");
assertIncludes(deployment, /account, login, logout, and prediction writes also retry/, "Deployment docs should mention participant write retries.");
assertIncludes(deployment, /Organizer settings, result entry, code reset, and account removal writes/, "Deployment docs should mention organizer write retries.");
assertIncludes(deployment, /\/api\/health/, "Deployment docs should include health check.");
assertIncludes(deployment, /QA_REMOTE_URL/, "Deployment docs should include remote smoke command.");
assertIncludes(deployment, /QA_REMOTE_CRON_SECRET/, "Deployment docs should include remote cron smoke secret.");
assertIncludes(deployment, /normalized fixture previews/, "Deployment docs should mention remote normalized fixture-preview checks.");
assertIncludes(deployment, /odds\/sportsbook data[\s\S]+ignores those fields/, "Deployment docs should explain ESPN odds fields are ignored.");
assertIncludes(readme, /QA_REMOTE_URL/, "README should document remote smoke URL.");
assertIncludes(readme, /npm run qa:remote/, "README should include remote Vercel/Neon smoke.");
assertIncludes(readme, /npm run qa:prepush/, "README should include one-command local pre-push gate.");
assertIncludes(readme, /npm run qa:release/, "README should include local release gate.");
assertIncludes(readme, /separate random values/, "README should require separate admin and cron secrets.");
assertIncludes(readme, /No live-data API key is required/, "README should state live data needs no API key.");
assertIncludes(readme, /Self-contained frontend/, "README should document the no-CDN frontend posture.");
assertIncludes(readme, /normalized ESPN\s+fixture preview evidence/, "README should mention remote ESPN fixture-preview evidence.");
assertIncludes(readme, /PRIVACY\.md/, "README should link privacy and risk notes.");
assertIncludes(deployment, /npm run qa:release/, "Deployment docs should include local release gate before push.");
assertIncludes(deployment, /npm run qa:prepush/, "Deployment docs should include one-command local pre-push gate.");
assertIncludes(deployment, /PRIVACY\.md/, "Deployment docs should link privacy and risk notes.");
assertIncludes(deployment, /no CDN scripts, web fonts,\s+analytics, or remote media/, "Deployment docs should document the self-contained frontend posture.");
assertIncludes(privacy, /Display name[\s\S]+Department name[\s\S]+Match picks/, "Privacy notes should list collected data.");
assertIncludes(privacy, /public JSON[\s\S]+CSV exports/, "Privacy notes should state secrets must not appear in public output.");
assertIncludes(privacy, /Vercel[\s\S]+GitHub repository secrets/, "Privacy notes should state where deploy secrets belong.");
assertIncludes(privacy, /organizer can remove an account/, "Privacy notes should document deletion path.");
assertIncludes(privacy, /No company branding[\s\S]+No company login[\s\S]+No payment collection[\s\S]+No betting/, "Privacy notes should state risk boundaries.");
assertIncludes(read("scripts/qa-release.js"), /qa:deploy/, "Release gate should run deploy readiness.");
assertIncludes(read("scripts/qa-release.js"), /qa:loop/, "Release gate should run repeated backend QA.");
assertIncludes(read("scripts/qa-release.js"), /External gates still required/, "Release gate should state remaining external gates.");
assertIncludes(read("scripts/qa-release.js"), /release-report\.json/, "Release gate should write a JSON artifact.");
assertIncludes(read("scripts/qa-release.js"), /release-report\.md/, "Release gate should write a markdown artifact.");
assertIncludes(read("scripts/deploy-handoff.js"), /handoff-report\.json/, "Deploy handoff should write a JSON artifact.");
assertIncludes(read("scripts/deploy-handoff.js"), /handoff-report\.md/, "Deploy handoff should write a markdown artifact.");
assertIncludes(read("scripts/deploy-handoff.js"), /requiredEnv:\s*\["DATABASE_URL", "ADMIN_PASSWORD", "CRON_SECRET"\]/, "Deploy handoff should list required Vercel env vars.");
assertIncludes(read("scripts/deploy-handoff.js"), /separate random values/, "Deploy handoff should remind deployers to use separate secrets.");
assertIncludes(read("scripts/deploy-handoff.js"), /No live-data API key is required/, "Deploy handoff should remind deployers that no fixture API key is needed.");
assertIncludes(read("scripts/deploy-handoff.js"), /git init/, "Deploy handoff should list Git initialization commands when needed.");
assertIncludes(read("scripts/deploy-handoff.js"), /staleReason/, "Deploy handoff should detect stale release artifacts.");
assertIncludes(read("scripts/deploy-handoff.js"), /const espn = markStale/, "Deploy handoff should stale-check ESPN live artifacts.");
assertIncludes(read("scripts/deploy-handoff.js"), /const remote = markStale/, "Deploy handoff should stale-check remote smoke artifacts.");
assertIncludes(readme, /release-report\.md/, "README should mention release report artifact.");
assertIncludes(readme, /handoff-report\.md/, "README should mention handoff report artifact.");
assertIncludes(readme, /stale relative to the current source files/, "README should mention stale release detection.");
assertIncludes(readme, /ESPN,\s+browser, and remote smoke artifacts stale/, "README should mention external artifact stale detection.");
assertIncludes(deployment, /release-report\.md/, "Deployment docs should mention release report artifact.");
assertIncludes(deployment, /handoff-report\.md/, "Deployment docs should mention handoff report artifact.");
assertIncludes(deployment, /reports a stale release/, "Deployment docs should explain stale handoff recovery.");
assertIncludes(deployment, /ESPN,\s+browser, and remote smoke artifacts stale/, "Deployment docs should mention external artifact stale detection.");
assertIncludes(read("scripts/qa-remote.js"), /config\.storage,\s*"postgres"/, "Remote smoke should verify Neon/Postgres storage.");
assertIncludes(read("scripts/qa-remote.js"), /Set QA_REMOTE_ADMIN_PASSWORD/, "Remote smoke should require admin password for cleanup.");
assertIncludes(read("scripts/qa-remote.js"), /Set QA_REMOTE_CRON_SECRET/, "Remote smoke should require cron secret for private sync.");
assertIncludes(read("scripts/qa-remote.js"), /assertApiSecurityHeaders/, "Remote smoke should verify deployed API security headers.");
assertIncludes(read("scripts/qa-remote.js"), /assertNoPublicSecretFields/, "Remote smoke should verify public responses do not leak secrets.");
assertIncludes(read("scripts/qa-remote.js"), /assertSessionCookie/, "Remote smoke should verify deployed session cookie flags.");
assertIncludes(read("scripts/qa-remote.js"), /verifyUnauthorizedGuards/, "Remote smoke should verify admin and cron routes reject anonymous access.");
assertIncludes(read("scripts/qa-remote.js"), /verifyCrossOriginGuard/, "Remote smoke should verify cross-origin writes are blocked.");
assertIncludes(read("scripts/qa-remote.js"), /X-CSRF-Token/, "Remote smoke should send CSRF token when saving predictions.");
assertIncludes(read("scripts/qa-remote.js"), /Prediction save without CSRF should fail/, "Remote smoke should verify CSRF is enforced.");
assertIncludes(read("scripts/qa-remote.js"), /\/api\/cron\/sync/, "Remote smoke should be able to verify private cron sync.");
assertIncludes(read("scripts/qa-remote.js"), /Authorization:\s*`Bearer \$\{bearerToken\}`/, "Remote smoke should send bearer auth for cron sync.");
assertIncludes(read("scripts/qa-remote.js"), /Remote cron sync should report the ESPN public source/, "Remote smoke should verify ESPN source evidence.");
assertIncludes(read("scripts/qa-remote.js"), /Remote synced fixture id should be ESPN-namespaced/, "Remote smoke should verify normalized ESPN fixture previews.");
assertIncludes(read("scripts/qa-remote.js"), /group\$\|group_/, "Remote smoke should accept ESPN's generic group-stage value.");
assertIncludes(read("scripts/qa-remote.js"), /finally[\s\S]+cleanupRemoteAccount/, "Remote smoke should attempt cleanup after signup even if a later step fails.");
assertIncludes(read("scripts/qa-remote.js"), /remote-report\.json/, "Remote smoke should write a JSON artifact.");
assertIncludes(read("scripts/qa-remote.js"), /remote-report\.md/, "Remote smoke should write a markdown artifact.");
assertExcludes(read("scripts/qa-remote.js"), /Remote QA passed\. Set QA_REMOTE_ADMIN_PASSWORD/, "Remote smoke should not pass without cleanup.");
assertIncludes(read("test/smoke.test.js"), /adminState[\s\S]+doesNotMatch[\s\S]+accountCodeHash/, "Backend tests should verify admin state does not expose private storage fields.");
assertIncludes(read("test/smoke.test.js"), /JSON\.stringify\(reset\)[\s\S]+accountCodeHash/, "Backend tests should verify reset-code response does not expose private storage fields.");
assertIncludes(read("test/smoke.test.js"), /JSON\.stringify\(removed\)[\s\S]+accountCode/, "Backend tests should verify removal response does not expose account-code data.");
assertIncludes(read("test/smoke.test.js"), /high-risk account and organizer routes are rate limited/, "Backend tests should verify high-risk route throttling.");
assertIncludes(read("test/smoke.test.js"), /waits for finalized teams before importing fixtures/, "Backend tests should verify unresolved ESPN placeholders are not imported.");
assertIncludes(read("scripts/qa-espn-live.js"), /allowedFixtureKeys/, "ESPN live QA should validate the normalized fixture field contract.");
assertIncludes(read("scripts/qa-espn-live.js"), /assertRawEventShape/, "ESPN live QA should validate raw ESPN event paths.");
assertIncludes(read("scripts/qa-espn-live.js"), /espn-live-report\.json/, "ESPN live QA should write a JSON artifact.");
assertIncludes(read("scripts/qa-espn-live.js"), /espn-live-report\.md/, "ESPN live QA should write a markdown artifact.");
assertIncludes(readme, /espn-live-report\.md/, "README should mention ESPN live report artifact.");
assertIncludes(deployment, /espn-live-report\.md/, "Deployment docs should mention ESPN live report artifact.");
assertIncludes(read("scripts/qa-browser-deep.js"), /finishedAt/, "Browser QA should timestamp its report.");
assertIncludes(read("scripts/qa-browser-deep.js"), /screenshots/, "Browser QA report should list screenshots.");
assertIncludes(read("scripts/deploy-handoff.js"), /deep-report\.json/, "Deploy handoff should read the browser QA artifact.");
assertIncludes(readme, /deep-report\.json/, "README should mention browser report artifact.");
assertIncludes(deployment, /deep-report\.json/, "Deployment docs should mention browser report artifact.");
assertIncludes(read("test/copy.test.js"), /preserves reduced-motion controls/, "Static QA should cover reduced-motion hooks.");
assertIncludes(read("test/copy.test.js"), /mobile layout safeguards/, "Static QA should cover mobile layout safeguards.");
assertIncludes(read("test/copy.test.js"), /accessibility and status semantics/, "Static QA should cover accessibility semantics.");
assertIncludes(read("test/copy.test.js"), /frontend stays self-contained and lightweight/, "Static QA should cover frontend performance and external asset creep.");

assertIncludes(workflow, /npm run qa\b/, "CI should run deterministic QA.");
assertIncludes(workflow, /runs-on:\s*ubuntu-latest/, "CI browser QA should run on Linux for a more reliable Chromium host.");
assertIncludes(workflow, /playwright install --with-deps chromium/, "CI should install Chromium with Linux browser dependencies.");
assertIncludes(workflow, /npm run qa:espn\b/, "CI should run ESPN live smoke.");
assertIncludes(workflow, /npm run qa:browser\b/, "CI should run browser QA.");
assertIncludes(workflow, /npm run qa:handoff[\s\S]+if: always\(\)/, "CI should always write a handoff report before artifact upload.");
assertIncludes(workflow, /npm run qa:release\b/, "CI should run the local release gate.");
assertIncludes(workflow, /artifacts\/qa/, "CI should upload QA artifacts.");
assertIncludes(workflow, /remote-vercel-neon/, "CI should expose an optional deployed Vercel/Neon smoke job.");
assertIncludes(workflow, /QA_REMOTE_URL/, "CI remote job should pass the deployed URL to qa:remote.");
assertIncludes(workflow, /QA_REMOTE_ADMIN_PASSWORD/, "CI remote job should support cleanup through admin secret.");
assertIncludes(workflow, /QA_REMOTE_CRON_SECRET/, "CI remote job should support private cron sync verification.");
assertIncludes(workflow, /remote-qa-artifacts/, "CI remote job should upload remote smoke artifacts.");
assertExcludes(workflow, legacyFixtureProviderPattern, "CI should not depend on the old fixture provider.");

assertIncludes(deployment, /API security headers/, "Deployment docs should mention remote header checks.");
assertIncludes(deployment, /secure session cookie flags/, "Deployment docs should mention remote cookie checks.");
assertIncludes(deployment, /CSRF enforcement/, "Deployment docs should mention remote CSRF checks.");
assertIncludes(deployment, /requires both secrets/, "Deployment docs should say remote CI requires admin and cron secrets.");
assertIncludes(deployment, /remote-report\.md/, "Deployment docs should mention remote smoke report artifact.");
assertIncludes(deployment, /remote-qa-artifacts/, "Deployment docs should mention remote smoke artifact upload.");
assertIncludes(readme, /remote smoke requires them/, "README should say remote smoke requires admin and cron secrets.");
assertIncludes(readme, /remote-report\.md/, "README should mention remote smoke report artifact.");
assertIncludes(readme, /remote-qa-artifacts/, "README should mention remote smoke artifact upload.");

assertExcludes(keyScanText, /\b[a-f0-9]{32}\b/i, "Repo must not contain raw 32-character hex API keys.");
assertExcludes(allText, legacyFixtureProviderPattern, "Repo should be ESPN-only.");
assertExcludes(userFacingText, /wager|stake|buy-in|entry fee|cash prize|jackpot|payout/i, "User-facing copy should avoid betting/prize framing.");

console.log("Deploy readiness checks passed.");
