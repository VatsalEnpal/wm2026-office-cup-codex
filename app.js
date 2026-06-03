const app = {
  state: null,
  csrfToken: null,
  saveMessage: "",
  adminUnlocked: false,
};

document.addEventListener("keydown", (event) => {
  if (event.key === "Tab") document.body.classList.add("keyboard-nav");
});

document.addEventListener("pointerdown", () => {
  document.body.classList.remove("keyboard-nav");
});

const els = {
  apiStatus: document.querySelector("#apiStatus"),
  signedInCard: document.querySelector("#signedInCard"),
  signedInName: document.querySelector("#signedInName"),
  signedInDepartment: document.querySelector("#signedInDepartment"),
  avatarBadge: document.querySelector("#avatarBadge"),
  authGrid: document.querySelector("#authGrid"),
  signupForm: document.querySelector("#signupForm"),
  loginForm: document.querySelector("#loginForm"),
  signupError: document.querySelector("#signupError"),
  loginError: document.querySelector("#loginError"),
  displayName: document.querySelector("#displayName"),
  departmentInput: document.querySelector("#departmentInput"),
  departmentOptions: document.querySelector("#departmentOptions"),
  noticeCheck: document.querySelector("#noticeCheck"),
  accountCode: document.querySelector("#accountCode"),
  codeCard: document.querySelector("#codeCard"),
  newAccountCode: document.querySelector("#newAccountCode"),
  copyCode: document.querySelector("#copyCode"),
  copyStatus: document.querySelector("#copyStatus"),
  codeSavedCheck: document.querySelector("#codeSavedCheck"),
  codeContinue: document.querySelector("#codeContinue"),
  logoutButton: document.querySelector("#logoutButton"),
  loginPrompt: document.querySelector("#loginPrompt"),
  matchList: document.querySelector("#matchList"),
  predictHelp: document.querySelector("#predictHelp"),
  accountCount: document.querySelector("#accountCount"),
  predictionCount: document.querySelector("#predictionCount"),
  completedCount: document.querySelector("#completedCount"),
  individualRows: document.querySelector("#individualRows"),
  departmentRows: document.querySelector("#departmentRows"),
  fixtureList: document.querySelector("#fixtureList"),
  pickSummaryRows: document.querySelector("#pickSummaryRows"),
  adminKey: document.querySelector("#adminKey"),
  lockWindow: document.querySelector("#lockWindow"),
  saveSettings: document.querySelector("#saveSettings"),
  syncFixtures: document.querySelector("#syncFixtures"),
  exportCsv: document.querySelector("#exportCsv"),
  addFixtureForm: document.querySelector("#addFixtureForm"),
  adminMatchesCard: document.querySelector(".admin-matches-card"),
  adminFixtures: document.querySelector("#adminFixtures"),
  adminAccountsCard: document.querySelector(".admin-accounts-card"),
  adminParticipants: document.querySelector("#adminParticipants"),
  adminStatus: document.querySelector("#adminStatus"),
  motionToggle: document.querySelector("#motionToggle"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers,
  });
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const message = Array.isArray(body.errors) ? body.errors.join(" ") : body.error || body || "Request failed.";
    throw new Error(message);
  }
  return body;
}

function setError(node, message) {
  node.hidden = false;
  node.textContent = message;
  node.focus();
}

function clearError(node) {
  node.hidden = true;
  node.textContent = "";
}

