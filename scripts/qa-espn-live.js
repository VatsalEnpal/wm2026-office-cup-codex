const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { normalizeEspnPayloads } = require("../server");

const root = path.resolve(__dirname, "..");
const artifactDir = path.join(root, "artifacts", "qa");
const startedAt = new Date().toISOString();
const url = new URL(process.env.ESPN_SCOREBOARD_URL || "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world/scoreboard");
url.searchParams.set("dates", "20260611-20260719");
url.searchParams.set("limit", "300");

const allowedFixtureKeys = [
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
];

const rawPathsChecked = [
  "events[]",
  "events[].id",
  "events[].date",
  "events[].competitions[0].competitors[]",
  "events[].competitions[0].competitors[].homeAway",
  "events[].competitions[0].competitors[].team.displayName/name/shortDisplayName",
  "events[].competitions[0].competitors[].score",
  "events[].competitions[0].competitors[].winner",
  "events[].competitions[0].status.type",
];

const evidence = {
  source: url.toString(),
  auth: "none",
  rawPathsChecked,
  normalizedFields: allowedFixtureKeys,
  httpStatus: null,
  rawEventCount: 0,
  fixtureCount: 0,
  firstFixtures: [],
};

function assertRawEventShape(event) {
  assert.ok(event.id, "Raw ESPN event should have an id.");
  assert.equal(Number.isNaN(new Date(event.date).getTime()), false, "Raw ESPN event should have a parseable event date.");
  assert.equal(Array.isArray(event.competitions), true, "Raw ESPN event should contain competitions.");
  assert.ok(event.competitions.length > 0, "Raw ESPN event should contain at least one competition.");

  const competition = event.competitions[0];
  assert.equal(Array.isArray(competition.competitors), true, "Raw ESPN competition should contain competitors.");
  assert.ok(competition.competitors.length >= 2, "Raw ESPN competition should contain two teams.");
  assert.ok(competition.status?.type, "Raw ESPN competition should contain status.type.");

  const home = competition.competitors.find((competitor) => competitor.homeAway === "home");
  const away = competition.competitors.find((competitor) => competitor.homeAway === "away");
  assert.ok(home, "Raw ESPN competition should identify a home team.");
  assert.ok(away, "Raw ESPN competition should identify an away team.");
  assert.ok(home.team?.displayName || home.team?.name || home.team?.shortDisplayName, "Raw ESPN home team should have a name.");
  assert.ok(away.team?.displayName || away.team?.name || away.team?.shortDisplayName, "Raw ESPN away team should have a name.");
}

function assertNormalizedFixtureContract(fixture) {
  assert.deepEqual(Object.keys(fixture).sort(), allowedFixtureKeys, "Normalized fixture should only keep neutral match/result fields.");
  assert.match(fixture.id, /^espn-/, "Fixture id should be namespaced with espn-.");
  assert.ok(fixture.externalId, "Fixture should keep the ESPN event id.");
  assert.ok(fixture.homeTeam && fixture.awayTeam, "Fixture should have home and away teams.");
  assert.notEqual(fixture.homeTeam, fixture.awayTeam, "Fixture teams should be different.");
  assert.equal(Number.isNaN(new Date(fixture.startsAt).getTime()), false, "Fixture should have a parseable kickoff.");
  assert.match(fixture.stage, /^(group$|group_|round_of_|quarterfinal|semifinal|final)/, "Fixture should have a known stage.");
  assert.match(fixture.status, /^(scheduled|completed)$/, "Fixture should be scheduled or completed.");
  if (fixture.status === "completed") {
    assert.match(fixture.winner, /^(home|away|draw)$/, "Completed fixture should have a winner value.");
    assert.equal(Number.isFinite(fixture.homeScore), true, "Completed fixture should have a numeric home score.");
    assert.equal(Number.isFinite(fixture.awayScore), true, "Completed fixture should have a numeric away score.");
  }
}

async function main() {
  let response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { "Accept": "application/json" },
    });
  } catch (error) {
    throw new Error(`Network unavailable or ESPN endpoint unreachable: ${error.message}`);
  }
  evidence.httpStatus = response.status;
  assert.equal(response.ok, true, `ESPN returned HTTP ${response.status}`);
  const payload = await response.json();
  assert.equal(Array.isArray(payload.events), true, "ESPN payload must contain an events array.");
  assert.ok(payload.events.length > 0, "ESPN payload must contain events.");
  evidence.rawEventCount = payload.events.length;
  for (const event of payload.events) assertRawEventShape(event);

  const fixtures = normalizeEspnPayloads([payload]);
  assert.ok(fixtures.length > 0, "ESPN returned no normalizable World Cup fixtures.");
  assert.ok(fixtures.every((fixture) => fixture.source === "espn"), "Every fixture should use espn source.");
  evidence.fixtureCount = fixtures.length;
  evidence.firstFixtures = fixtures.slice(0, 5).map((fixture) => ({
    id: fixture.id,
    homeTeam: fixture.homeTeam,
    awayTeam: fixture.awayTeam,
    startsAt: fixture.startsAt,
    stage: fixture.stage,
    status: fixture.status,
  }));

  for (const fixture of fixtures) assertNormalizedFixtureContract(fixture);

  const preview = fixtures.slice(0, 5).map((fixture) => `${fixture.homeTeam} vs ${fixture.awayTeam}`).join(" | ");
  writeReport(true);
  console.log(`ESPN live QA passed with ${fixtures.length} normalized fixtures.`);
  console.log(`Source: ${url.toString()}`);
  console.log("Raw paths checked: events[].competitions[0].competitors, status.type, date.");
  console.log("Normalized fields: event id, teams, kickoff, stage, status, scores, winner.");
  console.log(`First fixtures: ${preview}`);
}

function writeReport(ok, error) {
  fs.mkdirSync(artifactDir, { recursive: true });
  const report = {
    ok,
    startedAt,
    finishedAt: new Date().toISOString(),
    ...evidence,
    error: error ? error.message : null,
  };
  fs.writeFileSync(path.join(artifactDir, "espn-live-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(artifactDir, "espn-live-report.md"), markdownReport(report));
}

function markdownReport(report) {
  const lines = [
    "# ESPN Live Fixture Report",
    "",
    `Status: ${report.ok ? "passed" : "failed"}`,
    `Source: ${report.source}`,
    `Auth: ${report.auth}`,
    `Started: ${report.startedAt}`,
    `Finished: ${report.finishedAt}`,
    "",
    "## Counts",
    "",
    `- HTTP status: ${report.httpStatus || "not reached"}`,
    `- Raw events: ${report.rawEventCount}`,
    `- Normalized fixtures: ${report.fixtureCount}`,
    "",
    "## Raw Paths Checked",
    "",
    ...report.rawPathsChecked.map((item) => `- ${item}`),
    "",
    "## Normalized Fields",
    "",
    ...report.normalizedFields.map((item) => `- ${item}`),
    "",
    "## First Fixtures",
    "",
    ...(report.firstFixtures.length
      ? report.firstFixtures.map((fixture) => `- ${fixture.homeTeam} vs ${fixture.awayTeam} (${fixture.startsAt})`)
      : ["- None recorded"]),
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
