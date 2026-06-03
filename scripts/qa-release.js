const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const artifactDir = path.join(root, "artifacts", "qa");
const startedAt = new Date().toISOString();
const results = [];
const externalGates = [
  "npm run qa:espn in a network-enabled environment and check artifacts/qa/espn-live-report.md.",
  "npm run qa:browser where Chromium can launch.",
  "npm run qa:remote with QA_REMOTE_URL, QA_REMOTE_ADMIN_PASSWORD, and QA_REMOTE_CRON_SECRET after Vercel + Neon deploy.",
];

const releaseSteps = [
  {
    label: "deployment contract",
    command: "npm",
    args: ["run", "qa:deploy"],
  },
  {
    label: "deterministic backend/static QA",
    command: "npm",
    args: ["run", "qa"],
  },
  {
    label: "repeated backend/static QA loop",
    command: "npm",
    args: ["run", "qa:loop"],
    env: {
      QA_SKIP_BROWSER: "1",
      QA_LOOP_MAX: process.env.QA_LOOP_MAX || "3",
    },
  },
];

function runStep(step) {
  console.log(`\nRelease check: ${step.label}`);
  const started = Date.now();
  const result = spawnSync(step.command, step.args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      ...(step.env || {}),
    },
  });
  const record = {
    label: step.label,
    command: [step.command, ...step.args].join(" "),
    ok: result.status === 0,
    status: result.status,
    durationMs: Date.now() - started,
  };
  results.push(record);
  if (result.status !== 0) {
    writeReport(false);
    process.exit(result.status || 1);
  }
}

for (const step of releaseSteps) runStep(step);
writeReport(true);

console.log("\nLocal release checks passed.");
console.log("External gates still required before calling production ready:");
for (const gate of externalGates) console.log(`- ${gate}`);

function writeReport(ok) {
  fs.mkdirSync(artifactDir, { recursive: true });
  const report = {
    ok,
    startedAt,
    finishedAt: new Date().toISOString(),
    localChecks: results,
    externalGates,
  };
  fs.writeFileSync(path.join(artifactDir, "release-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(artifactDir, "release-report.md"), markdownReport(report));
}

function markdownReport(report) {
  const lines = [
    "# Local Release Report",
    "",
    `Status: ${report.ok ? "passed" : "failed"}`,
    `Started: ${report.startedAt}`,
    `Finished: ${report.finishedAt}`,
    "",
    "## Local Checks",
    "",
    ...report.localChecks.map((check) => (
      `- ${check.ok ? "PASS" : "FAIL"} ${check.label}: \`${check.command}\` (${check.durationMs} ms)`
    )),
    "",
    "## External Gates Still Required",
    "",
    ...report.externalGates.map((gate) => `- ${gate}`),
    "",
  ];
  return `${lines.join("\n")}\n`;
}