function formatStage(stage) {
  return String(stage || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(iso) {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pickLabel(fixture, pick) {
  if (pick === "home") return fixture.homeTeam;
  if (pick === "away") return fixture.awayTeam;
  if (pick === "draw") return "Draw";
  return "Not picked";
}

function rankContext() {
  const rows = app.state?.individualStandings || [];
  const me = app.state?.me;
  if (!me) return { rank: null, me: null, nearby: rows.slice(0, 4), leader: rows[0] || null };
  const index = rows.findIndex((row) => row.id === me.id);
  const start = Math.max(0, index - 1);
  return {
    rank: index >= 0 ? index + 1 : null,
    me: index >= 0 ? rows[index] : null,
    nearby: rows.slice(start, start + 4),
    leader: rows[0] || null,
  };
}

function renderDepartmentOptions() {
  if (!app.state) return;
  els.departmentOptions.innerHTML = app.state.departments
    .map((department) => `<option value="${escapeAttr(department.name)}"></option>`)
    .join("");
}

function renderAuth() {
  const me = app.state?.me;
  els.signedInCard.hidden = !me;
  els.authGrid.hidden = Boolean(me);
  if (!me) return;
  els.signedInName.textContent = me.displayName;
  els.signedInDepartment.textContent = me.departmentName;
  els.avatarBadge.textContent = me.avatar || "MP";
}

function renderMatches() {
  if (!app.state) return;
  const loggedIn = Boolean(app.state.me);
  const matches = app.state.nextFixtures.length ? app.state.nextFixtures : app.state.fixtures.filter((fixture) => fixture.status === "scheduled").slice(0, 10);
  els.loginPrompt.hidden = loggedIn;
  if (!loggedIn) {
    els.predictHelp.textContent = "Create an account or paste your code first.";
    els.matchList.innerHTML = "";
    return;
  }
  const visibleMatches = matches.length ? matches : [];
  els.predictHelp.textContent = visibleMatches.length
    ? `${visibleMatches.length} open matches. Pick the result, then save.`
    : "No upcoming matches are open yet.";

  const context = rankContext();
  const pickRows = visibleMatches.map((fixture) => {
    const currentPick = app.state.myPredictions[fixture.id]?.pick || "";
    const locked = fixture.isLocked;
    const disabled = locked ? "disabled" : "";
    const options = [
      { value: "home", label: fixture.homeTeam, code: fixture.homeCode || "H" },
      ...(fixture.allowDraw ? [{ value: "draw", label: "Draw", code: "D" }] : []),
      { value: "away", label: fixture.awayTeam, code: fixture.awayCode || "A" },
    ];
    return `
      <div class="pick-row ${locked ? "is-locked" : ""}" data-fixture-id="${escapeAttr(fixture.id)}">
        <div class="pick-row-top">
          <span>${escapeHtml(formatStage(fixture.stage))}</span>
          <strong>${escapeHtml(formatDate(fixture.startsAt))}</strong>
        </div>
        <div class="pick-options" role="radiogroup" aria-label="${escapeAttr(fixture.label || `${fixture.homeTeam} vs ${fixture.awayTeam}`)} prediction">
          ${options.map((option) => `
            <label>
              <input type="radio" name="pick-${escapeAttr(fixture.id)}" value="${escapeAttr(option.value)}" ${currentPick === option.value ? "checked" : ""} ${disabled}>
              <span><strong>${escapeHtml(option.label)}</strong></span>
            </label>
          `).join("")}
        </div>
        <p>${locked ? "Locked" : `Locks ${escapeHtml(formatDate(fixture.lockAt))}`} · ${currentPick ? `You picked ${escapeHtml(pickLabel(fixture, currentPick))}` : "No pick yet"}</p>
      </div>
    `;
  }).join("");

  const nearbyRows = (context.nearby.length ? context.nearby : [{
    displayName: "No scores yet",
    departmentName: "Picks start here",
    totalPoints: 0,
    id: "",
  }]).map((row, index) => {
    const realRank = app.state.individualStandings.findIndex((item) => item.id === row.id) + 1 || index + 1;
    const isMe = row.id && row.id === app.state.me.id;
    return `
      <div class="table-row ${isMe ? "is-me" : ""}">
        <span>#${realRank}</span>
        <strong>${escapeHtml(row.displayName)}<small>${escapeHtml(row.departmentName)}</small></strong>
        <b>${row.totalPoints} pts</b>
      </div>
    `;
  }).join("");

  els.matchList.innerHTML = `
    <div class="play-grid">
      <form class="pick-board" id="pickBoard">
        <div class="panel-head">
          <div>
            <h3>Your picks</h3>
            <p>Pick one result per match.</p>
          </div>
          <span>${visibleMatches.length} open</span>
        </div>
        <div class="pick-rows">
          ${pickRows || "<p>No open matches right now.</p>"}
        </div>
        <div class="save-line">
          <button class="button button-primary" type="submit" ${visibleMatches.length ? "" : "disabled"}>Save my picks</button>
          <strong id="pickSaveStatus">${escapeHtml(app.saveMessage)}</strong>
        </div>
      </form>
      <section class="table-panel" aria-label="Your table position">
        <div class="panel-head">
          <div>
            <h3>The table</h3>
            <p>${context.rank ? `You are #${context.rank}.` : "Scores appear after results are entered."}</p>
          </div>
          <a href="#scoreboard">Full table</a>
        </div>
        ${context.me ? `
          <article class="rank-card">
            <span>#${context.rank}</span>
            <strong>${escapeHtml(context.me.displayName)}</strong>
            <p>${context.me.totalPoints} points · ${context.me.correctPicks} correct</p>
          </article>
        ` : ""}
        <div class="table-mini">
          ${nearbyRows}
        </div>
      </section>
    </div>
  `;
}

function renderScoreboard() {
  if (!app.state) return;
  els.accountCount.textContent = app.state.stats.accounts;
  els.predictionCount.textContent = app.state.stats.predictions;
  els.completedCount.textContent = app.state.stats.completedFixtures;

  els.individualRows.innerHTML = (app.state.individualStandings.length ? app.state.individualStandings : [{
    displayName: "No accounts yet",
    departmentName: "Create the first one",
    totalPoints: 0,
    correctPicks: 0,
    picksSubmitted: 0,
  }]).slice(0, 10).map((row, index) => `
    <div>
      <span>#${index + 1}</span>
      <span>${escapeHtml(row.displayName)}<small>${escapeHtml(row.departmentName)}</small></span>
      <strong>${row.totalPoints} pts</strong>
      <em>${row.correctPicks} correct | ${row.picksSubmitted} picks</em>
    </div>
  `).join("");

  const departmentRows = app.state.departmentStandings.length ? app.state.departmentStandings : [{
    department: "No departments yet",
    entries: 0,
    totalPoints: 0,
    averagePoints: 0,
    correctPicks: 0,
  }];
  const maxDepartmentAverage = Math.max(1, ...departmentRows.map((row) => Number(row.averagePoints || 0)));
  els.departmentRows.innerHTML = departmentRows.slice(0, 10).map((row, index) => `
    <div class="dept-row" style="--score:${Math.max(8, Math.round((Number(row.averagePoints || 0) / maxDepartmentAverage) * 100))}%">
      <span>#${index + 1}</span>
      <span class="dept-badge">${escapeHtml(initialsForClient(row.department))}</span>
      <span>${escapeHtml(row.department)}<small>${row.entries} accounts</small></span>
      <i aria-hidden="true"><b></b></i>
      <strong>${row.averagePoints} avg/account</strong>
      <em>${row.totalPoints} pts | ${row.correctPicks} correct</em>
    </div>
  `).join("");

  const fixtures = (app.state.nextFixtures.length
    ? app.state.nextFixtures
    : app.state.fixtures.filter((fixture) => fixture.status === "scheduled")).slice(0, 5);
  els.fixtureList.innerHTML = fixtures.map((fixture) => `
    <li>
      ${escapeHtml(fixture.homeTeam)} vs ${escapeHtml(fixture.awayTeam)}
      <span>${escapeHtml(formatStage(fixture.stage))} | locks ${escapeHtml(formatDate(fixture.lockAt))}</span>
    </li>
  `).join("") || "<li>No upcoming matches yet.</li>";

  const summaryRows = app.state.predictionSummary
    .filter((summary) => summary.home || summary.draw || summary.away)
    .slice(0, 5);
  els.pickSummaryRows.innerHTML = (summaryRows.length ? summaryRows : [{ fixtureId: "", home: 0, draw: 0, away: 0 }])
    .map((summary) => {
      const fixture = app.state.fixtures.find((item) => item.id === summary.fixtureId);
      const label = fixture ? `${fixture.homeTeam} vs ${fixture.awayTeam}` : "Totals appear after a match locks";
      const max = Math.max(1, summary.home, summary.draw, summary.away);
      const homeLabel = fixture?.homeTeam || "Home";
      const awayLabel = fixture?.awayTeam || "Away";
      return `
        <div class="summary-row">
          <strong>${escapeHtml(label)}</strong>
          <span>${escapeHtml(homeLabel)} <i style="--v:${Math.max(8, Math.round((summary.home / max) * 100))}%"></i><b>${summary.home}</b></span>
          <span>Draw <i style="--v:${Math.max(8, Math.round((summary.draw / max) * 100))}%"></i><b>${summary.draw}</b></span>
          <span>${escapeHtml(awayLabel)} <i style="--v:${Math.max(8, Math.round((summary.away / max) * 100))}%"></i><b>${summary.away}</b></span>
        </div>
      `;
    }).join("");
}

function renderAdmin() {
  if (!app.state) return;
  els.lockWindow.value = String(app.state.settings.lockWindowMinutes || 60);
  els.adminMatchesCard.hidden = !app.adminUnlocked;
  els.adminAccountsCard.hidden = !app.adminUnlocked;
  if (!app.adminUnlocked) return;
  els.adminFixtures.innerHTML = app.state.fixtures.map((fixture) => `
    <form class="fixture-result-row" data-admin-fixture="${escapeAttr(fixture.id)}">
      <div class="fixture-admin-meta">
        <strong>${escapeHtml(fixture.homeTeam)} vs ${escapeHtml(fixture.awayTeam)}</strong>
        <span>${escapeHtml(formatStage(fixture.stage))} | ${escapeHtml(formatDate(fixture.startsAt))}</span>
      </div>
      <div class="fixture-admin-controls">
        <label>
          Status
          <select name="status" aria-label="Match status">
            <option value="scheduled" ${fixture.status === "scheduled" ? "selected" : ""}>Scheduled</option>
            <option value="completed" ${fixture.status === "completed" ? "selected" : ""}>Completed</option>
          </select>
        </label>
        <label>
          Result
          <select name="winner" aria-label="Result">
            <option value="">No result</option>
            <option value="home" ${fixture.winner === "home" ? "selected" : ""}>${escapeHtml(fixture.homeTeam)}</option>
            ${fixture.allowDraw ? `<option value="draw" ${fixture.winner === "draw" ? "selected" : ""}>Draw</option>` : ""}
            <option value="away" ${fixture.winner === "away" ? "selected" : ""}>${escapeHtml(fixture.awayTeam)}</option>
          </select>
        </label>
        <button type="submit">Save result</button>
      </div>
    </form>
  `).join("");

  els.adminParticipants.innerHTML = (app.state.individualStandings.length ? app.state.individualStandings : [])
    .map((participant) => `
      <div class="account-admin-row">
        <span><strong>${escapeHtml(participant.displayName)}</strong><small>${escapeHtml(participant.departmentName)}</small></span>
        <div>
          <button type="button" data-reset="${escapeAttr(participant.id)}">Reset private code</button>
          <button type="button" data-remove="${escapeAttr(participant.id)}">Remove</button>
        </div>
      </div>
    `).join("") || "<p>No accounts yet.</p>";
}

function render() {
  renderDepartmentOptions();
  renderAuth();
  renderMatches();
  renderScoreboard();
  renderAdmin();
}

async function refreshState() {
  try {
    app.state = await api("/api/state");
    app.csrfToken = app.state.csrfToken;
    els.apiStatus.textContent = app.state.me
      ? `Signed in as ${app.state.me.displayName}. ${app.state.stats.openFixtures} matches are open.`
      : `${app.state.stats.accounts} accounts, ${app.state.stats.predictions} predictions saved.`;
    render();
  } catch (error) {
    els.apiStatus.textContent = "API offline. Start with `npm start` for persistence.";
  }
}

async function handleSignup(event) {
  event.preventDefault();
  clearError(els.signupError);
  try {
    const body = {
      displayName: els.displayName.value.trim(),
      departmentName: els.departmentInput.value.trim(),
      noticeAccepted: els.noticeCheck.checked,
    };
    const result = await api("/api/signup", {
      method: "POST",
      body: JSON.stringify(body),
    });
    els.newAccountCode.value = result.accountCode;
    els.codeCard.hidden = false;
    els.codeSavedCheck.checked = false;
    els.copyStatus.textContent = "";
    syncCodeContinue();
    await refreshState();
    els.codeCard.scrollIntoView({ behavior: document.body.classList.contains("reduce-motion") ? "auto" : "smooth", block: "center" });
  } catch (error) {
    setError(els.signupError, error.message);
  }
}

async function handleLogin(event) {
  event.preventDefault();
  clearError(els.loginError);
  try {
    await api("/api/login", {
      method: "POST",
      body: JSON.stringify({ accountCode: els.accountCode.value }),
    });
    els.accountCode.value = "";
    await refreshState();
    location.hash = "predict";
  } catch (error) {
    setError(els.loginError, error.message);
  }
}

async function handleLogout() {
  try {
    await api("/api/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": app.csrfToken || "" },
    });
    app.csrfToken = null;
    els.codeCard.hidden = true;
    await refreshState();
    location.hash = "account";
  } catch (error) {
    els.apiStatus.textContent = error.message;
  }
}

async function handlePrediction(event) {
  event.preventDefault();
  const form = event.target.closest(".pick-board");
  if (!form || !app.state?.me) return;
  const picks = [...form.querySelectorAll(".pick-row")]
    .map((row) => ({
      fixtureId: row.dataset.fixtureId,
      checked: row.querySelector("input[type='radio']:checked"),
    }))
    .filter((item) => item.checked);
  const status = form.querySelector("#pickSaveStatus");
  if (!picks.length) {
    if (status) status.textContent = "Pick at least one match.";
    return;
  }
  try {
    let savedCount = 0;
    let failed = null;
    for (const item of picks) {
      try {
        app.state = await api("/api/predictions", {
          method: "POST",
          headers: { "X-CSRF-Token": app.csrfToken || "" },
          body: JSON.stringify({ fixtureId: item.fixtureId, pick: item.checked.value }),
        });
        app.csrfToken = app.state.csrfToken;
        savedCount += 1;
      } catch (error) {
        const fixture = app.state.fixtures.find((match) => match.id === item.fixtureId);
        failed = { label: fixture?.label || "one match", message: error.message };
        break;
      }
    }
    app.saveMessage = failed
      ? `Saved ${savedCount} of ${picks.length}. ${failed.label}: ${failed.message}`
      : `Saved ${savedCount} ${savedCount === 1 ? "pick" : "picks"}.`;
    render();
  } catch (error) {
    if (status) status.textContent = error.message;
  }
}

async function adminPost(path, body) {
  return api(path, {
    method: "POST",
    headers: { "X-Admin-Key": els.adminKey.value },
    body: JSON.stringify(body || {}),
  });
}

async function handleSaveSettings() {
  try {
    await adminPost("/api/admin/settings", { lockWindowMinutes: Number(els.lockWindow.value) });
    app.adminUnlocked = true;
    els.adminStatus.textContent = "Settings saved.";
    await refreshState();
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function handleSyncFixtures() {
  try {
    els.adminStatus.textContent = "Syncing fixtures...";
    await adminPost("/api/admin/sync", {});
    app.adminUnlocked = true;
    els.adminStatus.textContent = "Fixtures synced from the data API.";
    await refreshState();
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function handleFixtureAdmin(event) {
  event.preventDefault();
  const form = event.target.closest("[data-admin-fixture]");
  if (!form) return;
  try {
    await adminPost("/api/admin/fixture", {
      fixtureId: form.dataset.adminFixture,
      status: form.elements.status.value,
      winner: form.elements.winner.value,
    });
    els.adminStatus.textContent = "Match saved.";
    await refreshState();
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function handleAddFixture(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await adminPost("/api/admin/fixture", {
      homeTeam: form.elements.homeTeam.value,
      awayTeam: form.elements.awayTeam.value,
      stage: form.elements.stage.value,
      startsAt: form.elements.startsAt.value ? new Date(form.elements.startsAt.value).toISOString() : "",
    });
    form.reset();
    els.adminStatus.textContent = "Match added.";
    await refreshState();
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function handleAdminAccounts(event) {
  const resetId = event.target.dataset.reset;
  const removeId = event.target.dataset.remove;
  if (!resetId && !removeId) return;
  try {
    if (resetId) {
      const result = await adminPost("/api/admin/reset-code", { id: resetId });
      els.adminStatus.textContent = `Reset private code: ${result.accountCode}. Share it once, then clear this message.`;
    }
    if (removeId) {
      await adminPost("/api/admin/remove", { id: removeId });
      els.adminStatus.textContent = "Account removed.";
    }
    await refreshState();
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function handleExport() {
  try {
    const response = await fetch("/api/admin/export", {
      credentials: "same-origin",
      headers: { "X-Admin-Key": els.adminKey.value },
    });
    if (!response.ok) throw new Error(await response.text());
    const csv = await response.text();
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "match-picks-export.csv";
    link.click();
    URL.revokeObjectURL(url);
    els.adminStatus.textContent = "CSV export prepared.";
  } catch (error) {
    els.adminStatus.textContent = error.message;
  }
}

async function copyAccountCode() {
  try {
    await navigator.clipboard.writeText(els.newAccountCode.value);
    els.copyStatus.textContent = "Code copied. Save it before continuing.";
  } catch {
    els.newAccountCode.focus();
    els.newAccountCode.select();
    els.copyStatus.textContent = "Clipboard blocked. Code selected. Save it before continuing.";
  }
}

function initialsForClient(value) {
  const parts = String(value || "").trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts.at(-1)[0]}` : String(value || "").slice(0, 2))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 3) || "MP";
}

function syncCodeContinue() {
  const enabled = Boolean(els.codeSavedCheck.checked);
  els.codeContinue.setAttribute("aria-disabled", String(!enabled));
}

function setMotionReduced(reduced) {
  document.documentElement.classList.toggle("reduce-motion", reduced);
  document.body.classList.toggle("reduce-motion", reduced);
  els.motionToggle.setAttribute("aria-pressed", String(reduced));
  els.motionToggle.textContent = reduced ? "Motion off" : "Motion";
}

function showScreen() {
  const hash = location.hash.replace("#", "");
  const publicScreens = new Set(["account", "predict", "scoreboard"]);
  const path = location.pathname.replace(/\/+$/, "");
  const organizerRoute = path === "/organizer" || path === "/admin";
  const next = organizerRoute ? "admin" : publicScreens.has(hash) ? hash : "account";
  document.querySelectorAll(".screen").forEach((screen) => {
    screen.classList.toggle("is-active", screen.id === next);
  });
}

els.signupForm.addEventListener("submit", handleSignup);
els.loginForm.addEventListener("submit", handleLogin);
els.logoutButton.addEventListener("click", handleLogout);
els.matchList.addEventListener("submit", handlePrediction);
els.matchList.addEventListener("change", () => {
  app.saveMessage = "";
  const status = document.querySelector("#pickSaveStatus");
  if (status) status.textContent = "";
});
els.saveSettings.addEventListener("click", handleSaveSettings);
els.syncFixtures.addEventListener("click", handleSyncFixtures);
els.addFixtureForm.addEventListener("submit", handleAddFixture);
els.adminFixtures.addEventListener("submit", handleFixtureAdmin);
els.adminParticipants.addEventListener("click", handleAdminAccounts);
els.exportCsv.addEventListener("click", handleExport);
els.copyCode.addEventListener("click", copyAccountCode);
els.codeSavedCheck.addEventListener("change", syncCodeContinue);
els.codeContinue.addEventListener("click", (event) => {
  if (els.codeContinue.getAttribute("aria-disabled") === "true") event.preventDefault();
});
els.motionToggle.addEventListener("click", () => setMotionReduced(!document.body.classList.contains("reduce-motion")));

const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
setMotionReduced(prefersReduced.matches);
prefersReduced.addEventListener("change", (event) => setMotionReduced(event.matches));
window.addEventListener("hashchange", showScreen);
showScreen();
refreshState();
