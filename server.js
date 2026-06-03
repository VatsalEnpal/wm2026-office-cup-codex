const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "state.json");
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const ADMIN_KEY = process.env.ADMIN_PASSWORD || randomToken(18);
const SESSION_COOKIE = "id";
const SESSION_DAYS = 30;
const ESPN_SCOREBOARD_URL = process.env.ESPN_SCOREBOARD_URL || "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world/scoreboard";
const TOURNAMENT_START = "2026-06-11";
const TOURNAMENT_END = "2026-07-19";
const STATE_ROW_ID = "default";

const throttles = new Map();
let sqlClientPromise = null;
let postgresReady = false;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const seedDepartments = [
  "Energy Ops",
  "Energy Tech",
  "Energy Invoicing",
  "Energy CS",
  "Energy Finance",
];

const oldDefaultDepartmentSlugs = new Set([
  "operations",
  "product",
  "growth",
  "sales",
  "finance",
  "people",
  "engineering",
]);

const allowedFixtureStages = [
  "group_a",
  "group_b",
  "group_c",
  "group_d",
  "group_e",
  "group_f",
  "group_g",
  "group_h",
  "group_i",
  "group_j",
  "group_k",
  "group_l",
  "round_of_32",
  "round_of_16",
  "quarterfinal",
  "semifinal",
  "final",
];

const seedTeams = [
  "Algeria",
  "Argentina",
  "Australia",
  "Austria",
  "Belgium",
  "Bosnia and Herzegovina",
  "Brazil",
  "Canada",
  "Cape Verde",
  "Colombia",
  "Croatia",
  "Curacao",
  "Czechia",
  "Ecuador",
  "Egypt",
  "England",
  "France",
  "Germany",
  "Ghana",
  "Haiti",
  "Ivory Coast",
  "Japan",
  "Jordan",
  "Mexico",
  "Morocco",
  "Netherlands",
  "New Zealand",
  "Norway",
  "Panama",
  "Paraguay",
  "Portugal",
  "Qatar",
  "Saudi Arabia",
  "Scotland",
  "Senegal",
  "South Africa",
  "South Korea",
  "Spain",
  "Switzerland",
  "Tunisia",
  "Turkey",
  "United States",
  "Uruguay",
  "Uzbekistan",
];

const seedFixtures = [
  {
    id: "m1",
    homeTeam: "Mexico",
    awayTeam: "South Africa",
    startsAt: "2026-06-11T19:00:00.000Z",
    stage: "group_a",
    status: "scheduled",
  },
  {
    id: "m2",
    homeTeam: "South Korea",
    awayTeam: "Czechia",
    startsAt: "2026-06-12T02:00:00.000Z",
    stage: "group_a",
    status: "scheduled",
  },
  {
    id: "m3",
    homeTeam: "Canada",
    awayTeam: "Bosnia and Herzegovina",
    startsAt: "2026-06-12T19:00:00.000Z",
    stage: "group_b",
    status: "scheduled",
  },
  {
    id: "m4",
    homeTeam: "United States",
    awayTeam: "Paraguay",
    startsAt: "2026-06-13T01:00:00.000Z",
    stage: "group_d",
    status: "scheduled",
  },
  {
    id: "m5",
    homeTeam: "Haiti",
    awayTeam: "Scotland",
    startsAt: "2026-06-13T16:00:00.000Z",
    stage: "group_c",
    status: "scheduled",
  },
  {
    id: "m6",
    homeTeam: "Australia",
    awayTeam: "Turkey",
    startsAt: "2026-06-13T19:00:00.000Z",
    stage: "group_d",
    status: "scheduled",
  },
  {
    id: "m7",
    homeTeam: "Brazil",
    awayTeam: "Morocco",
    startsAt: "2026-06-13T22:00:00.000Z",
    stage: "group_c",
    status: "scheduled",
  },
  {
    id: "m8",
    homeTeam: "Qatar",
    awayTeam: "Switzerland",
    startsAt: "2026-06-14T01:00:00.000Z",
    stage: "group_b",
    status: "scheduled",
  },
  {
    id: "m9",
    homeTeam: "Ivory Coast",
    awayTeam: "Ecuador",
    startsAt: "2026-06-14T16:00:00.000Z",
    stage: "group_e",
    status: "scheduled",
  },
  {
    id: "m10",
    homeTeam: "Germany",
    awayTeam: "Curacao",
    startsAt: "2026-06-14T19:00:00.000Z",
    stage: "group_e",
    status: "scheduled",
  },
];

function nowIso() {
  return new Date().toISOString();
}

function hash(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function randomBase32(length) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  while (out.length < length) {
    const byte = crypto.randomBytes(1)[0];
    if (byte < alphabet.length * 8) out += alphabet[byte % alphabet.length];
  }
  return out;
}

function generateAccountCode() {
  return `MP-${randomBase32(4)}-${randomBase32(4)}-${randomBase32(4)}-${randomBase32(4)}`;
}

function normalizeAccountCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function hashAccountCode(accountCode) {
  const salt = randomToken(16);
  const digest = crypto.scryptSync(normalizeAccountCode(accountCode), salt, 32).toString("base64url");
  return `scrypt$${salt}$${digest}`;
}

function verifyAccountCode(accountCode, storedHash) {
  if (!storedHash || !storedHash.startsWith("scrypt$")) return false;
  const [, salt, digest] = storedHash.split("$");
  if (!salt || !digest) return false;
  const actual = crypto.scryptSync(normalizeAccountCode(accountCode), salt, 32).toString("base64url");
  return timingSafeString(actual, digest);
}

