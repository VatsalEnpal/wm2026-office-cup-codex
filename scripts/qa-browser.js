const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (error) {
  console.error("Browser QA needs Playwright. Install it locally, then run `npm run qa:browser`.");
  console.error("Example: npm install --save-dev playwright");
  process.exit(1);
}

const root = path.resolve(__dirname, "..");
const port = Number(process.env.QA_PORT || 4185);
const baseUrl = `http://127.0.0.1:${port}`;
const artifactDir = path.join(root, "artifacts", "qa");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "match-picks-browser-"));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer() {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/state`);
      if (response.ok) return;
    } catch {
      await sleep(150);
    }
  }
  throw new Error(`Server did not start at ${baseUrl}`);
}

async function assertNoOverflow(page, label) {
  const result = await page.evaluate(() => {
    const pageOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll("body *")]
      .filter((element) => !element.closest(".world"))
      .map((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: String(element.className || ""),
          left: rect.left,
          right: rect.right,
          width: rect.width,
          display: style.display,
          visibility: style.visibility,
        };
      })
      .filter((item) => item.display !== "none" && item.visibility !== "hidden" && item.width > 1)
      .filter((item) => item.right > window.innerWidth + 2 || item.left < -2)
      .slice(0, 10);
    return { pageOverflow, offenders };
  });
  if (result.pageOverflow > 2 || result.offenders.length) {
    throw new Error(`${label} overflow: ${JSON.stringify(result, null, 2)}`);
  }
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(artifactDir, `${name}.png`), fullPage: true });
}

async function run() {
  fs.mkdirSync(artifactDir, { recursive: true });
  const server = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      ADMIN_PASSWORD: "qa-admin",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    await page.goto(`${baseUrl}/#account`);
    await assertNoOverflow(page, "desktop account");
    await screenshot(page, "desktop-account");
    await page.click("#motionToggle");
    await page.waitForFunction(() => document.body.classList.contains("reduce-motion"));
    await assertNoOverflow(page, "desktop account reduced motion");
    await screenshot(page, "desktop-account-reduced-motion");

    await page.goto(`${baseUrl}/organizer`);
    await assertNoOverflow(page, "desktop organizer");
    await screenshot(page, "desktop-organizer");
    await page.fill("#adminKey", "qa-admin");
    await page.click("#saveSettings");
    await page.waitForSelector(".admin-matches-card:not([hidden])");
    await assertNoOverflow(page, "desktop organizer unlocked");
    await screenshot(page, "desktop-organizer-unlocked");

    await page.goto(`${baseUrl}/#predict`);
    const signedOutRows = await page.locator(".pick-row").count();
    if (signedOutRows !== 0) throw new Error("Signed-out users should not see prediction rows.");
    await assertNoOverflow(page, "desktop signed-out predict");
    await screenshot(page, "desktop-signed-out-predict");

    await page.goto(`${baseUrl}/#account`);
    await page.fill("#displayName", "QA User");
    await page.fill("#departmentInput", "Energy Tech");
    await page.check("#noticeCheck");
    await page.click("#signupForm button[type='submit']");
    await page.waitForSelector("#codeCard:not([hidden])");
    await assertNoOverflow(page, "desktop account-created");
    await screenshot(page, "desktop-account-created");

    await page.check("#codeSavedCheck");
    await page.click("#codeCard a[href='#predict']");
    await page.waitForSelector(".pick-row");
    await assertNoOverflow(page, "desktop logged-in predict");
    await screenshot(page, "desktop-logged-in-predict");

    await page.goto(`${baseUrl}/#scoreboard`);
    await assertNoOverflow(page, "desktop scoreboard");
    await screenshot(page, "desktop-scoreboard");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/#account`);
    await assertNoOverflow(page, "mobile account");
    await screenshot(page, "mobile-account");

    await page.goto(`${baseUrl}/#predict`);
    await assertNoOverflow(page, "mobile logged-in predict");
    await screenshot(page, "mobile-logged-in-predict");

    await page.goto(`${baseUrl}/#scoreboard`);
    await assertNoOverflow(page, "mobile scoreboard");
    await screenshot(page, "mobile-scoreboard");
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
