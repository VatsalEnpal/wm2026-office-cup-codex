const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const artifactDir = path.join(root, "artifacts", "qa");
const startedAt = new Date().toISOString();
const ignoredSourceDirs = new Set([".git", "artifacts", "data", "node_modules"]);

function sourceFiles() {
  const files = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === ".DS_Store") continue;
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute);
      if (entry.isDirectory()) {
        if (ignoredSourceDirs.has(entry.name)) continue;
        walk(absolute);
      } else {
        files.push(relative);
      }
    }
  };
  walk(root);
  return files.sort();
}

const currentSourceFiles = sourceFiles();

function newestSourceChange(files = currentSourceFiles) {
  let newest = { path: "", mtimeMs: 0, mtime: "" };
  for (const file of files) {
    const stat = fs.statSync(path.join(root, file));
    if (stat.mtimeMs > newest.mtimeMs) {
      newest = {
        path: file,
        mtimeMs: stat.mtimeMs,
        mtime: stat.mtime.toISOString(),
      };
    }
  }
  return newest;
}

const releaseFreshness = newestSourceChange();

function readJson(relativePath) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
  } catch (error) {
    return {
      __readError: error.message,
      __exists: fs.existsSync(path.join(root, relativePath)),
    };
  }
}

function reportStatus(relativePath) {
  const report = readJson(relativePath);
  if (report?.__readError) {
    return {
      status: report.__exists ? "invalid artifact" : "missing",
      ok: false,
      error: report.__readError,
    };
  }
  const finishedAtMs = new Date(report.finishedAt || 0).getTime();
  return {
    status: report.ok ? "passed" : "failed",
    ok: Boolean(report.ok),
    error: report.error || null,
    finishedAt: report.finishedAt || null,
    stale: false,
    staleReason: null,
    finishedAtMs: Number.isFinite(finishedAtMs) ? finishedAtMs : 0,
  };
}

function markStale(status, freshness) {
  if (!status.ok || !freshness.path) return status;
  if (status.finishedAtMs >= freshness.mtimeMs) return status;
  return {
    ...status,
    status: "stale",
    ok: false,
    stale: true,
    staleReason: `${freshness.path} changed at ${freshness.mtime} after this report finished.`,
  };
}

const release = markStale(reportStatus("artifacts/qa/release-report.json"), releaseFreshness);
const espn = markStale(reportStatus("artifacts/qa/espn-live-report.json"), releaseFreshness);
const browser = markStale(reportStatus("artifacts/qa/deep-report.json"), releaseFreshness);
const remote = markStale(reportStatus("artifacts/qa/remote-report.json"), releaseFreshness);
const hasGitRepo = fs.existsSync(path.join(root, ".git"));

const externalGates = [
  {
    name: "ESPN live data",
    command: "npm run qa:espn",
    report: "artifacts/qa/espn-live-report.md",
    ...espn,
  },
  {
    name: "Browser visual/click QA",
    command: "npm run qa:browser",
    report: "artifacts/qa/deep-report.json",
    ...browser,
  },
  {
    name: "Vercel + Neon remote smoke",
    command: "QA_REMOTE_URL=https://... QA_REMOTE_ADMIN_PASSWORD='...' QA_REMOTE_CRON_SECRET='...' npm run qa:remote",
    report: "artifacts/qa/remote-report.md",
    ...remote,
  },
];

const report = {
  ok: release.ok,
  productionReady: release.ok && externalGates.every((gate) => gate.ok),
  startedAt,
  finishedAt: new Date().toISOString(),
  localRelease: {
    command: "npm run qa:release",
    report: "artifacts/qa/release-report.md",
    freshness: releaseFreshness,
    ...release,
  },
  git: {
    initialized: hasGitRepo,
    nextCommands: hasGitRepo ? [] : [
      "git init",
      "git add .",
      "git commit -m \"Build Match Picks 2026\"",
      "git branch -M main",
      "git remote add origin git@github.com:<your-org-or-user>/<repo-name>.git",
      "git push -u origin main",
    ],
  },
  vercel: {
    provider: "Vercel",
    database: "Neon Postgres through DATABASE_URL",
    requiredEnv: ["DATABASE_URL", "ADMIN_PASSWORD", "CRON_SECRET"],
    healthCheck: "/api/health should return ok=true, config.storage=postgres, and state-read ok.",
  },
  externalGates,
  notes: [
    "This report intentionally does not store admin, cron, database, or account-code secrets.",
    "Generate ADMIN_PASSWORD and CRON_SECRET as separate random values and store them only in Vercel/GitHub secrets.",
    "No live-data API key is required; ESPN public scoreboard sync uses no auth.",
    "Public reads do not trigger fixture sync; use private cron or organizer sync after deploy.",
    "Do not call production ready until ESPN, browser, and remote smoke gates pass in suitable environments.",
  ],
};

fs.mkdirSync(artifactDir, { recursive: true });
fs.writeFileSync(path.join(artifactDir, "handoff-report.json"), `${JSON.stringify(report, null, 2)}\n`);
fs.writeFileSync(path.join(artifactDir, "handoff-report.md"), markdownReport(report));

console.log(`Deploy handoff ${report.ok ? "written" : "needs local release"}: artifacts/qa/handoff-report.md`);
if (!report.ok) process.exit(1);

function markdownReport(data) {
  const lines = [
    "# Deploy Handoff Report",
    "",
    `Status: ${data.ok ? "local release passed" : "local release missing or failed"}`,
    `Production ready: ${data.productionReady ? "yes" : "no"}`,
    `Started: ${data.startedAt}`,
    `Finished: ${data.finishedAt}`,
    "",
    "## Local Release",
    "",
    `- Status: ${data.localRelease.status}`,
    `- Command: \`${data.localRelease.command}\``,
    `- Report: \`${data.localRelease.report}\``,
    `- Freshness source: \`${data.localRelease.freshness.path || "none"}\` at ${data.localRelease.freshness.mtime || "unknown"}`,
    ...(data.localRelease.staleReason ? [`- Stale because: ${data.localRelease.staleReason}`] : []),
    "",
    "## Git",
    "",
    `- Initialized here: ${data.git.initialized ? "yes" : "no"}`,
    ...(data.git.nextCommands.length ? [
      "- Next commands:",
      "",
      "```bash",
      ...data.git.nextCommands,
      "```",
    ] : []),
    "",
    "## Vercel + Neon",
    "",
    `- Provider: ${data.vercel.provider}`,
    `- Database: ${data.vercel.database}`,
    `- Health check: ${data.vercel.healthCheck}`,
    "- Required env vars:",
    ...data.vercel.requiredEnv.map((name) => `  - ${name}`),
    "",
    "## External Gates",
    "",
    ...data.externalGates.map((gate) => [
      `- ${gate.name}: ${gate.status}`,
      `  - Command: \`${gate.command}\``,
      `  - Report: \`${gate.report}\``,
      ...(gate.error ? [`  - Error: ${formatError(gate.error)}`] : []),
      ...(gate.staleReason ? [`  - Stale because: ${gate.staleReason}`] : []),
    ].join("\n")),
    "",
    "## Notes",
    "",
    ...data.notes.map((note) => `- ${note}`),
    "",
  ];
  return `${lines.join("\n")}\n`;
}

function formatError(error) {
  const firstLine = String(error || "").split("\n").find((line) => line.trim()) || "";
  if (firstLine.length <= 180) return firstLine;
  return `${firstLine.slice(0, 177)}...`;
}
