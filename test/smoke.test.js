const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "match-picks-"));
process.env.ADMIN_PASSWORD = "test-admin";
process.env.CRON_SECRET = "test-cron";
process.env.FIXTURE_SYNC_DISABLED = "1";

const { applyExternalFixtures, handleRequest, exportCsv, mutateState, normalizeEspnPayloads, readState, writeState } = require("../server");
const vercelHandler = require("../api/[...path].js");

function inject(method, url, { body, headers, handler = handleRequest } = {}) {
  return new Promise((resolve) => {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = method;
    req.url = url;
    req.headers = { host: "test.local" };
    for (const [key, value] of Object.entries(headers || {})) {
      req.headers[key.toLowerCase()] = value;
    }

    const res = {
      statusCode: 200,
      headers: {},
      writeHead(status, responseHeaders) {
        this.statusCode = status;
        this.headers = responseHeaders || {};
      },
      end(payload = "") {
        resolve({
          status: this.statusCode,
          headers: this.headers,
          text: String(payload),
          json: () => JSON.parse(String(payload || "{}")),
        });
      },
    };

    handler(req, res);
  });
}

async function json(response) {
  const body = response.json();
  if (response.status < 200 || response.status > 299) throw new Error(JSON.stringify(body));
  return body;
}

function cookieFrom(response) {
  const value = response.headers["Set-Cookie"] || response.headers["set-cookie"] || "";
  return Array.isArray(value) ? value[0] : value;
}

test("csv export neutralizes spreadsheet formula cells", () => {
  const csv = exportCsv({
    participants: [{
      id: "participant-1",
      publicCode: "ABC123",
      displayName: "=Formula",
      departmentName: "+Finance",
    }],
    predictions: [],
    fixtures: [],
  });
  assert.match(csv, /ABC123,'=Formula,'\+Finance/);
});

test("espn payload normalization maps fixtures and completed results", () => {
  const fixtures = normalizeEspnPayloads([{
    events: [{
      id: "123",
      name: "Mexico vs South Africa",
      date: "2026-06-11T19:00:00.000Z",
      group: { name: "Group A" },
      competitions: [{
        competitors: [
          {
            homeAway: "home",
            score: "2",
            winner: true,
            team: { displayName: "Mexico" },
          },
          {
            homeAway: "away",
            score: "1",
            winner: false,
            team: { displayName: "South Africa" },
          },
        ],
        status: { type: { completed: true, state: "post" } },
      }],
      odds: [{
        provider: { name: "sportsbook should be ignored" },
        details: "Mexico -110",
      }],
    }],
  }]);
  assert.equal(fixtures.length, 1);
  const fixture = fixtures[0];
  assert.deepEqual(Object.keys(fixture).sort(), [
    "awayScore",
    "awayTeam",
    "externalId",
    "homeScore",
    "homeTeam",
    "id",
    "source",
    "stage",
    "startsAt",
    "status",
    "winner",
  ]);
  assert.equal(fixture.id, "espn-123");
  assert.equal(fixture.homeTeam, "Mexico");
  assert.equal(fixture.awayTeam, "South Africa");
  assert.equal(fixture.stage, "group_a");
  assert.equal(fixture.status, "completed");
  assert.equal(fixture.winner, "home");
  assert.equal(fixture.homeScore, 2);
  assert.equal(fixture.awayScore, 1);
  assert.doesNotMatch(JSON.stringify(fixture), /sportsbook|odds|Mexico -110/i);
});

test("espn payload normalization keeps generic group stage when ESPN has no group letter", () => {
  const fixtures = normalizeEspnPayloads([{
    events: [{
      id: "generic-group",
      name: "Canada vs Belgium",
      date: "2026-06-12T19:00:00.000Z",
      season: { type: { name: "Group Stage" } },
      competitions: [{
        competitors: [
          { homeAway: "home", team: { displayName: "Canada" } },
          { homeAway: "away", team: { displayName: "Belgium" } },
        ],
        status: { type: { completed: false, state: "pre" } },
      }],
    }],
  }]);
  assert.equal(fixtures.length, 1);
  assert.equal(fixtures[0].stage, "group");
  assert.equal(fixtures[0].status, "scheduled");
});

