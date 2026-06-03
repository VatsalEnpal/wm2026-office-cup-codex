const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("Browser QA needs Playwright. Install it locally, then run `npm run qa:browser`.");
  process.exit(1);
}

const root = path.resolve(__dirname, "..");
const artifactDir = path.join(root, "artifacts", "qa");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "match-picks-browser-deep-"));
const origin = "http://match-picks.test";
const steps = [];
const startedAt = new Date().toISOString();

process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = "qa-admin";
process.env.CRON_SECRET = "qa-cron";
process.env.FIXTURE_SYNC_DISABLED = "1";

const { handleRequest } = require("../server");

function log(step, detail = {}) {
  steps.push({ at: new Date().toISOString(), step, ...detail });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestPath(url) {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

function invokeApp(request) {
  return new Promise(async (resolve) => {
    const body = request.postData() || "";
    const req = Readable.from(body ? [body] : []);
    req.method = request.method();
    req.url = requestPath(request.url());
    req.headers = { ...request.headers(), host: new URL(request.url()).host };
    req.socket = { remoteAddress: "127.0.0.1" };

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
          body: Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload)),
        });
      },
    };

    await handleRequest(req, res);
  });
}

async function installRoutes(page) {
  await page.route(`${origin}/**`, async (route) => {
    const response = await invokeApp(route.request());
    await route.fulfill({
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
  });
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
          text: String(element.textContent || "").trim().slice(0, 80),
          left: rect.left,
          right: rect.right,
          width: rect.width,
          display: style.display,
          visibility: style.visibility,
        };
      })
      .filter((item) => item.display !== "none" && item.visibility !== "hidden" && item.width > 1)
      .filter((item) => item.right > window.innerWidth + 2 || item.left < -2)
      .slice(0, 12);
    return { pageOverflow, offenders };
  });
  if (result.pageOverflow > 2 || result.offenders.length) {
    throw new Error(`${label} overflow: ${JSON.stringify(result, null, 2)}`);
  }
}

async function assertClickableNames(page, label) {
  const missing = await page.evaluate(() => {
    return [...document.querySelectorAll("button, a, input, select")]
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return false;
        if (element.closest("[hidden]")) return false;
        const text = [
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
          element.textContent,
          element.getAttribute("placeholder"),
          element.value,
          element.labels ? [...element.labels].map((label) => label.textContent).join(" ") : "",
        ].join(" ").trim();
        return !text;
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        id: element.id,
        className: String(element.className || ""),
      }));
  });
  if (missing.length) throw new Error(`${label} unnamed controls: ${JSON.stringify(missing)}`);
}

async function assertNoClippedContent(page, label) {
  const clipped = await page.evaluate(() => {
    const ignoredSelectors = [
      ".world",
      ".marquee-track",
      ".ticker-track",
      "[aria-hidden='true']",
    ];
    return [...document.querySelectorAll("body *")]
      .filter((element) => !ignoredSelectors.some((selector) => element.closest(selector)))
      .map((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: String(element.className || ""),
          text: String(element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 90),
          width: rect.width,
          height: rect.height,
          overflowX: style.overflowX,
          overflowY: style.overflowY,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          display: style.display,
          visibility: style.visibility,
        };
      })
      .filter((item) => item.display !== "none" && item.visibility !== "hidden")
      .filter((item) => item.width > 8 && item.height > 8 && item.text.length > 0)
      .filter((item) => {
        const clipsX = item.overflowX !== "visible" && item.scrollWidth > item.clientWidth + 2;
        const clipsY = item.overflowY !== "visible" && item.scrollHeight > item.clientHeight + 2;
        return clipsX || clipsY;
      })
      .slice(0, 12);
  });
  if (clipped.length) throw new Error(`${label} clipped content: ${JSON.stringify(clipped, null, 2)}`);
}

async function assertTapTargets(page, label) {
  const smallTargets = await page.evaluate(() => {
    return [...document.querySelectorAll("button, a, select, input:not([type='checkbox']):not([type='radio'])")]
      .filter((element) => !element.closest("[hidden]"))
      .map((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: String(element.className || ""),
          text: String(element.textContent || element.getAttribute("aria-label") || element.getAttribute("placeholder") || "").trim().slice(0, 80),
          width: rect.width,
          height: rect.height,
          display: style.display,
          visibility: style.visibility,
        };
      })
      .filter((item) => item.display !== "none" && item.visibility !== "hidden")
      .filter((item) => item.width > 0 && item.height > 0)
      .filter((item) => item.width < 32 || item.height < 32)
      .slice(0, 12);
  });
  if (smallTargets.length) throw new Error(`${label} small tap targets: ${JSON.stringify(smallTargets, null, 2)}`);
}