function timingSafeString(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function timingSafeHashString(a, b) {
  return timingSafeString(hash(a), hash(b));
}

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function safeSlug(value) {
  return normalizeName(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function teamCode(name) {
  const clean = normalizeName(name).replace(/[^A-Za-z]/g, "");
  return (clean.slice(0, 3) || "TBD").toUpperCase();
}

function ensureData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    writeJsonState(seedState());
    return;
  }
  const state = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  const migrated = migrateState(state);
  if (migrated.changed) writeJsonState(migrated.state);
}

function seedState() {
  const createdAt = nowIso();
  return {
    settings: {
      title: "Match Picks 2026",
      phase: "group",
      lockWindowMinutes: 60,
      disclaimerVersion: "v2",
      organizerContact: "organizer",
      sourceSnapshot: createdAt,
      fixtureSource: "ESPN public scoreboard API",
      fixtureVersion: "2026-06-02-espn-schedule-fallback-v2",
      fixtureProvider: "espn",
      lastFixtureSyncAt: null,
      lastFixtureSyncStatus: "Not synced yet.",
      departmentVersion: "energy-v1",
      stateVersion: 0,
    },
    departments: seedDepartments.map((name, index) => ({
      id: `dept-${index + 1}`,
      name,
      normalizedName: safeSlug(name),
      approved: true,
      createdAt,
    })),
    teams: seedTeams.map((name, index) => ({
      id: `team-${index + 1}`,
      name,
      code: teamCode(name),
    })),
    fixtures: seedFixtures,
    participants: [],
    predictions: [],
    sessions: [],
    audit: [],
  };
}

function migrateState(input) {
  const state = input && typeof input === "object" ? input : seedState();
  let changed = false;
  const seeded = seedState();

  if (!state.settings || state.settings.title !== "Match Picks 2026") {
    state.settings = {
      ...seeded.settings,
      ...(state.settings || {}),
      title: "Match Picks 2026",
      phase: state.settings?.phase === "open" ? "group" : state.settings?.phase || "group",
      lockWindowMinutes: Number(state.settings?.lockWindowMinutes || 60),
    };
    changed = true;
  }
  if (!state.settings.lockWindowMinutes) {
    state.settings.lockWindowMinutes = 60;
    changed = true;
  }
  if (!Number.isInteger(state.settings.stateVersion)) {
    state.settings.stateVersion = 0;
    changed = true;
  }
  if (!state.settings.fixtureSource) {
    state.settings.fixtureSource = seeded.settings.fixtureSource;
    changed = true;
  }
  if (!state.settings.fixtureProvider) {
    state.settings.fixtureProvider = seeded.settings.fixtureProvider;
    changed = true;
  }
  if (!Object.hasOwn(state.settings, "lastFixtureSyncAt")) {
    state.settings.lastFixtureSyncAt = seeded.settings.lastFixtureSyncAt;
    changed = true;
  }
  if (!state.settings.lastFixtureSyncStatus) {
    state.settings.lastFixtureSyncStatus = seeded.settings.lastFixtureSyncStatus;
    changed = true;
  }
  if (!Array.isArray(state.departments) || !state.departments.length) {
    state.departments = seeded.departments;
    changed = true;
  }
  if (state.settings.departmentVersion !== seeded.settings.departmentVersion) {
    const participantDepartments = new Set(state.participants?.filter((participant) => !participant.removedAt).map((participant) => safeSlug(participant.departmentName)) || []);
    const seedSlugs = new Set(seedDepartments.map(safeSlug));
    state.departments = state.departments.filter((department) => {
      const slug = department.normalizedName || safeSlug(department.name);
      if (seedSlugs.has(slug)) return true;
      if (!oldDefaultDepartmentSlugs.has(slug)) return true;
      return participantDepartments.has(slug);
    });
    for (const name of seedDepartments) ensureDepartment(state, name);
    state.settings.departmentVersion = seeded.settings.departmentVersion;
    changed = true;
  }
  if (!Array.isArray(state.teams) || !state.teams.length) {
    state.teams = seeded.teams;
    changed = true;
  }
  if (!Array.isArray(state.fixtures) || !state.fixtures.length || !state.fixtures[0].homeTeam || state.settings.fixtureVersion !== seeded.settings.fixtureVersion) {
    state.fixtures = seeded.fixtures;
    state.settings.fixtureSource = seeded.settings.fixtureSource;
    state.settings.fixtureVersion = seeded.settings.fixtureVersion;
    changed = true;
  }
  if (!Array.isArray(state.participants)) {
    state.participants = [];
    changed = true;
  }
  if (!Array.isArray(state.predictions)) {
    state.predictions = [];
    changed = true;
  }
  if (!Array.isArray(state.sessions)) {
    state.sessions = [];
    changed = true;
  }
  if (!Array.isArray(state.audit)) {
    state.audit = [];
    changed = true;
  }

  for (const department of state.departments) {
    if (!department.normalizedName) {
      department.normalizedName = safeSlug(department.name);
      changed = true;
    }
  }

  for (const participant of state.participants) {
    if (!participant.publicCode) {
      participant.publicCode = randomBase32(6);
      changed = true;
    }
    if (!participant.avatar) {
      participant.avatar = initials(participant.displayName);
      changed = true;
    }
    if (!Object.hasOwn(participant, "accountCodeHash")) {
      participant.accountCodeHash = null;
      participant.codeResetRequired = true;
      delete participant.editTokenHash;
      delete participant.champion;
      changed = true;
    }
  }

  return { state, changed };
}

function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || "";
}

function fixtureSyncDisabled() {
  return process.env.FIXTURE_SYNC_DISABLED === "1";
}

function fixtureSyncIntervalMs() {
  return Number(process.env.FIXTURE_SYNC_INTERVAL_MS || 30 * 60 * 1000);
}

function usePostgres() {
  return Boolean(databaseUrl());
}

function requireProductionConfig() {
  if (process.env.VERCEL !== "1") return null;
  if (!databaseUrl()) return "DATABASE_URL is required on Vercel. Connect Neon before deploying.";
  if (!process.env.ADMIN_PASSWORD) return "ADMIN_PASSWORD is required on Vercel.";
  if (!process.env.CRON_SECRET) return "CRON_SECRET is required on Vercel so fixture sync is not public.";
  return null;
}

function runtimeConfigStatus() {
  const runningOnVercel = process.env.VERCEL === "1";
  const syncDisabled = fixtureSyncDisabled();
  const checks = [
    {
      name: "database",
      ok: !runningOnVercel || Boolean(databaseUrl()),
      detail: usePostgres() ? "postgres" : "local-json",
    },
    {
      name: "admin-password",
      ok: !runningOnVercel || Boolean(process.env.ADMIN_PASSWORD),
    },
    {
      name: "cron-secret",
      ok: !runningOnVercel || Boolean(process.env.CRON_SECRET),
    },
    {
      name: "live-source",
      ok: true,
      detail: syncDisabled ? "disabled" : "espn-no-key",
    },
  ];
  return {
    ok: checks.every((check) => check.ok),
    environment: runningOnVercel ? "vercel" : "local",
    storage: usePostgres() ? "postgres" : "local-json",
    fixtureProvider: "espn",
    fixtureSyncDisabled: syncDisabled,
    checks,
  };
}

async function sqlClient() {
  if (!sqlClientPromise) {
    sqlClientPromise = import("@neondatabase/serverless").then(({ neon }) => neon(databaseUrl()));
  }
  return sqlClientPromise;
}

async function ensurePostgresState(sql) {
  if (postgresReady) return;
  await sql`CREATE TABLE IF NOT EXISTS app_state (
    id text PRIMARY KEY,
    state jsonb NOT NULL,
    version integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE app_state ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0`;
  const rows = await sql`SELECT state FROM app_state WHERE id = ${STATE_ROW_ID}`;
  if (!rows.length) {
    await sql`INSERT INTO app_state (id, state, version, updated_at)
      VALUES (${STATE_ROW_ID}, ${JSON.stringify(seedState())}::jsonb, 0, now())
      ON CONFLICT (id) DO NOTHING`;
  } else {
    const migrated = migrateState(rows[0].state);
    if (migrated.changed) {
      await sql`UPDATE app_state
        SET state = ${JSON.stringify(migrated.state)}::jsonb, version = version + 1, updated_at = now()
        WHERE id = ${STATE_ROW_ID}`;
    }
  }
  postgresReady = true;
}