test("espn payload normalization waits for finalized teams before importing fixtures", () => {
  const fixtures = normalizeEspnPayloads([{
    events: [
      {
        id: "winner-placeholder",
        name: "Winner Group A vs Runner-up Group B",
        date: "2026-07-04T19:00:00.000Z",
        competitions: [{
          competitors: [
            { homeAway: "home", team: { displayName: "Winner Group A" } },
            { homeAway: "away", team: { displayName: "Runner-up Group B" } },
          ],
          status: { type: { completed: false, state: "pre" } },
        }],
      },
      {
        id: "tbd-placeholder",
        name: "TBD vs TBD",
        date: "2026-07-05T19:00:00.000Z",
        competitions: [{
          competitors: [
            { homeAway: "home", team: { displayName: "TBD" } },
            { homeAway: "away", team: { displayName: "TBD" } },
          ],
          status: { type: { completed: false, state: "pre" } },
        }],
      },
    ],
  }]);
  assert.deepEqual(fixtures, []);
});

test("espn payload normalization ignores incomplete malformed events", () => {
  const fixtures = normalizeEspnPayloads([{
    events: [{
      id: "bad-date",
      date: "not-a-date",
      competitions: [{
        competitors: [
          { homeAway: "home", team: { displayName: "Mexico" } },
          { homeAway: "away", team: { displayName: "South Africa" } },
        ],
      }],
    }],
  }]);
  assert.deepEqual(fixtures, []);
});

test("partial fixture sync preserves existing saved fixtures", () => {
  const state = {
    predictions: [],
    fixtures: [{
      id: "m1",
      homeTeam: "Mexico",
      awayTeam: "South Africa",
      startsAt: "2026-06-11T19:00:00.000Z",
      stage: "group_a",
      status: "scheduled",
    }],
  };
  const changed = applyExternalFixtures(state, [{
    id: "espn-2",
    externalId: "2",
    source: "espn",
    homeTeam: "Canada",
    awayTeam: "Bosnia and Herzegovina",
    startsAt: "2026-06-12T19:00:00.000Z",
    stage: "group_b",
    status: "scheduled",
  }]);
  assert.equal(changed, true);
  assert.equal(state.fixtures.length, 2);
  assert.ok(state.fixtures.some((fixture) => fixture.id === "m1"));
  assert.ok(state.fixtures.some((fixture) => fixture.id === "espn-2"));
});

test("state writes reject stale versions instead of overwriting", async () => {
  const first = await readState();
  const second = await readState();
  first.settings.organizerContact = "first writer";
  await writeState(first);
  second.settings.organizerContact = "stale writer";
  await assert.rejects(() => writeState(second), /same time/i);
});

test("state mutation helper retries a stale write from a fresh state", async () => {
  let injectedConflict = false;
  const { result } = await mutateState(async (state) => {
    if (!injectedConflict) {
      injectedConflict = true;
      const concurrent = await readState();
      concurrent.settings.organizerContact = "concurrent writer";
      await writeState(concurrent);
    }
    state.settings.organizerContact = "retry writer";
    return { marker: "saved after retry" };
  });
  const after = await readState();
  assert.equal(result.marker, "saved after retry");
  assert.equal(after.settings.organizerContact, "retry writer");
});