async function assertNoDimmedScreen(page, label) {
  const result = await page.evaluate(() => {
    const active = document.querySelector(".screen.is-active");
    const skip = document.querySelector(".skip-link");
    const activeOpacity = active ? Number(getComputedStyle(active).opacity) : 1;
    const skipRect = skip?.getBoundingClientRect();
    const skipVisible = skipRect ? skipRect.top > -skipRect.height + 2 : false;
    return { activeOpacity, skipVisible };
  });
  if (result.activeOpacity < 0.98) throw new Error(`${label} active screen is dimmed: ${result.activeOpacity}`);
  if (result.skipVisible) throw new Error(`${label} skip link is visible without keyboard focus.`);
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(artifactDir, `${name}.png`), fullPage: true });
  log("screenshot", { name });
}

async function checkpoint(page, label, screenshotName) {
  await sleep(120);
  await assertNoOverflow(page, label);
  await assertNoClippedContent(page, label);
  await assertClickableNames(page, label);
  await assertTapTargets(page, label);
  await assertNoDimmedScreen(page, label);
  await screenshot(page, screenshotName);
}

async function state(page) {
  return page.evaluate(async () => {
    const response = await fetch("/api/state");
    return response.json();
  });
}

async function expectText(page, selector, pattern, label) {
  await page.waitForFunction(
    ({ selector, source, flags }) => {
      const text = document.querySelector(selector)?.textContent || "";
      return new RegExp(source, flags).test(text);
    },
    { selector, source: pattern.source, flags: pattern.flags },
    { timeout: 4000 }
  ).catch(() => {});
  const text = await page.locator(selector).textContent();
  if (!pattern.test(text || "")) throw new Error(`${label}: expected ${pattern}, got ${text}`);
}