function stateVersion(state) {
  return Number(state?.settings?.stateVersion || 0);
}

function attachStateVersion(state, version) {
  Object.defineProperty(state, "__stateVersion", {
    value: Number(version || 0),
    writable: true,
    configurable: true,
  });
  return state;
}

function stateConflictError() {
  const error = new Error("Someone saved changes at the same time. Refresh and try again.");
  error.status = 409;
  return error;
}

function readJsonState() {
  ensureData();
  const state = migrateState(JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))).state;
  return attachStateVersion(state, stateVersion(state));
}

function writeJsonState(state, expectedVersion) {
  if (expectedVersion !== undefined && fs.existsSync(DATA_FILE)) {
    const current = migrateState(JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))).state;
    if (stateVersion(current) !== expectedVersion) return false;
    state.settings.stateVersion = expectedVersion + 1;
  }
  fs.writeFileSync(DATA_FILE, `${JSON.stringify(state, null, 2)}\n`);
  attachStateVersion(state, stateVersion(state));
  return true;
}

async function readStateRecord() {
  if (!usePostgres()) {
    const state = readJsonState();
    return { state, version: state.__stateVersion };
  }
  const sql = await sqlClient();
  await ensurePostgresState(sql);
  const rows = await sql`SELECT state, version FROM app_state WHERE id = ${STATE_ROW_ID}`;
  if (!rows.length) {
    const state = attachStateVersion(seedState(), 0);
    return { state, version: 0 };
  }
  const migrated = migrateState(rows[0].state);
  const version = Number(rows[0].version || 0);
  attachStateVersion(migrated.state, version);
  if (migrated.changed) await writeState(migrated.state, version);
  return { state: migrated.state, version: migrated.state.__stateVersion };
}

async function readState() {
  return (await readStateRecord()).state;
}

async function writeState(state, expectedVersion = state.__stateVersion) {
  if (!usePostgres()) {
    const ok = writeJsonState(state, expectedVersion);
    if (!ok) throw stateConflictError();
    return true;
  }
  const sql = await sqlClient();
  await ensurePostgresState(sql);
  if (expectedVersion === undefined) {
    await sql`INSERT INTO app_state (id, state, updated_at)
      VALUES (${STATE_ROW_ID}, ${JSON.stringify(state)}::jsonb, now())
      ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`;
    return true;
  }
  state.settings.stateVersion = Number(expectedVersion) + 1;
  const rows = await sql`UPDATE app_state
    SET state = ${JSON.stringify(state)}::jsonb, version = version + 1, updated_at = now()
    WHERE id = ${STATE_ROW_ID} AND version = ${Number(expectedVersion)}
    RETURNING version`;
  if (!rows.length) throw stateConflictError();
  attachStateVersion(state, Number(rows[0].version || state.settings.stateVersion));
  return true;
}

async function mutateState(mutator, attempts = 3) {
  let lastConflict = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const state = await readState();
    const result = await mutator(state);
    if (result?.write === false) return { state, result };
    try {
      await writeState(state);
      return { state, result: result || {} };
    } catch (error) {
      if (error.status !== 409) throw error;
      lastConflict = error;
    }
  }
  throw lastConflict || stateConflictError();
}

function initials(name) {
  const parts = normalizeName(name).split(" ").filter(Boolean);
  const value = parts.length > 1 ? `${parts[0][0]}${parts.at(-1)[0]}` : normalizeName(name).slice(0, 2);
  return (value || "MP").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "MP";
}

function parseCookies(req) {
  const pairs = String(req.headers.cookie || "").split(";").map((part) => part.trim()).filter(Boolean);
  const cookies = {};
  for (const pair of pairs) {
    const index = pair.indexOf("=");
    if (index > -1) cookies[pair.slice(0, index)] = decodeURIComponent(pair.slice(index + 1));
  }
  return cookies;
}

