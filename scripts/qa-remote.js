const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const baseUrl = normalizeBaseUrl(process.env.QA_REMOTE_URL || process.env.BASE_URL || "");
const adminPassword = process.env.QA_REMOTE_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || "";
const cronSecret = process.env.QA_REMOTE_CRON_SECRET || process.env.CRON_SECRET || "";
const root = path.resolve(__dirname, "..");
const artifactDir = path.join(root, "artifacts", "qa");
const startedAt = new Date().toISOString();
const checks = [];

function normalizeBaseUrl(value) {
  const trimmed = String(value || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function headers(extra = {}) {
  return { "Accept": "application/json", ...extra };
}

function recordCheck(label, detail = "") {
  checks.push({ label, detail, ok: true, at: new Date().toISOString() });
}

function targetOrigin() {
  try {
    return baseUrl ? new URL(baseUrl).origin : "";
  } catch {
    return "";
  }
}

async function request(method, pathname, { body, cookie, adminKey, csrfToken, bearerToken, origin } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: headers({
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(adminKey ? { "X-Admin-Key": adminKey } : {}),
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      ...(origin ? { Origin: origin } : {}),
    }),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${method} ${pathname} returned non-JSON HTTP ${response.status}: ${text.slice(0, 120)}`);
  }
  return {
    status: response.status,
    headers: response.headers,
    json,
  };
}

function cookieFrom(response) {
  const value = response.headers.get("set-cookie") || "";
  return value.split(";")[0] || "";
}

async function expectOk(label, response) {
  assert.ok(response.status >= 200 && response.status < 300, `${label} returned HTTP ${response.status}: ${JSON.stringify(response.json)}`);
  return response.json;
}

function header(response, name) {
  return response.headers.get(name) || "";
}

function assertApiSecurityHeaders(label, response) {
  assert.match(header(response, "content-security-policy"), /default-src 'self'/, `${label} should send same-origin CSP.`);
  assert.match(header(response, "content-security-policy"), /frame-ancestors 'none'/, `${label} should block framing.`);
  assert.equal(header(response, "x-content-type-options"), "nosniff", `${label} should prevent content-type sniffing.`);
  assert.equal(header(response, "x-frame-options"), "DENY", `${label} should deny framing.`);
  assert.equal(header(response, "referrer-policy"), "no-referrer", `${label} should suppress referrers.`);
  assert.equal(header(response, "cache-control"), "no-store", `${label} should disable API response caching.`);
}

function assertNoPublicSecretFields(label, body) {
  const serialized = JSON.stringify(body);
  assert.doesNotMatch(serialized, /accountCodeHash|tokenHash|sessions|adminPassword|cronSecret/i, `${label} should not expose secret storage fields.`);
  if (adminPassword) assert.equal(serialized.includes(adminPassword), false, `${label} should not expose the admin password.`);
  if (cronSecret) assert.equal(serialized.includes(cronSecret), false, `${label} should not expose the cron secret.`);
}

function assertSessionCookie(label, response) {
  const setCookie = header(response, "set-cookie");
  assert.match(setCookie, /(?:^|;\s*)id=/, `${label} should set the session cookie.`);
  assert.match(setCookie, /;\s*HttpOnly/i, `${label} session cookie should be HttpOnly.`);
  assert.match(setCookie, /;\s*SameSite=Lax/i, `${label} session cookie should use SameSite=Lax.`);
  assert.match(setCookie, /;\s*Path=\//i, `${label} session cookie should be path scoped to /.`);
  assert.match(setCookie, /;\s*Max-Age=\d+/i, `${label} session cookie should have Max-Age.`);
  if (baseUrl.startsWith("https://")) assert.match(setCookie, /;\s*Secure/i, `${label} HTTPS session cookie should be Secure.`);
}

async function main() {
  assert.ok(baseUrl, "Set QA_REMOTE_URL to your deployed Vercel URL.");
  assert.ok(targetOrigin(), "Set QA_REMOTE_URL to a valid http(s) URL.");
  assert.ok(adminPassword, "Set QA_REMOTE_ADMIN_PASSWORD to the deployed ADMIN_PASSWORD so remote QA can verify admin cleanup.");
  assert.ok(cronSecret, "Set QA_REMOTE_CRON_SECRET to the deployed CRON_SECRET so remote QA can verify private fixture sync.");
  recordCheck("required remote smoke environment", targetOrigin());
  let displayName = "";
  let cleanedUp = false;
  let flowError = null;
  let cleanupError = null;

  try {
    const healthResponse = await request("GET", "/api/health");
    assertApiSecurityHeaders("health", healthResponse);
    const health = await expectOk("health", healthResponse);
    assert.equal(health.ok, true, "Remote health should be ok.");
    assert.equal(health.config.storage, "postgres", "Remote deploy should use Neon/Postgres storage.");
    assert.equal(health.config.fixtureProvider, "espn", "Remote deploy should use ESPN fixtures.");
    assert.equal(health.checks.find((check) => check.name === "state-read")?.ok, true, "Remote health should prove Neon state can be read.");
    assert.equal(health.checks.find((check) => check.name === "state-read")?.detail, "postgres", "Remote state-read check should report postgres.");
    assertNoPublicSecretFields("health", health);
    recordCheck("health, postgres storage, and state-read", `fixtures=${health.stats?.fixtures ?? "unknown"}`);

    await verifyCronSync();
    await verifyUnauthorizedGuards();
    await verifyCrossOriginGuard();

    const stateResponse = await request("GET", "/api/state");
    assertApiSecurityHeaders("state", stateResponse);
    const state = await expectOk("state", stateResponse);
    assert.equal(state.settings.title, "Match Picks 2026");
    assert.equal(Array.isArray(state.nextFixtures), true);
    assert.equal(Array.isArray(state.individualStandings), true);
    assert.equal(Array.isArray(state.departmentStandings), true);
    assert.equal(state.me, null, "Signed-out state should not include a participant.");
    assert.equal(state.csrfToken, null, "Signed-out state should not include a CSRF token.");
    assertNoPublicSecretFields("signed-out state", state);
    recordCheck("signed-out public state", `openFixtures=${state.stats?.openFixtures ?? "unknown"}`);

    displayName = `QA Remote ${Date.now().toString(36)}`;
    const signup = await request("POST", "/api/signup", {
      body: {
        displayName,
        departmentName: "QA Remote",
        noticeAccepted: true,
      },
    });
    assertApiSecurityHeaders("signup", signup);
    const signupBody = await expectOk("signup", signup);
    assert.match(signupBody.accountCode, /^MP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(signupBody.me.displayName, displayName);
    assert.ok(signupBody.csrfToken, "Signup should return a CSRF token.");
    assertNoPublicSecretFields("signup", signupBody);
    assertSessionCookie("signup", signup);
    const cookie = cookieFrom(signup);
    assert.ok(cookie.includes("id="), "Signup should set a session cookie.");
    recordCheck("signup and secure session cookie");

    const authedResponse = await request("GET", "/api/state", { cookie });
    assertApiSecurityHeaders("authed state", authedResponse);
    const authed = await expectOk("authed state", authedResponse);
    assert.equal(authed.me.displayName, displayName);
    assert.ok(authed.csrfToken, "Authed state should return a CSRF token for writes.");
    assertNoPublicSecretFields("authed state", authed);
    recordCheck("authenticated state and csrf token");

    let predictionChecked = false;
    if (authed.nextFixtures.length) {
      const fixture = authed.nextFixtures.find((item) => !item.isLocked);
      if (fixture) {
        predictionChecked = true;
        const pick = fixture.allowDraw ? "draw" : "home";
        const missingCsrf = await request("POST", "/api/predictions", {
          cookie,
          body: { fixtureId: fixture.id, pick },
        });
        assert.equal(missingCsrf.status, 403, "Prediction save without CSRF should fail.");

        const saved = await request("POST", "/api/predictions", {
          cookie,
          csrfToken: authed.csrfToken || signupBody.csrfToken,
          body: { fixtureId: fixture.id, pick },
        });
        assertApiSecurityHeaders("prediction save", saved);
        const savedBody = await expectOk("prediction save", saved);
        assert.equal(savedBody.myPredictions[fixture.id].pick, pick);
        assertNoPublicSecretFields("prediction save", savedBody);
        recordCheck("prediction csrf enforcement and save", fixture.label || fixture.id);
      }
    }
    if (!predictionChecked) recordCheck("prediction save skipped", "no unlocked fixture in deployed state");
  } catch (error) {
    flowError = error;
  } finally {
    if (displayName) {
      try {
        cleanedUp = await cleanupRemoteAccount(displayName);
      } catch (error) {
        cleanupError = error;
      }
    }
  }

  if (flowError) throw flowError;
  if (cleanupError) throw cleanupError;
  assert.equal(cleanedUp, true, "Remote QA should remove the generated test account.");
  recordCheck("admin cleanup removed generated test account");
  writeReport(true);
  console.log("Remote QA passed, verified private cron sync, and removed the test account.");
}

async function verifyCrossOriginGuard() {
  const response = await request("POST", "/api/signup", {
    origin: "https://not-the-app.example",
    body: {
      displayName: "Blocked Origin",
      departmentName: "QA Remote",
      noticeAccepted: true,
    },
  });
  assertApiSecurityHeaders("cross-origin signup", response);
  assert.equal(response.status, 403, "Remote signup should reject a mismatched Origin header.");
  assert.match(response.json.error || "", /Cross-origin request blocked/i);
  recordCheck("cross-origin write blocking");
}

async function verifyUnauthorizedGuards() {
  const admin = await request("GET", "/api/admin/state");
  assertApiSecurityHeaders("unauthorized admin", admin);
  assert.equal(admin.status, 401, "Remote admin state should reject missing admin key.");

  const cron = await request("GET", "/api/cron/sync");
  assertApiSecurityHeaders("unauthorized cron", cron);
  assert.equal(cron.status, 401, "Remote cron sync should reject missing bearer token.");
  recordCheck("anonymous admin and cron rejection");
}

async function verifyCronSync() {
  const response = await request("GET", "/api/cron/sync", { bearerToken: cronSecret });
  assertApiSecurityHeaders("cron sync", response);
  if (response.status === 401) {
    throw new Error("Remote cron sync rejected QA_REMOTE_CRON_SECRET.");
  }
  const body = await expectOk("cron sync", response);
  assert.equal(body.ok, true, "Remote cron sync should return ok.");
  assert.equal(body.sync.provider, "espn", "Remote cron sync should use ESPN.");
  assert.match(body.sync.source || "", /ESPN public scoreboard API/, "Remote cron sync should report the ESPN public source.");
  assert.equal(Number.isInteger(body.sync.count), true, "Remote cron sync should report a fixture count.");
  assert.ok(body.sync.count > 0, "Remote cron sync should normalize at least one fixture.");
  assert.equal(Array.isArray(body.sync.firstFixtures), true, "Remote cron sync should report first normalized fixtures.");
  assert.ok(body.sync.firstFixtures.length > 0, "Remote cron sync should include a first-fixture preview.");
  for (const fixture of body.sync.firstFixtures) assertRemoteSyncedFixture(fixture);
  assertNoPublicSecretFields("cron sync", body);
  recordCheck("private cron fixture sync", `${body.sync.count} fixtures from ${body.sync.source}`);
}

function assertRemoteSyncedFixture(fixture) {
  assert.match(fixture.id || "", /^espn-/, "Remote synced fixture id should be ESPN-namespaced.");
  assert.equal(fixture.source, "espn", "Remote synced fixture preview should keep ESPN source.");
  assert.ok(fixture.externalId, "Remote synced fixture preview should keep ESPN event id.");
  assert.ok(fixture.homeTeam && fixture.awayTeam, "Remote synced fixture preview should include both teams.");
  assert.notEqual(fixture.homeTeam, fixture.awayTeam, "Remote synced fixture teams should differ.");
  assert.equal(Number.isNaN(new Date(fixture.startsAt).getTime()), false, "Remote synced fixture should have a parseable kickoff.");
  assert.match(fixture.stage || "", /^(group$|group_|round_of_|quarterfinal|semifinal|final)/, "Remote synced fixture should expose a known stage.");
  assert.match(fixture.status || "", /^(scheduled|completed)$/, "Remote synced fixture should expose a valid status.");
}

async function cleanupRemoteAccount(displayName) {
  const adminResponse = await request("GET", "/api/admin/state", { adminKey: adminPassword });
  assertApiSecurityHeaders("admin state", adminResponse);
  const adminState = await expectOk("admin state", adminResponse);
  const participant = adminState.participants.find((item) => item.displayName === displayName);
  if (!participant) return false;
  const removeResponse = await request("POST", "/api/admin/remove", {
    adminKey: adminPassword,
    body: { id: participant.id },
  });
  assertApiSecurityHeaders("admin remove", removeResponse);
  await expectOk("admin remove", removeResponse);
  return true;
}

function writeReport(ok, error) {
  fs.mkdirSync(artifactDir, { recursive: true });
  const report = {
    ok,
    target: targetOrigin(),
    startedAt,
    finishedAt: new Date().toISOString(),
    checks,
    error: error ? error.message : null,
  };
  fs.writeFileSync(path.join(artifactDir, "remote-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(artifactDir, "remote-report.md"), markdownReport(report));
}

function markdownReport(report) {
  const lines = [
    "# Remote Vercel/Neon Smoke Report",
    "",
    `Status: ${report.ok ? "passed" : "failed"}`,
    `Target: ${report.target || "not set"}`,
    `Started: ${report.startedAt}`,
    `Finished: ${report.finishedAt}`,
    "",
    "## Checks",
    "",
    ...report.checks.map((check) => (
      `- ${check.ok ? "PASS" : "FAIL"} ${check.label}${check.detail ? `: ${check.detail}` : ""}`
    )),
    ...(report.error ? ["", "## Error", "", report.error] : []),
    "",
  ];
  return `${lines.join("\n")}\n`;
}

main().catch((error) => {
  writeReport(false, error);
  console.error(error.message);
  process.exit(1);
});