test("vercel api fails loudly without neon database config", async () => {
  const oldVercel = process.env.VERCEL;
  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldPostgresUrl = process.env.POSTGRES_URL;
  const oldPrismaUrl = process.env.POSTGRES_PRISMA_URL;
  try {
    process.env.VERCEL = "1";
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.POSTGRES_PRISMA_URL;
    const response = await inject("GET", "/api/state");
    assert.equal(response.status, 500);
    assert.match(response.json().error, /DATABASE_URL/);
  } finally {
    if (oldVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = oldVercel;
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    if (oldPostgresUrl === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = oldPostgresUrl;
    if (oldPrismaUrl === undefined) delete process.env.POSTGRES_PRISMA_URL;
    else process.env.POSTGRES_PRISMA_URL = oldPrismaUrl;
  }
});

test("vercel api fails loudly without cron secret config", async () => {
  const oldVercel = process.env.VERCEL;
  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldCronSecret = process.env.CRON_SECRET;
  try {
    process.env.VERCEL = "1";
    process.env.DATABASE_URL = "postgres://user:password@example.test/db";
    delete process.env.CRON_SECRET;
    const response = await inject("GET", "/api/state");
    assert.equal(response.status, 500);
    assert.match(response.json().error, /CRON_SECRET/);
  } finally {
    if (oldVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = oldVercel;
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    if (oldCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = oldCronSecret;
  }
});

test("health endpoint reports runtime config without secrets", async () => {
  const response = await inject("GET", "/api/health");
  assert.equal(response.status, 200);
  const body = response.json();
  assert.equal(body.ok, true);
  assert.equal(body.config.storage, "local-json");
  assert.equal(body.config.environment, "local");
  assert.equal(body.config.fixtureProvider, "espn");
  assert.equal(body.checks.find((check) => check.name === "state-read").ok, true);
  assert.equal(body.checks.find((check) => check.name === "state-read").detail, "local-json");
  assert.equal(body.stats.fixtures > 0, true);
  assert.doesNotMatch(JSON.stringify(body), /test-admin|test-cron|postgres:\/\/user/i);
});

test("health endpoint reports espn as the live source", async () => {
  const oldVercel = process.env.VERCEL;
  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldCronSecret = process.env.CRON_SECRET;
  const oldSyncDisabled = process.env.FIXTURE_SYNC_DISABLED;
  try {
    delete process.env.VERCEL;
    delete process.env.DATABASE_URL;
    process.env.CRON_SECRET = "test-cron";
    delete process.env.FIXTURE_SYNC_DISABLED;
    const response = await inject("GET", "/api/health");
    assert.equal(response.status, 200);
    const body = response.json();
    assert.equal(body.ok, true);
    assert.equal(body.config.fixtureProvider, "espn");
    assert.equal(body.config.checks.find((check) => check.name === "live-source").ok, true);
    assert.equal(body.checks.find((check) => check.name === "state-read").ok, true);
    assert.doesNotMatch(JSON.stringify(body), /test-cron|postgres:\/\/user/i);
  } finally {
    if (oldVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = oldVercel;
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    if (oldCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = oldCronSecret;
    if (oldSyncDisabled === undefined) delete process.env.FIXTURE_SYNC_DISABLED;
    else process.env.FIXTURE_SYNC_DISABLED = oldSyncDisabled;
  }
});

test("api and static responses include security headers", async () => {
  const api = await inject("GET", "/api/state");
  assert.equal(api.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(api.headers["X-Frame-Options"], "DENY");
  assert.equal(api.headers["Referrer-Policy"], "no-referrer");
  assert.equal(api.headers["Cache-Control"], "no-store");
  assert.match(api.headers["Content-Security-Policy"], /default-src 'self'/);
  assert.match(api.headers["Content-Security-Policy"], /object-src 'none'/);
  assert.match(api.headers["Content-Security-Policy"], /frame-ancestors 'none'/);

  const page = await inject("GET", "/");
  assert.equal(page.status, 200);
  assert.equal(page.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(Object.hasOwn(page.headers, "Cache-Control"), false);
  assert.match(page.headers["Content-Security-Policy"], /script-src 'self'/);
});

test("mutating API routes reject mismatched origin headers", async () => {
  const response = await inject("POST", "/api/signup", {
    headers: {
      Origin: "https://not-the-app.example",
      "X-Forwarded-Proto": "https",
    },
    body: {
      displayName: "Blocked Origin",
      departmentName: "Energy Ops",
      noticeAccepted: true,
    },
  });
  assert.equal(response.status, 403);
  assert.match(response.json().error, /Cross-origin request blocked/);
});

test("signup uses secure session cookie flags and public state hides private fields", async () => {
  const signup = await inject("POST", "/api/signup", {
    headers: { "X-Forwarded-Proto": "https" },
    body: {
      displayName: "Cookie QA",
      departmentName: "Energy Ops",
      noticeAccepted: true,
    },
  });
  assert.equal(signup.status, 201);
  const setCookie = cookieFrom(signup);
  assert.match(setCookie, /(?:^|;\s*)id=/);
  assert.match(setCookie, /;\s*HttpOnly/i);
  assert.match(setCookie, /;\s*SameSite=Lax/i);
  assert.match(setCookie, /;\s*Path=\//i);
  assert.match(setCookie, /;\s*Max-Age=\d+/i);
  assert.match(setCookie, /;\s*Secure/i);

  const signupBody = signup.json();
  assert.match(signupBody.accountCode, /^MP-/);
  assert.ok(signupBody.csrfToken);
  assert.doesNotMatch(JSON.stringify(signupBody), /accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const publicState = await inject("GET", "/api/state");
  assert.equal(publicState.status, 200);
  const publicBody = publicState.json();
  assert.equal(publicBody.me, null);
  assert.equal(publicBody.csrfToken, null);
  assert.doesNotMatch(JSON.stringify(publicBody), /accountCode|accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const authedState = await inject("GET", "/api/state", {
    headers: { Cookie: setCookie.split(";")[0] },
  });
  assert.equal(authedState.status, 200);
  const authedBody = authedState.json();
  assert.equal(authedBody.me.displayName, "Cookie QA");
  assert.ok(authedBody.csrfToken);
  assert.doesNotMatch(JSON.stringify(authedBody), /accountCode|accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const remove = await inject("POST", "/api/admin/remove", {
    headers: { "X-Admin-Key": "test-admin" },
    body: { id: signupBody.me.id },
  });
  assert.equal(remove.status, 200);
  assert.equal(remove.json().stats.accounts, 0);
});

test("vercel catch-all handler serves api state", async () => {
  const response = await inject("GET", "/api/state", { handler: vercelHandler });
  assert.equal(response.status, 200);
  assert.equal(response.json().settings.title, "Match Picks 2026");
});

test("public state reads do not mutate persisted state", async () => {
  const before = await readState();
  const response = await inject("GET", "/api/state");
  const after = await readState();
  assert.equal(response.status, 200);
  assert.equal(after.settings.stateVersion, before.settings.stateVersion);
});

test("admin state reads do not mutate when fixture sync is disabled", async () => {
  const before = await readState();
  const response = await inject("GET", "/api/admin/state", {
    headers: { "X-Admin-Key": "test-admin" },
  });
  const after = await readState();
  assert.equal(response.status, 200);
  assert.equal(after.settings.stateVersion, before.settings.stateVersion);
});

test("cron sync route requires bearer secret", async () => {
  const missingSecret = await inject("GET", "/api/cron/sync");
  assert.equal(missingSecret.status, 401);

  const closeSecret = await inject("GET", "/api/cron/sync", {
    headers: { Authorization: "Bearer test-crop" },
  });
  assert.equal(closeSecret.status, 401);

  const response = await inject("GET", "/api/cron/sync", {
    headers: { Authorization: "Bearer test-cron" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.json().ok, true);
  assert.equal(response.json().sync.skipped, "disabled");
});

test("admin routes require the exact organizer key", async () => {
  const missingKey = await inject("GET", "/api/admin/state");
  assert.equal(missingKey.status, 401);

  const closeKey = await inject("GET", "/api/admin/state", {
    headers: { "X-Admin-Key": "test-admim" },
  });
  assert.equal(closeKey.status, 401);

  const validKey = await inject("GET", "/api/admin/state", {
    headers: { "X-Admin-Key": "test-admin" },
  });
  assert.equal(validKey.status, 200);
});

test("high-risk account and organizer routes are rate limited", async () => {
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const headers = (suffix) => ({ "X-Forwarded-For": `${ip}-${suffix}` });

  let signup;
  for (let index = 0; index < 11; index += 1) {
    signup = await inject("POST", "/api/signup", {
      headers: headers("signup"),
      body: {
        displayName: "A",
        departmentName: "Energy Ops",
        noticeAccepted: false,
      },
    });
  }
  assert.equal(signup.status, 429);
  assert.match(signup.json().errors.join(" "), /Too many account attempts/);

  let login;
  for (let index = 0; index < 16; index += 1) {
    login = await inject("POST", "/api/login", {
      headers: headers("login"),
      body: { accountCode: "MP-WRNG-WRNG-WRNG-WRNG" },
    });
  }
  assert.equal(login.status, 429);
  assert.match(login.json().error, /Too many login attempts/);

  let prediction;
  for (let index = 0; index < 121; index += 1) {
    prediction = await inject("POST", "/api/predictions", {
      headers: headers("prediction"),
      body: { fixtureId: "m1", pick: "home" },
    });
  }
  assert.equal(prediction.status, 429);
  assert.match(prediction.json().error, /Too many prediction saves/);

  let admin;
  for (let index = 0; index < 61; index += 1) {
    admin = await inject("GET", "/api/admin/state", {
      headers: {
        ...headers("admin"),
        "X-Admin-Key": "wrong-admin",
      },
    });
  }
  assert.equal(admin.status, 429);
  assert.match(admin.json().error, /Too many organizer attempts/);
});

test("cron sync retries once when another writer updates state first", async () => {
  const oldSyncDisabled = process.env.FIXTURE_SYNC_DISABLED;
  const oldFetch = global.fetch;
  let wroteConcurrently = false;
  try {
    delete process.env.FIXTURE_SYNC_DISABLED;
    global.fetch = async () => {
      if (!wroteConcurrently) {
        wroteConcurrently = true;
        const concurrentState = await readState();
        concurrentState.settings.organizerContact = "concurrent sync writer";
        await writeState(concurrentState);
      }
      return {
        ok: true,
        json: async () => ({
          events: [{
            id: "retry-1",
            name: "Mexico vs South Africa",
            date: "2026-06-11T19:00:00.000Z",
            group: { name: "Group A" },
            competitions: [{
              competitors: [
                { homeAway: "home", team: { displayName: "Mexico" } },
                { homeAway: "away", team: { displayName: "South Africa" } },
              ],
              status: { type: { completed: false, state: "pre" } },
            }],
          }],
        }),
      };
    };
    const response = await inject("GET", "/api/cron/sync", {
      headers: { Authorization: "Bearer test-cron" },
    });
    const body = response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.sync.provider, "espn");
    assert.equal(body.sync.source, "ESPN public scoreboard API");
    assert.equal(body.sync.count, 1);
    assert.deepEqual(body.sync.firstFixtures, [{
      id: "espn-retry-1",
      externalId: "retry-1",
      source: "espn",
      homeTeam: "Mexico",
      awayTeam: "South Africa",
      startsAt: "2026-06-11T19:00:00.000Z",
      stage: "group_a",
      status: "scheduled",
      winner: null,
    }]);
    assert.equal(body.settings.organizerContact, "concurrent sync writer");
  } finally {
    if (oldSyncDisabled === undefined) delete process.env.FIXTURE_SYNC_DISABLED;
    else process.env.FIXTURE_SYNC_DISABLED = oldSyncDisabled;
    global.fetch = oldFetch;
  }
});

test("cron sync reports provider failure when live data cannot be fetched", async () => {
  const oldSyncDisabled = process.env.FIXTURE_SYNC_DISABLED;
  const oldFetch = global.fetch;
  try {
    delete process.env.FIXTURE_SYNC_DISABLED;
    global.fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    });
    const response = await inject("GET", "/api/cron/sync", {
      headers: { Authorization: "Bearer test-cron" },
    });
    assert.equal(response.status, 502);
    const body = response.json();
    assert.equal(body.ok, false);
    assert.equal(body.sync.ok, false);
    assert.match(body.sync.error, /ESPN 503/);
    assert.match(body.settings.lastFixtureSyncStatus, /API sync failed/);
  } finally {
    if (oldSyncDisabled === undefined) delete process.env.FIXTURE_SYNC_DISABLED;
    else process.env.FIXTURE_SYNC_DISABLED = oldSyncDisabled;
    global.fetch = oldFetch;
  }
});

test("organizer route serves the app without a public organizer tab", async () => {
  const response = await inject("GET", "/organizer");
  assert.equal(response.status, 200);
  assert.match(response.text, /Match Picks 2026/);
  assert.match(response.text, /id="admin"/);
  assert.doesNotMatch(response.text, /<a href="#admin">Organizer<\/a>/);
});

test("account code login, match prediction, scoring, reset, export, and removal", async () => {
  const initial = await json(await inject("GET", "/api/state"));
  assert.equal(initial.stats.accounts, 0);
  assert.equal(initial.nextFixtures.length, 10);
  assert.equal(initial.nextFixtures[0].allowDraw, true);
  assert.equal(initial.nextFixtures[0].label, "Mexico vs South Africa");
  assert.deepEqual(initial.nextFixtures.slice(0, 5).map((fixture) => fixture.label), [
    "Mexico vs South Africa",
    "South Korea vs Czechia",
    "Canada vs Bosnia and Herzegovina",
    "United States vs Paraguay",
    "Haiti vs Scotland",
  ]);
  assert.deepEqual(initial.departments.map((department) => department.name), [
    "Energy Ops",
    "Energy Tech",
    "Energy Invoicing",
    "Energy CS",
    "Energy Finance",
  ]);
  assert.doesNotMatch(JSON.stringify(initial.fixtures), /Opening opponent|Group opponent|Round of 32 [A-Z]/);

  const badFixture = await inject("POST", "/api/admin/fixture", {
    headers: { "X-Admin-Key": "test-admin" },
    body: {
      homeTeam: "Test",
      awayTeam: "Other",
      stage: "not_a_stage",
      startsAt: "2026-06-20T19:00:00.000Z",
    },
  });
  assert.equal(badFixture.status, 400);

  const resultWithoutWinner = await inject("POST", "/api/admin/fixture", {
    headers: { "X-Admin-Key": "test-admin" },
    body: {
      fixtureId: initial.nextFixtures[0].id,
      status: "completed",
      winner: "",
    },
  });
  assert.equal(resultWithoutWinner.status, 400);
  assert.match(resultWithoutWinner.json().error, /result/i);

  const addedFixture = await json(await inject("POST", "/api/admin/fixture", {
    headers: { "X-Admin-Key": "test-admin" },
    body: {
      homeTeam: "Norway",
      awayTeam: "Senegal",
      stage: "group_i",
      startsAt: "2026-06-20T19:00:00.000Z",
    },
  }));
  assert.ok(addedFixture.fixtures.some((fixture) => fixture.label === "Norway vs Senegal"));

  const signupResponse = await inject("POST", "/api/signup", {
    body: {
      displayName: "Sam",
      departmentName: "Operations",
      noticeAccepted: true,
    },
  });
  const signup = await json(signupResponse);
  const signupCookie = cookieFrom(signupResponse);
  assert.match(signup.accountCode, /^MP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.match(signupCookie, /id=/);
  assert.equal(signup.me.displayName, "Sam");
  assert.ok(signup.csrfToken);

  const authedState = await json(await inject("GET", "/api/state", {
    headers: { Cookie: signupCookie },
  }));
  assert.equal(authedState.me.displayName, "Sam");
  assert.equal(Object.hasOwn(authedState.me, "publicCode"), false);
  assert.equal(Object.hasOwn(authedState.me, "createdAt"), false);
  assert.ok(authedState.csrfToken);

  const badLogout = await inject("POST", "/api/logout", {
    headers: { Cookie: signupCookie },
  });
  assert.equal(badLogout.status, 403);
  const stillAuthed = await json(await inject("GET", "/api/state", {
    headers: { Cookie: signupCookie },
  }));
  assert.equal(stillAuthed.me.displayName, "Sam");

  const fixtureId = authedState.nextFixtures[0].id;
  const missingCsrf = await inject("POST", "/api/predictions", {
    headers: { Cookie: signupCookie },
    body: { fixtureId, pick: "home" },
  });
  assert.equal(missingCsrf.status, 403);

  const saved = await json(await inject("POST", "/api/predictions", {
    headers: {
      Cookie: signupCookie,
      "X-CSRF-Token": authedState.csrfToken,
    },
    body: { fixtureId, pick: "home" },
  }));
  assert.equal(saved.myPredictions[fixtureId].pick, "home");
  assert.equal(saved.stats.predictions, 1);

  const soonFixtureId = authedState.nextFixtures[1].id;
  await json(await inject("POST", "/api/admin/fixture", {
    headers: { "X-Admin-Key": "test-admin" },
    body: {
      fixtureId: soonFixtureId,
      startsAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      status: "scheduled",
    },
  }));
  const lockedPrediction = await inject("POST", "/api/predictions", {
    headers: {
      Cookie: signupCookie,
      "X-CSRF-Token": saved.csrfToken,
    },
    body: { fixtureId: soonFixtureId, pick: "home" },
  });
  assert.equal(lockedPrediction.status, 400);
  assert.match(lockedPrediction.json().error, /locked/i);

  await json(await inject("POST", "/api/logout", {
    headers: {
      Cookie: signupCookie,
      "X-CSRF-Token": saved.csrfToken,
    },
  }));

  const loggedOutState = await json(await inject("GET", "/api/state"));
  assert.equal(loggedOutState.me, null);

  const loginResponse = await inject("POST", "/api/login", {
    body: { accountCode: signup.accountCode },
  });
  const login = await json(loginResponse);
  const loginCookie = cookieFrom(loginResponse);
  assert.equal(login.me.displayName, "Sam");
  assert.match(loginCookie, /id=/);

  const scored = await json(await inject("POST", "/api/admin/fixture", {
    headers: { "X-Admin-Key": "test-admin" },
    body: { fixtureId, status: "completed", winner: "home" },
  }));
  assert.equal(scored.individualStandings[0].totalPoints, 3);
  assert.equal(scored.individualStandings[0].correctPicks, 1);
  assert.equal(Object.hasOwn(scored.individualStandings[0], "publicCode"), false);
  assert.equal(Object.hasOwn(scored.individualStandings[0], "createdAt"), false);
  assert.equal(scored.departmentStandings[0].department, "Operations");
  assert.equal(scored.departmentStandings[0].averagePoints, 3);

  const adminStateResponse = await inject("GET", "/api/admin/state", {
    headers: { "X-Admin-Key": "test-admin" },
  });
  assert.equal(adminStateResponse.status, 200);
  const adminState = adminStateResponse.json();
  assert.equal(adminState.participants[0].displayName, "Sam");
  assert.equal(adminState.participants[0].codeResetRequired, false);
  assert.doesNotMatch(JSON.stringify(adminState), /accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const exportResponse = await inject("GET", "/api/admin/export", {
    headers: { "X-Admin-Key": "test-admin" },
  });
  assert.equal(exportResponse.status, 200);
  const csv = exportResponse.text;
  assert.match(csv, /public_code,display_name,department,fixture,stage,pick,result,points/);
  assert.doesNotMatch(csv, /accountCode|account_code|csrf|session|token|hash/i);

  const participantId = scored.individualStandings[0].id;
  const reset = await json(await inject("POST", "/api/admin/reset-code", {
    headers: { "X-Admin-Key": "test-admin" },
    body: { id: participantId },
  }));
  assert.match(reset.accountCode, /^MP-/);
  assert.doesNotMatch(JSON.stringify(reset), /accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const oldLogin = await inject("POST", "/api/login", {
    body: { accountCode: signup.accountCode },
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await json(await inject("POST", "/api/login", {
    body: { accountCode: reset.accountCode },
  }));
  assert.equal(newLogin.me.displayName, "Sam");
  assert.doesNotMatch(JSON.stringify(newLogin), /accountCode|accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);

  const removed = await json(await inject("POST", "/api/admin/remove", {
    headers: { "X-Admin-Key": "test-admin" },
    body: { id: participantId },
  }));
  assert.equal(removed.individualStandings.length, 0);
  assert.equal(removed.departmentStandings.length, 0);
  assert.equal(removed.stats.predictions, 0);
  assert.doesNotMatch(JSON.stringify(removed), /accountCode|accountCodeHash|tokenHash|sessions|test-admin|test-cron/i);
});