function cookieHeader(req, token) {
  const maxAge = token ? SESSION_DAYS * 24 * 60 * 60 : 0;
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const secure = process.env.SECURE_COOKIES === "1" || forwardedProto === "https";
  return [
    `${SESSION_COOKIE}=${token ? encodeURIComponent(token) : ""}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    secure ? "Secure" : "",
  ].filter(Boolean).join("; ");
}

function pruneSessions(state) {
  const now = Date.now();
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
  return state.sessions.length !== before;
}

function sessionFromRequest(req, state) {
  pruneSessions(state);
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hash(token);
  const session = state.sessions.find((item) => item.tokenHash === tokenHash);
  if (!session) return null;
  const participant = state.participants.find((item) => item.id === session.participantId && !item.removedAt);
  if (!participant) return null;
  return { session, participant };
}

function createSession(state, participantId) {
  const token = randomToken(32);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const session = {
    tokenHash: hash(token),
    participantId,
    csrfToken: randomToken(24),
    createdAt,
    expiresAt,
  };
  state.sessions.push(session);
  return { token, session };
}

function removeParticipantSessions(state, participantId) {
  state.sessions = state.sessions.filter((session) => session.participantId !== participantId);
}

function publicParticipant(participant) {
  return {
    id: participant.id,
    displayName: participant.displayName,
    departmentName: participant.departmentName,
    avatar: participant.avatar,
  };
}

function isGroupStage(stage) {
  return String(stage || "").toLowerCase().includes("group");
}

function fixtureLabel(fixture) {
  return `${fixture.homeTeam} vs ${fixture.awayTeam}`;
}

function lockAt(fixture, settings) {
  return new Date(new Date(fixture.startsAt).getTime() - Number(settings.lockWindowMinutes || 60) * 60_000).toISOString();
}

function fixtureLocked(fixture, settings) {
  if (fixture.status !== "scheduled") return true;
  return new Date(lockAt(fixture, settings)).getTime() <= Date.now();
}

function publicFixture(fixture, settings) {
  return {
    id: fixture.id,
    label: fixtureLabel(fixture),
    homeTeam: fixture.homeTeam,
    awayTeam: fixture.awayTeam,
    homeCode: teamCode(fixture.homeTeam),
    awayCode: teamCode(fixture.awayTeam),
    startsAt: fixture.startsAt,
    lockAt: lockAt(fixture, settings),
    stage: fixture.stage,
    status: fixture.status,
    winner: fixture.status === "completed" ? fixture.winner : null,
    scoreLabel: scoreLabel(fixture),
    isLocked: fixtureLocked(fixture, settings),
    allowDraw: isGroupStage(fixture.stage),
  };
}

function scoreLabel(fixture) {
  if (fixture.homeScore === undefined || fixture.awayScore === undefined || fixture.homeScore === null || fixture.awayScore === null) {
    return fixture.status === "completed" ? "Result set" : "";
  }
  return `${fixture.homeScore}-${fixture.awayScore}`;
}

function nextFixtures(state) {
  const scheduled = state.fixtures
    .filter((fixture) => fixture.status === "scheduled" && new Date(fixture.startsAt).getTime() > Date.now())
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const firstStage = scheduled[0]?.stage || "";
  const limit = isGroupStage(firstStage) ? 10 : 5;
  return scheduled.slice(0, limit).map((fixture) => publicFixture(fixture, state.settings));
}

function activeParticipants(state) {
  return state.participants.filter((participant) => !participant.removedAt);
}

function predictionPoints(fixture, prediction) {
  if (!fixture || !prediction || fixture.status !== "completed" || !fixture.winner) return 0;
  return prediction.pick === fixture.winner ? 3 : 0;
}

function predictionCorrect(fixture, prediction) {
  return predictionPoints(fixture, prediction) > 0;
}

function participantScore(participant, state) {
  const predictions = state.predictions.filter((prediction) => prediction.participantId === participant.id);
  let totalPoints = 0;
  let correctPicks = 0;
  let completedPicks = 0;
  for (const prediction of predictions) {
    const fixture = state.fixtures.find((item) => item.id === prediction.fixtureId);
    if (!fixture || fixture.status !== "completed") continue;
    completedPicks += 1;
    totalPoints += predictionPoints(fixture, prediction);
    if (predictionCorrect(fixture, prediction)) correctPicks += 1;
  }
  return {
    totalPoints,
    correctPicks,
    completedPicks,
    picksSubmitted: predictions.length,
  };
}

function individualStandings(state) {
  return activeParticipants(state)
    .map((participant) => ({
      ...publicParticipant(participant),
      ...participantScore(participant, state),
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || b.correctPicks - a.correctPicks || b.picksSubmitted - a.picksSubmitted || a.displayName.localeCompare(b.displayName));
}

function departmentStandings(state) {
  const groups = new Map();
  for (const participant of activeParticipants(state)) {
    const score = participantScore(participant, state);
    const current = groups.get(participant.departmentName) || {
      department: participant.departmentName,
      entries: 0,
      totalPoints: 0,
      correctPicks: 0,
      picksSubmitted: 0,
    };
    current.entries += 1;
    current.totalPoints += score.totalPoints;
    current.correctPicks += score.correctPicks;
    current.picksSubmitted += score.picksSubmitted;
    groups.set(participant.departmentName, current);
  }
  return [...groups.values()]
    .map((item) => ({ ...item, averagePoints: item.entries ? Number((item.totalPoints / item.entries).toFixed(1)) : 0 }))
    .sort((a, b) => b.averagePoints - a.averagePoints || b.totalPoints - a.totalPoints || b.correctPicks - a.correctPicks || a.department.localeCompare(b.department));
}

function predictionSummary(state) {
  const rows = new Map();
  for (const fixture of state.fixtures) {
    rows.set(fixture.id, { fixtureId: fixture.id, home: 0, draw: 0, away: 0 });
  }
  for (const prediction of state.predictions) {
    const fixture = state.fixtures.find((item) => item.id === prediction.fixtureId);
    if (!fixture || !fixtureLocked(fixture, state.settings)) continue;
    const row = rows.get(prediction.fixtureId);
    if (row && Object.hasOwn(row, prediction.pick)) row[prediction.pick] += 1;
  }
  return [...rows.values()];
}

function predictionsForParticipant(state, participantId) {
  return Object.fromEntries(
    state.predictions
      .filter((prediction) => prediction.participantId === participantId)
      .map((prediction) => [
        prediction.fixtureId,
        {
          pick: prediction.pick,
          updatedAt: prediction.updatedAt,
        },
      ])
  );
}

function stateResponse(state, req) {
  const auth = req ? sessionFromRequest(req, state) : null;
  const settings = {
    title: state.settings.title,
    phase: state.settings.phase,
    lockWindowMinutes: state.settings.lockWindowMinutes,
    disclaimerVersion: state.settings.disclaimerVersion,
    organizerContact: state.settings.organizerContact,
    sourceSnapshot: state.settings.sourceSnapshot,
    fixtureSource: state.settings.fixtureSource,
    fixtureProvider: state.settings.fixtureProvider,
    lastFixtureSyncAt: state.settings.lastFixtureSyncAt,
    lastFixtureSyncStatus: state.settings.lastFixtureSyncStatus,
  };
  return {
    settings,
    me: auth ? publicParticipant(auth.participant) : null,
    csrfToken: auth ? auth.session.csrfToken : null,
    departments: state.departments.filter((department) => department.approved),
    teams: state.teams,
    fixtures: state.fixtures.map((fixture) => publicFixture(fixture, state.settings)),
    nextFixtures: nextFixtures(state),
    myPredictions: auth ? predictionsForParticipant(state, auth.participant.id) : {},
    predictionSummary: predictionSummary(state),
    individualStandings: individualStandings(state),
    departmentStandings: departmentStandings(state),
    stats: {
      accounts: activeParticipants(state).length,
      predictions: state.predictions.length,
      completedFixtures: state.fixtures.filter((fixture) => fixture.status === "completed").length,
      openFixtures: nextFixtures(state).length,
    },
  };
}

function validateProfile(body) {
  const displayName = normalizeName(body.displayName);
  const departmentName = normalizeName(body.departmentName);
  const errors = [];
  if (displayName.length < 2 || displayName.length > 40) errors.push("Use a name between 2 and 40 characters.");
  if (/https?:|www\.|@/.test(displayName.toLowerCase())) errors.push("Use a normal display name, not a link or email.");
  if (departmentName.length < 2 || departmentName.length > 40) errors.push("Choose or add a department.");
  if (/https?:|www\.|@/.test(departmentName.toLowerCase())) errors.push("Department names cannot include links or email.");
  return errors;
}

function ensureDepartment(state, departmentName) {
  const normalizedName = safeSlug(departmentName);
  let department = state.departments.find((item) => item.normalizedName === normalizedName);
  if (!department) {
    department = {
      id: `dept-${randomToken(5)}`,
      name: departmentName,
      normalizedName,
      approved: true,
      createdAt: nowIso(),
    };
    state.departments.push(department);
  }
  return department;
}

function createParticipant(state, body) {
  const createdAt = nowIso();
  const displayName = normalizeName(body.displayName);
  const departmentName = normalizeName(body.departmentName);
  const accountCode = generateAccountCode();
  ensureDepartment(state, departmentName);
  const participant = {
    id: `participant-${randomToken(8)}`,
    publicCode: randomBase32(6),
    displayName,
    departmentName,
    avatar: initials(displayName),
    accountCodeHash: hashAccountCode(accountCode),
    codeResetRequired: false,
    createdAt,
    updatedAt: createdAt,
  };
  state.participants.push(participant);
  state.audit.push({ at: createdAt, action: "account.create", participantId: participant.id });
  return { participant, accountCode };
}

function findParticipantByCode(state, accountCode) {
  return activeParticipants(state).find((participant) => verifyAccountCode(accountCode, participant.accountCodeHash));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, responseHeaders({ "Content-Type": MIME[".json"], ...headers }, { noStore: true }));
  res.end(`${JSON.stringify(value)}\n`);
}

function sendText(res, status, value, contentType = "text/plain; charset=utf-8", headers = {}) {
  res.writeHead(status, responseHeaders({ "Content-Type": contentType, ...headers }));
  res.end(value);
}

function responseHeaders(headers = {}, options = {}) {
  const base = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
  if (options.noStore) base["Cache-Control"] = "no-store";
  return { ...base, ...headers };
}

function clientAddress(req) {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "local").split(",")[0].trim();
}

function throttle(req, scope, limit, windowMs) {
  const key = `${scope}:${clientAddress(req)}`;
  const now = Date.now();
  const attempts = (throttles.get(key) || []).filter((time) => now - time < windowMs);
  attempts.push(now);
  throttles.set(key, attempts);
  return attempts.length <= limit;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const expected = `${proto}://${req.headers.host || "localhost"}`;
  return origin === expected;
}

function requireAdmin(req, res) {
  if (!timingSafeHashString(req.headers["x-admin-key"] || "", ADMIN_KEY)) {
    sendJson(res, 401, { error: "Admin key required." });
    return false;
  }
  return true;
}

function requireCron(req, res) {
  const secret = process.env.CRON_SECRET || "";
  const provided = String(req.headers.authorization || "");
  const expected = `Bearer ${secret}`;
  if (!secret || !timingSafeHashString(provided, expected)) {
    sendJson(res, 401, { error: "Cron secret required." });
    return false;
  }
  return true;
}

function requireSession(req, res, state) {
  const auth = sessionFromRequest(req, state);
  if (!auth) {
    sendJson(res, 401, { error: "Log in with your account code first." }, { "Set-Cookie": cookieHeader(req, "") });
    return null;
  }
  return auth;
}

function requireCsrf(req, res, session) {
  if (!csrfValid(req, session)) {
    sendJson(res, 403, { error: "Security token missing. Refresh and try again." });
    return false;
  }
  return true;
}

function csrfValid(req, session) {
  const provided = req.headers["x-csrf-token"] || "";
  return timingSafeString(provided, session.csrfToken);
}

function validPickForFixture(fixture, pick) {
  if (pick === "home" || pick === "away") return true;
  return pick === "draw" && isGroupStage(fixture.stage);
}

function upsertPrediction(state, participantId, body) {
  const fixture = state.fixtures.find((item) => item.id === body.fixtureId);
  if (!fixture) return { error: "Match not found." };
  if (fixture.status !== "scheduled") return { error: "This match already has a result." };
  if (fixtureLocked(fixture, state.settings)) return { error: "Prediction locked for this match." };
  const pick = String(body.pick || "");
  if (!validPickForFixture(fixture, pick)) return { error: "Choose a valid result for this match." };

  const updatedAt = nowIso();
  let prediction = state.predictions.find((item) => item.participantId === participantId && item.fixtureId === fixture.id);
  if (!prediction) {
    prediction = {
      id: `prediction-${randomToken(8)}`,
      participantId,
      fixtureId: fixture.id,
      pick,
      createdAt: updatedAt,
      updatedAt,
    };
    state.predictions.push(prediction);
  } else {
    prediction.pick = pick;
    prediction.updatedAt = updatedAt;
  }
  state.audit.push({ at: updatedAt, action: "prediction.save", participantId, fixtureId: fixture.id });
  return { prediction };
}

function csvEscape(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function exportCsv(state) {
  const headers = [
    "public_code",
    "display_name",
    "department",
    "fixture",
    "stage",
    "pick",
    "result",
    "points",
    "prediction_updated_at",
  ];
  const rows = [];
  for (const participant of activeParticipants(state)) {
    const participantPredictions = state.predictions.filter((prediction) => prediction.participantId === participant.id);
    if (!participantPredictions.length) {
      rows.push([participant.publicCode, participant.displayName, participant.departmentName, "", "", "", "", "", ""]);
      continue;
    }
    for (const prediction of participantPredictions) {
      const fixture = state.fixtures.find((item) => item.id === prediction.fixtureId);
      rows.push([
        participant.publicCode,
        participant.displayName,
        participant.departmentName,
        fixture ? fixtureLabel(fixture) : prediction.fixtureId,
        fixture?.stage || "",
        prediction.pick,
        fixture?.winner || "",
        fixture ? predictionPoints(fixture, prediction) : 0,
        prediction.updatedAt,
      ]);
    }
  }
  return [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n") + "\n";
}

function updateFixtureFromBody(fixture, body) {
  if (body.homeTeam !== undefined) fixture.homeTeam = normalizeName(body.homeTeam).slice(0, 60);
  if (body.awayTeam !== undefined) fixture.awayTeam = normalizeName(body.awayTeam).slice(0, 60);
  if (body.stage && allowedFixtureStages.includes(body.stage)) fixture.stage = body.stage;
  if (body.startsAt) fixture.startsAt = new Date(body.startsAt).toISOString();
  if (["scheduled", "completed"].includes(body.status)) fixture.status = body.status;
  if (["home", "away", "draw", ""].includes(body.winner ?? "")) fixture.winner = body.winner || null;
  if (body.homeScore !== undefined) fixture.homeScore = body.homeScore === "" ? null : Number(body.homeScore);
  if (body.awayScore !== undefined) fixture.awayScore = body.awayScore === "" ? null : Number(body.awayScore);
  if (fixture.status === "completed" && !fixture.winner) {
    if (Number.isFinite(fixture.homeScore) && Number.isFinite(fixture.awayScore)) {
      fixture.winner = fixture.homeScore > fixture.awayScore ? "home" : fixture.awayScore > fixture.homeScore ? "away" : "draw";
    }
  }
  if (fixture.winner === "draw" && !isGroupStage(fixture.stage)) fixture.winner = null;
}

function validateFixtureBody(body, creating = false) {
  const errors = [];
  const homeTeam = normalizeName(body.homeTeam);
  const awayTeam = normalizeName(body.awayTeam);
  if (creating || body.homeTeam !== undefined) {
    if (homeTeam.length < 2 || homeTeam.length > 60) errors.push("Home team must be 2 to 60 characters.");
  }
  if (creating || body.awayTeam !== undefined) {
    if (awayTeam.length < 2 || awayTeam.length > 60) errors.push("Away team must be 2 to 60 characters.");
  }
  if (creating || body.stage !== undefined) {
    if (!allowedFixtureStages.includes(body.stage)) errors.push("Choose a valid stage.");
  }
  if (creating || body.startsAt !== undefined) {
    const startsAt = new Date(body.startsAt);
    if (!body.startsAt || Number.isNaN(startsAt.getTime())) errors.push("Choose a valid kickoff time.");
  }
  if (homeTeam && awayTeam && safeSlug(homeTeam) === safeSlug(awayTeam)) errors.push("Home and away teams must be different.");
  return errors;
}

function createFixture(state, body) {
  const fixture = {
    id: `match-${randomToken(6)}`,
    homeTeam: "",
    awayTeam: "",
    startsAt: nowIso(),
    stage: "group_a",
    status: "scheduled",
  };
  updateFixtureFromBody(fixture, { ...body, status: "scheduled", winner: "" });
  state.fixtures.push(fixture);
  state.fixtures.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  return fixture;
}

function addDays(date, days) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

function dateParam(date) {
  return date.replace(/-/g, "");
}

function tournamentDates() {
  const dates = [];
  let current = TOURNAMENT_START;
  while (current <= TOURNAMENT_END) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

function fixtureSyncKey(fixture) {
  return [
    new Date(fixture.startsAt).toISOString().slice(0, 10),
    safeSlug(fixture.homeTeam),
    safeSlug(fixture.awayTeam),
  ].join(":");
}

function stageFromText(...values) {
  const text = values.filter(Boolean).join(" ").toLowerCase();
  const group = text.match(/group\s+([a-l])/i);
  if (group) return `group_${group[1].toLowerCase()}`;
  if (text.includes("group")) return "group";
  if (text.includes("round of 32")) return "round_of_32";
  if (text.includes("round of 16")) return "round_of_16";
  if (text.includes("quarter")) return "quarterfinal";
  if (text.includes("semi")) return "semifinal";
  if (text.includes("final")) return "final";
  return "group";
}

function externalStage(event) {
  return stageFromText(
    event.season?.slug,
    event.season?.type?.name,
    event.group?.name,
    event.group?.shortName,
    event.competitions?.[0]?.notes?.map((note) => note.headline || note.type || "").join(" "),
    event.name
  );
}

function competitorName(competitor) {
  return normalizeName(
    competitor?.team?.displayName ||
    competitor?.team?.name ||
    competitor?.team?.shortDisplayName ||
    competitor?.displayName ||
    ""
  );
}

function resolvedCompetitorName(name) {
  const text = normalizeName(name);
  if (!text) return false;
  if (/^(tbd|tba)$/i.test(text)) return false;
  if (/to be (determined|announced)/i.test(text)) return false;
  if (/^(winner|loser|runner[- ]?up)\b/i.test(text)) return false;
  if (/\b(winner|loser|runner[- ]?up)$/i.test(text)) return false;
  if (/^(1st|2nd|3rd)\s+(group|place)\b/i.test(text)) return false;
  return true;
}

function normalizeEspnEvent(event) {
  const competition = event.competitions?.[0] || {};
  const competitors = Array.isArray(competition.competitors) ? competition.competitors : [];
  const home = competitors.find((item) => item.homeAway === "home") || competitors[0];
  const away = competitors.find((item) => item.homeAway === "away") || competitors[1];
  const homeTeam = competitorName(home);
  const awayTeam = competitorName(away);
  const kickoff = new Date(event.date || competition.date || "");
  if (!event.id || !resolvedCompetitorName(homeTeam) || !resolvedCompetitorName(awayTeam) || safeSlug(homeTeam) === safeSlug(awayTeam) || Number.isNaN(kickoff.getTime())) {
    return null;
  }
  const startsAt = kickoff.toISOString();

  const homeScore = home?.score === undefined || home?.score === "" ? null : Number(home.score);
  const awayScore = away?.score === undefined || away?.score === "" ? null : Number(away.score);
  const statusType = competition.status?.type || event.status?.type || {};
  const completed = Boolean(statusType.completed || statusType.state === "post");
  let winner = null;
  if (completed) {
    if (home?.winner) winner = "home";
    else if (away?.winner) winner = "away";
    else if (Number.isFinite(homeScore) && Number.isFinite(awayScore)) {
      winner = homeScore > awayScore ? "home" : awayScore > homeScore ? "away" : "draw";
    }
  }

  return {
    id: `espn-${event.id}`,
    externalId: String(event.id),
    source: "espn",
    homeTeam,
    awayTeam,
    startsAt,
    stage: externalStage(event),
    status: completed ? "completed" : "scheduled",
    winner,
    homeScore,
    awayScore,
  };
}

async function fetchEspnFixtures() {
  const rangeUrl = `${ESPN_SCOREBOARD_URL}?dates=${dateParam(TOURNAMENT_START)}-${dateParam(TOURNAMENT_END)}&limit=300`;
  try {
    const response = await fetch(rangeUrl, {
      signal: AbortSignal.timeout(10_000),
      headers: { "Accept": "application/json" },
    });
    if (response.ok) {
      const payload = await response.json();
      const fixtures = normalizeEspnPayloads([payload]);
      if (fixtures.length) return fixtures;
    }
  } catch {
    // Fall back to daily requests below.
  }

  const responses = await Promise.all(tournamentDates().map(async (date) => {
    const url = `${ESPN_SCOREBOARD_URL}?dates=${dateParam(date)}&limit=200`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { "Accept": "application/json" },
    });
    if (!response.ok) throw new Error(`ESPN ${response.status} for ${date}`);
    return response.json();
  }));
  return normalizeEspnPayloads(responses);
}

function normalizeEspnPayloads(payloads) {
  const fixtures = [];
  const seen = new Set();
  for (const payload of payloads) {
    for (const event of payload.events || []) {
      const fixture = normalizeEspnEvent(event);
      if (!fixture || seen.has(fixture.externalId)) continue;
      seen.add(fixture.externalId);
      fixtures.push(fixture);
    }
  }
  return fixtures.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
}

function syncFixturePreview(fixture) {
  return {
    id: fixture.id,
    externalId: fixture.externalId || null,
    source: fixture.source || "local",
    homeTeam: fixture.homeTeam,
    awayTeam: fixture.awayTeam,
    startsAt: fixture.startsAt,
    stage: fixture.stage,
    status: fixture.status,
    winner: fixture.winner || null,
  };
}

async function fetchLiveFixtures() {
  try {
    return {
      provider: "espn",
      source: "ESPN public scoreboard API",
      fixtures: await fetchEspnFixtures(),
    };
  } catch (error) {
    throw new Error(error.message);
  }
}

function fixtureExternalKey(fixture) {
  if (!fixture?.externalId) return "";
  return `${fixture.source || "unknown"}:${fixture.externalId}`;
}

function applyExternalFixtures(state, externalFixtures) {
  if (!externalFixtures.length) return false;
  if (!state.predictions.length && externalFixtures.length >= 50) {
    state.fixtures = externalFixtures;
    return true;
  }

  let changed = false;
  const byExternal = new Map(state.fixtures.filter((fixture) => fixture.externalId).map((fixture) => [fixtureExternalKey(fixture), fixture]));
  const byKey = new Map(state.fixtures.map((fixture) => [fixtureSyncKey(fixture), fixture]));
  for (const external of externalFixtures) {
    const current = byExternal.get(fixtureExternalKey(external)) || byKey.get(fixtureSyncKey(external));
    if (current) {
      Object.assign(current, external, { id: current.id });
      changed = true;
    } else {
      state.fixtures.push(external);
      changed = true;
    }
  }
  if (changed) state.fixtures.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  return changed;
}

async function maybeSyncFixtures(state, force = false) {
  if (fixtureSyncDisabled()) {
    return { attempted: false, writeNeeded: false, ok: true, skipped: "disabled" };
  }
  const last = state.settings.lastFixtureSyncAt ? new Date(state.settings.lastFixtureSyncAt).getTime() : 0;
  if (!force && last && Date.now() - last < fixtureSyncIntervalMs()) {
    return { attempted: false, writeNeeded: false, ok: true, skipped: "recent" };
  }
  try {
    const live = await fetchLiveFixtures();
    const changed = applyExternalFixtures(state, live.fixtures);
    state.settings.fixtureProvider = live.provider;
    state.settings.fixtureSource = live.source;
    state.settings.lastFixtureSyncAt = nowIso();
    state.settings.lastFixtureSyncStatus = `Synced ${live.fixtures.length} fixtures from ${live.provider}.`;
    state.audit.push({ at: state.settings.lastFixtureSyncAt, action: "fixture.sync", provider: live.provider, count: live.fixtures.length });
    return {
      attempted: true,
      writeNeeded: true,
      ok: true,
      changed,
      provider: live.provider,
      source: live.source,
      count: live.fixtures.length,
      firstFixtures: live.fixtures.slice(0, 5).map(syncFixturePreview),
    };
  } catch (error) {
    state.settings.lastFixtureSyncAt = nowIso();
    state.settings.lastFixtureSyncStatus = `API sync failed; using saved fixtures. ${error.message}`;
    state.audit.push({ at: state.settings.lastFixtureSyncAt, action: "fixture.sync_failed" });
    return {
      attempted: true,
      writeNeeded: true,
      ok: false,
      error: error.message,
    };
  }
}

async function syncFixturesAndPersist(force = false) {
  let lastConflict = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const state = await readState();
    const sync = await maybeSyncFixtures(state, force);
    if (!sync.writeNeeded) return { state, sync };
    try {
      await writeState(state);
      return { state, sync };
    } catch (error) {
      if (error.status !== 409) throw error;
      lastConflict = error;
    }
  }
  throw lastConflict || stateConflictError();
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/health") {
    const config = runtimeConfigStatus();
    if (!config.ok) return sendJson(res, 500, { ok: false, config });
    try {
      const state = await readState();
      return sendJson(res, 200, {
        ok: true,
        config,
        checks: [
          ...config.checks,
          {
            name: "state-read",
            ok: true,
            detail: config.storage,
          },
        ],
        settings: stateResponse(state).settings,
        stats: {
          fixtures: state.fixtures.length,
          participants: activeParticipants(state).length,
          predictions: state.predictions.length,
          completedFixtures: state.fixtures.filter((fixture) => fixture.status === "completed").length,
        },
      });
    } catch (error) {
      return sendJson(res, 500, {
        ok: false,
        config,
        checks: [
          ...config.checks,
          {
            name: "state-read",
            ok: false,
            detail: error.message,
          },
        ],
        error: `State read failed: ${error.message}`,
      });
    }
  }

  const configError = requireProductionConfig();
  if (configError) return sendJson(res, 500, { error: configError });

  if (["POST", "PUT", "DELETE"].includes(req.method) && !sameOrigin(req)) {
    return sendJson(res, 403, { error: "Cross-origin request blocked." });
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    const state = await readState();
    const response = stateResponse(state, req);
    return sendJson(res, 200, response);
  }

  if (req.method === "POST" && url.pathname === "/api/signup") {
    const body = await parseBody(req);
    if (!throttle(req, "signup", 10, 60_000)) return sendJson(res, 429, { errors: ["Too many account attempts. Wait a minute and try again."] });
    const errors = validateProfile(body);
    if (!body.noticeAccepted) errors.push("Confirm the unofficial game note before creating the account.");
    if (errors.length) return sendJson(res, 400, { errors });
    const { result } = await mutateState((state) => {
      const { participant, accountCode } = createParticipant(state, body);
      const { token, session } = createSession(state, participant.id);
      return {
        status: 201,
        body: {
          me: publicParticipant(participant),
          csrfToken: session.csrfToken,
          accountCode,
        },
        headers: { "Set-Cookie": cookieHeader(req, token) },
      };
    });
    return sendJson(res, result.status, result.body, result.headers);
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    const body = await parseBody(req);
    if (!throttle(req, "login", 15, 60_000)) return sendJson(res, 429, { error: "Too many login attempts. Wait a minute and try again." });
    const { result } = await mutateState((state) => {
      const participant = findParticipantByCode(state, body.accountCode);
      if (!participant) return { write: false, status: 401, body: { error: "Account code not found." } };
      const { token, session } = createSession(state, participant.id);
      participant.updatedAt = nowIso();
      state.audit.push({ at: participant.updatedAt, action: "account.login", participantId: participant.id });
      return {
        status: 200,
        body: {
          me: publicParticipant(participant),
          csrfToken: session.csrfToken,
        },
        headers: { "Set-Cookie": cookieHeader(req, token) },
      };
    });
    return sendJson(res, result.status, result.body, result.headers);
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    const { result } = await mutateState((state) => {
      const auth = sessionFromRequest(req, state);
      if (!auth) {
        return {
          write: false,
          status: 200,
          body: { ok: true },
          headers: { "Set-Cookie": cookieHeader(req, "") },
        };
      }
      if (!csrfValid(req, auth.session)) {
        return { write: false, status: 403, body: { error: "Security token missing. Refresh and try again." } };
      }
      state.sessions = state.sessions.filter((session) => session.tokenHash !== auth.session.tokenHash);
      state.audit.push({ at: nowIso(), action: "account.logout", participantId: auth.participant.id });
      return {
        status: 200,
        body: { ok: true },
        headers: { "Set-Cookie": cookieHeader(req, "") },
      };
    });
    return sendJson(res, result.status, result.body, result.headers);
  }

  if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/cron/sync") {
    if (!requireCron(req, res)) return;
    const { state, sync } = await syncFixturesAndPersist(true);
    return sendJson(res, sync.ok ? 200 : 502, {
      ok: sync.ok,
      sync,
      settings: stateResponse(state).settings,
    });
  }

  if (req.method === "POST" && url.pathname === "/api/predictions") {
    if (!throttle(req, "prediction", 120, 60_000)) return sendJson(res, 429, { error: "Too many prediction saves. Wait a minute and try again." });
    const body = await parseBody(req);
    const { state, result } = await mutateState((currentState) => {
      const auth = sessionFromRequest(req, currentState);
      if (!auth) {
        return {
          write: false,
          status: 401,
          body: { error: "Log in with your account code first." },
          headers: { "Set-Cookie": cookieHeader(req, "") },
        };
      }
      if (!csrfValid(req, auth.session)) {
        return { write: false, status: 403, body: { error: "Security token missing. Refresh and try again." } };
      }
      const save = upsertPrediction(currentState, auth.participant.id, body);
      if (save.error) return { write: false, status: 400, body: { error: save.error } };
      return { status: 200 };
    });
    if (result.status !== 200) return sendJson(res, result.status, result.body, result.headers);
    return sendJson(res, 200, stateResponse(state, req));
  }

  if (url.pathname.startsWith("/api/admin/")) {
    if (!throttle(req, "admin", 60, 60_000)) return sendJson(res, 429, { error: "Too many organizer attempts. Wait a minute and try again." });
    if (!requireAdmin(req, res)) return;

    if (req.method === "GET" && url.pathname === "/api/admin/state") {
      const synced = await syncFixturesAndPersist(false);
      return sendJson(res, 200, {
        ...stateResponse(synced.state, req),
        participants: activeParticipants(synced.state).map((participant) => ({
          ...publicParticipant(participant),
          codeResetRequired: Boolean(participant.codeResetRequired),
        })),
        predictions: synced.state.predictions,
        audit: synced.state.audit.slice(-100),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/admin/sync") {
      const { state: syncedState, sync } = await syncFixturesAndPersist(true);
      return sendJson(res, sync.ok ? 200 : 502, {
        ...stateResponse(syncedState, req),
        sync,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/admin/export") {
      const state = await readState();
      res.writeHead(200, responseHeaders({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=match-picks-export.csv",
      }, { noStore: true }));
      return res.end(exportCsv(state));
    }

    if (req.method === "POST" && url.pathname === "/api/admin/settings") {
      const body = await parseBody(req);
      const { state } = await mutateState((currentState) => {
        if (body.phase && ["group", "knockout", "final", "closed"].includes(body.phase)) currentState.settings.phase = body.phase;
        if (body.lockWindowMinutes) currentState.settings.lockWindowMinutes = Math.min(240, Math.max(15, Number(body.lockWindowMinutes)));
        if (body.organizerContact) currentState.settings.organizerContact = normalizeName(body.organizerContact).slice(0, 80);
        currentState.audit.push({ at: nowIso(), action: "settings.update" });
        return { status: 200 };
      });
      return sendJson(res, 200, stateResponse(state, req));
    }

    if (req.method === "POST" && url.pathname === "/api/admin/fixture") {
      const body = await parseBody(req);
      const creating = !body.fixtureId;
      const errors = validateFixtureBody(body, creating);
      if (errors.length) return sendJson(res, 400, { errors });
      const { state, result } = await mutateState((currentState) => {
        const fixture = creating ? createFixture(currentState, body) : currentState.fixtures.find((item) => item.id === body.fixtureId);
        if (!fixture) return { write: false, status: 404, body: { error: "Match not found." } };
        if (!creating) updateFixtureFromBody(fixture, body);
        if (fixture.status === "completed" && !fixture.winner) return { write: false, status: 400, body: { error: "Choose a result before completing this match." } };
        currentState.fixtures.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
        currentState.audit.push({ at: nowIso(), action: creating ? "fixture.create" : "fixture.update", fixtureId: fixture.id });
        return { status: 200 };
      });
      if (result.status !== 200) return sendJson(res, result.status, result.body);
      return sendJson(res, 200, stateResponse(state, req));
    }

    if (req.method === "POST" && url.pathname === "/api/admin/reset-code") {
      const body = await parseBody(req);
      const { result } = await mutateState((currentState) => {
        const participant = currentState.participants.find((item) => item.id === body.id && !item.removedAt);
        if (!participant) return { write: false, status: 404, body: { error: "Account not found." } };
        const accountCode = generateAccountCode();
        participant.accountCodeHash = hashAccountCode(accountCode);
        participant.codeResetRequired = false;
        participant.updatedAt = nowIso();
        removeParticipantSessions(currentState, participant.id);
        currentState.audit.push({ at: participant.updatedAt, action: "account.reset_code", participantId: participant.id });
        return { status: 200, body: { accountCode } };
      });
      return sendJson(res, result.status, result.body);
    }

    if (req.method === "POST" && url.pathname === "/api/admin/remove") {
      const body = await parseBody(req);
      const { state, result } = await mutateState((currentState) => {
        const participant = currentState.participants.find((item) => item.id === body.id);
        if (!participant) return { write: false, status: 404, body: { error: "Account not found." } };
        const removedAt = nowIso();
        participant.displayName = "Removed account";
        participant.departmentName = "Removed";
        participant.avatar = "RM";
        participant.publicCode = null;
        participant.accountCodeHash = null;
        participant.codeResetRequired = true;
        participant.removedAt = removedAt;
        participant.updatedAt = removedAt;
        currentState.predictions = currentState.predictions.filter((prediction) => prediction.participantId !== participant.id);
        removeParticipantSessions(currentState, participant.id);
        currentState.audit.push({ at: removedAt, action: "account.remove", participantId: participant.id });
        return { status: 200 };
      });
      if (result.status !== 200) return sendJson(res, result.status, result.body);
      return sendJson(res, 200, stateResponse(state, req));
    }
  }

  sendJson(res, 404, { error: "API route not found." });
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/" || pathname === "/organizer" || pathname === "/admin") pathname = "/index.html";
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT)) return sendText(res, 403, "Forbidden");
  fs.readFile(filePath, (error, content) => {
    if (error) return sendText(res, 404, "Not found");
    sendText(res, 200, content, MIME[path.extname(filePath)] || "application/octet-stream");
  });
}

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    serveStatic(req, res, url);
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message || "Server error" });
  }
}

function createServer() {
  ensureData();
  return http.createServer(handleRequest);
}

if (require.main === module) {
  createServer().listen(PORT, HOST, () => {
    console.log(`Match Picks running at http://${HOST}:${PORT}`);
    if (!process.env.ADMIN_PASSWORD) console.log(`Local admin key: ${ADMIN_KEY}`);
  });
}

module.exports = {
  applyExternalFixtures,
  createServer,
  exportCsv,
  handleRequest,
  hash,
  mutateState,
  normalizeEspnPayloads,
  readState,
  stateResponse,
  writeState,
  DATA_FILE,
  DATA_DIR,
};