async function run() {
  fs.mkdirSync(artifactDir, { recursive: true });
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    writeReport(false, error);
    throw error;
  }
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await installRoutes(page);

  try {
    log("open account");
    await page.goto(`${origin}/#account`);
    await checkpoint(page, "desktop account", "deep-01-desktop-account");

    log("reduced motion");
    await page.click("#motionToggle");
    await page.waitForFunction(() => document.body.classList.contains("reduce-motion"));
    await checkpoint(page, "desktop reduced motion", "deep-02-reduced-motion");

    log("signed-out predict gate");
    await page.goto(`${origin}/#predict`);
    if (await page.locator(".pick-row").count()) throw new Error("Signed-out users should not see prediction rows.");
    await expectText(page, "#predictHelp", /Create an account or paste your code first/i, "signed-out predict help");
    await checkpoint(page, "desktop signed-out predict", "deep-03-signed-out-predict");

    log("invalid signup");
    await page.goto(`${origin}/#account`);
    await page.click("#signupForm button[type='submit']");
    await expectText(page, "#signupError", /name between 2 and 40|department|unofficial/i, "invalid signup error");
    await checkpoint(page, "desktop invalid signup", "deep-04-invalid-signup");

    log("create account");
    await page.fill("#displayName", "QA User");
    await page.fill("#departmentInput", "Energy Tech");
    await page.check("#noticeCheck");
    await page.click("#signupForm button[type='submit']");
    await page.waitForSelector("#codeCard:not([hidden])");
    const accountCode = await page.locator("#newAccountCode").inputValue();
    if (!/^MP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(accountCode)) {
      throw new Error(`Unexpected account code format: ${accountCode}`);
    }
    await checkpoint(page, "desktop account created", "deep-05-account-created");

    log("continue blocked until code saved");
    const disabledContinue = await page.locator("#codeContinue").getAttribute("aria-disabled");
    if (disabledContinue !== "true") throw new Error("Continue should be disabled until code is saved.");
    await page.check("#codeSavedCheck");
    await page.waitForFunction(() => document.querySelector("#codeContinue")?.getAttribute("aria-disabled") === "false");
    await page.click("#codeContinue");
    await page.waitForSelector(".pick-row");
    await checkpoint(page, "desktop logged-in predict", "deep-06-logged-in-predict");

    log("save predictions");
    await page.locator(".pick-row").nth(0).locator("input[value='home']").check({ force: true });
    await page.locator(".pick-row").nth(1).locator("input[value='draw']").check({ force: true });
    await page.click("#pickBoard button[type='submit']");
    await expectText(page, "#pickSaveStatus", /Saved 2 picks/i, "prediction save status");
    const afterPredictions = await state(page);
    if (afterPredictions.stats.predictions !== 2) throw new Error(`Expected 2 predictions, got ${afterPredictions.stats.predictions}`);
    await checkpoint(page, "desktop saved predictions", "deep-07-saved-predictions");

    log("scoreboard before results");
    await page.goto(`${origin}/#scoreboard`);
    await checkpoint(page, "desktop scoreboard before result", "deep-08-scoreboard-before-result");

    log("logout and login");
    await page.goto(`${origin}/#account`);
    await page.click("#logoutButton");
    await page.waitForSelector("#authGrid:not([hidden])");
    await page.fill("#accountCode", "MP-XXXX-XXXX-XXXX-XXXX");
    await page.click("#loginForm button[type='submit']");
    await expectText(page, "#loginError", /not found/i, "bad login error");
    await page.fill("#accountCode", accountCode);
    await page.click("#loginForm button[type='submit']");
    await page.waitForSelector(".pick-row");
    await checkpoint(page, "desktop relogged predict", "deep-09-relogged-predict");

    log("organizer locked");
    await page.goto(`${origin}/organizer`);
    if (await page.locator(".admin-matches-card:not([hidden])").count()) throw new Error("Organizer panels should start hidden.");
    await page.fill("#adminKey", "wrong-key");
    await page.click("#saveSettings");
    await expectText(page, "#adminStatus", /Admin key required/i, "bad admin key status");
    await checkpoint(page, "desktop organizer locked", "deep-10-organizer-locked");

    log("organizer unlock and result");
    await page.fill("#adminKey", "qa-admin");
    await page.click("#saveSettings");
    await page.waitForSelector(".admin-matches-card:not([hidden])");
    await page.locator(".fixture-result-row").nth(0).locator("select[name='status']").selectOption("completed");
    await page.locator(".fixture-result-row").nth(0).locator("select[name='winner']").selectOption("home");
    await page.locator(".fixture-result-row").nth(0).locator("button[type='submit']").click();
    await expectText(page, "#adminStatus", /Match saved/i, "result save status");
    await checkpoint(page, "desktop organizer result saved", "deep-11-organizer-result");

    log("export csv");
    const downloadPromise = page.waitForEvent("download");
    await page.click("#exportCsv");
    const download = await downloadPromise;
    await download.saveAs(path.join(artifactDir, "deep-export.csv"));
    log("download", { name: "deep-export.csv" });

    log("scoreboard after result");
    await page.goto(`${origin}/#scoreboard`);
    await expectText(page, "#individualRows", /QA User[\s\S]*3 pts/i, "scored user row");
    await checkpoint(page, "desktop scoreboard after result", "deep-12-scoreboard-after-result");

    log("mobile checks");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/#account`);
    await checkpoint(page, "mobile account", "deep-13-mobile-account");
    await page.goto(`${origin}/#predict`);
    await checkpoint(page, "mobile predict", "deep-14-mobile-predict");
    await page.goto(`${origin}/#scoreboard`);
    await checkpoint(page, "mobile scoreboard", "deep-15-mobile-scoreboard");

    log("account reset and removal");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${origin}/organizer`);
    await page.fill("#adminKey", "qa-admin");
    await page.click("#saveSettings");
    await page.waitForSelector(".admin-accounts-card:not([hidden])");
    await page.locator("[data-reset]").first().click();
    await expectText(page, "#adminStatus", /Reset private code: MP-/i, "reset status");
    await page.locator("[data-remove]").first().click();
    await expectText(page, "#adminStatus", /Account removed/i, "remove status");
    const afterRemoval = await state(page);
    if (afterRemoval.stats.accounts !== 0 || afterRemoval.stats.predictions !== 0) {
      throw new Error(`Expected empty state after removal, got ${JSON.stringify(afterRemoval.stats)}`);
    }
    await checkpoint(page, "desktop organizer after removal", "deep-16-organizer-after-removal");

    writeReport(true);
  } catch (error) {
    writeReport(false, error);
    throw error;
  } finally {
    await browser.close();
  }
}

function writeReport(ok, error) {
  const screenshots = steps
    .filter((item) => item.step === "screenshot" && item.name)
    .map((item) => `${item.name}.png`);
  fs.writeFileSync(path.join(artifactDir, "deep-report.json"), `${JSON.stringify({
    ok,
    startedAt,
    finishedAt: new Date().toISOString(),
    screenshots,
    steps,
    error: error ? error.message : null,
  }, null, 2)}\n`);
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
