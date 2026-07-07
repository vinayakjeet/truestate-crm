// Render + poll + escalation engine. No fetch calls beyond api.js; no scoring math beyond scoring.js.
import { POLL_MS, ESCALATION_TICK_MS, LOST_REASONS } from "./config.js";
import { listLeads, updateLead } from "./api.js";
import { leadScore, financeableBudget, nextBestAction, scoreColor } from "./scoring.js";
import {
  requestNotificationPermission,
  fireEscalationAlert,
} from "./notify.js";

const tbody = document.getElementById("lead-tbody");
const livePill = document.getElementById("live-pill");
const chips = document.querySelectorAll(".chip");

let leads = [];
let knownIds = new Set();
let currentFilter = "ALL";
let pollTimer = null;
let escalationTimer = null;
const firedThresholds = new Set(); // in-memory dedupe: `${lead_id}:${threshold}`
const pendingGuardWrites = new Set(); // avoid double-POSTing the same guard

function withComputed(lead) {
  const score = lead.lead_score ? Number(lead.lead_score) : leadScore(lead);
  const financeable = lead.financeable_budget ? Number(lead.financeable_budget) : financeableBudget(lead);
  return { ...lead, lead_score: score, financeable_budget: financeable };
}

function fmtMoney(n) {
  n = Number(n) || 0;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function escalationState(lead) {
  if (lead.called_at || !["NEW", "CONTACTED"].includes(lead.status)) return null;
  const elapsed = Date.now() - new Date(lead.created_at).getTime();
  if (elapsed >= 10 * 60 * 1000) return { level: "red", threshold: "REMINDER2", elapsed };
  if (elapsed >= 5 * 60 * 1000) return { level: "orange", threshold: "REMINDER1", elapsed };
  if (elapsed >= 2 * 60 * 1000) return { level: "amber", threshold: "CALL_DUE", elapsed };
  return { level: "ok", threshold: null, elapsed };
}

function rowStateClass(level) {
  return { amber: "state-amber", orange: "state-orange", red: "state-red" }[level] || "";
}

function passesFilter(lead) {
  if (currentFilter === "ALL") return true;
  if (currentFilter === "HOT") return (lead.lead_score ?? 0) >= 70;
  return lead.status === currentFilter;
}

function renderTable() {
  const visible = leads.filter(passesFilter).sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );

  if (visible.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-state">No leads match this filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = visible.map(rowHtml).join("");
  visible.forEach((lead) => {
    const row = tbody.querySelector(`tr[data-id="${lead.lead_id}"]`);
    if (row && !knownIds.has(lead.lead_id)) row.classList.add("new-flash");
    wireRowEvents(row, lead);
  });

  updateStats();
}

function rowHtml(lead) {
  const state = escalationState(lead);
  const stateClass = state ? rowStateClass(state.level) : "";
  const color = scoreColor(lead.lead_score ?? 0);
  const timerCls = state ? (state.level === "ok" ? "ok" : state.level) : "ok";
  const timerText = state ? fmtElapsed(state.elapsed) : "—";
  const budget = `${fmtMoney(lead.budget_min)}–${fmtMoney(lead.budget_max)}`;

  return `<tr class="lead-row ${stateClass}" data-id="${lead.lead_id}">
    <td><strong>${escapeHtml(lead.name)}</strong><br><small style="color:var(--ink-soft)">${escapeHtml(lead.source || "Website")}</small></td>
    <td><a href="tel:${escapeHtml(lead.phone)}" onclick="event.stopPropagation()">${escapeHtml(lead.phone)}</a></td>
    <td>${escapeHtml(lead.preferred_localities || "—")}</td>
    <td>${budget}</td>
    <td>${escapeHtml(lead.timeline || "—")}</td>
    <td><span class="score-pill" style="background:${color}">${lead.lead_score ?? 0}</span></td>
    <td><span class="state-badge ${lead.status}">${lead.status}</span></td>
    <td><span class="timer-pill ${timerCls}" data-timer="${lead.lead_id}">${timerText}</span></td>
    <td class="action-btns">
      <button class="icon-btn call" data-act="call" title="Log Call">📞</button>
      <button class="icon-btn lost" data-act="lost" title="Mark Lost">✕</button>
    </td>
  </tr>`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function wireRowEvents(row, lead) {
  if (!row) return;
  row.addEventListener("click", (e) => {
    if (e.target.closest("[data-act]") || e.target.closest("a")) return;
    openPanel(lead.lead_id);
  });
  row.querySelector('[data-act="call"]').addEventListener("click", (e) => {
    e.stopPropagation();
    logCall(lead.lead_id);
  });
  row.querySelector('[data-act="lost"]').addEventListener("click", (e) => {
    e.stopPropagation();
    openLostModal(lead.lead_id);
  });
}

function setStat(id, value) {
  const el = document.getElementById(id);
  if (el.textContent !== String(value)) bump(el);
  el.textContent = value;
}

function updateStats() {
  setStat("stat-total", leads.length);
  setStat("stat-due", leads.filter((l) => escalationState(l)?.level === "amber").length);
  setStat("stat-red", leads.filter((l) => escalationState(l)?.level === "red").length);
  setStat("stat-won", leads.filter((l) => l.status === "WON").length);
}

function bump(el) {
  el.classList.add("bump");
  setTimeout(() => el.classList.remove("bump"), 200);
}

// ---------------- Escalation tick (runs every 1s, no full re-render) ----------------
function tick() {
  leads.forEach((lead) => {
    const state = escalationState(lead);
    const pill = tbody.querySelector(`[data-timer="${lead.lead_id}"]`);
    if (pill && state) {
      pill.textContent = fmtElapsed(state.elapsed);
      pill.className = `timer-pill ${state.level === "ok" ? "ok" : state.level}`;
      const row = pill.closest("tr");
      row.className = `lead-row ${rowStateClass(state.level)}`;
    }
    if (!state || !state.threshold) return;

    const key = `${lead.lead_id}:${state.threshold}`;
    if (firedThresholds.has(key)) return;

    if (state.threshold === "REMINDER1" && lead.reminder5_sent) return;
    if (state.threshold === "REMINDER2" && lead.reminder10_sent) return;

    firedThresholds.add(key);
    fireEscalationAlert(state.threshold, lead);

    if (state.threshold === "REMINDER1") persistGuard(lead, "reminder5_sent");
    if (state.threshold === "REMINDER2") persistGuard(lead, "reminder10_sent");
  });
}

async function persistGuard(lead, flag) {
  if (lead.lead_id.startsWith("debug-")) { lead[flag] = true; return; } // time-machine leads aren't real rows
  const writeKey = `${lead.lead_id}:${flag}`;
  if (pendingGuardWrites.has(writeKey)) return;
  pendingGuardWrites.add(writeKey);
  lead[flag] = true; // optimistic
  try {
    await updateLead(lead.lead_id, { [flag]: true });
  } catch (err) {
    console.error("Failed to persist reminder guard:", err);
  } finally {
    pendingGuardWrites.delete(writeKey);
  }
}

// ---------------- Actions ----------------
async function logCall(leadId) {
  const lead = leads.find((l) => l.lead_id === leadId);
  if (!lead) return;
  const now = new Date().toISOString();
  lead.called_at = now;
  lead.status = "CONTACTED";
  renderTable();
  if (leadId.startsWith("debug-")) return;
  try {
    await updateLead(leadId, { called_at: now, status: "CONTACTED" });
  } catch (err) {
    console.error("logCall failed:", err);
  }
}

let lostTargetId = null;
const lostBackdrop = document.getElementById("side-panel-backdrop-lost");
const lostSelect = document.getElementById("lost-reason-select");
lostSelect.innerHTML = LOST_REASONS.map((r) => `<option value="${r}">${r}</option>`).join("");

function openLostModal(leadId) {
  lostTargetId = leadId;
  lostBackdrop.style.display = "flex";
}
document.getElementById("lost-cancel-btn").addEventListener("click", () => {
  lostBackdrop.style.display = "none";
});
document.getElementById("lost-confirm-btn").addEventListener("click", async () => {
  const lead = leads.find((l) => l.lead_id === lostTargetId);
  if (!lead) return;
  const detail = document.getElementById("lost-reason-other").value.trim();
  const reason = lostSelect.value + (detail ? ` — ${detail}` : "");
  lead.status = "LOST";
  lead.lost_reason = reason;
  lostBackdrop.style.display = "none";
  document.getElementById("lost-reason-other").value = "";
  renderTable();
  if (!lostTargetId.startsWith("debug-")) {
    try { await updateLead(lostTargetId, { status: "LOST", lost_reason: reason }); }
    catch (err) { console.error("markLost failed:", err); }
  }
});

// ---------------- Digital Twin side panel ----------------
const panelBackdrop = document.getElementById("side-panel-backdrop");
const sidePanel = document.getElementById("side-panel");
let panelLeadId = null;

function openPanel(leadId) {
  panelLeadId = leadId;
  const lead = leads.find((l) => l.lead_id === leadId);
  if (!lead) return;

  document.getElementById("panel-name").textContent = lead.name;
  document.getElementById("panel-status").innerHTML = `<span class="state-badge ${lead.status}">${lead.status}</span>`;
  document.getElementById("panel-nba").textContent = nextBestAction(lead);
  document.getElementById("panel-score").textContent = lead.lead_score ?? 0;
  document.getElementById("panel-financeable").textContent = fmtMoney(lead.financeable_budget);
  document.getElementById("panel-timeline").textContent = lead.timeline || "—";
  document.getElementById("panel-purpose").textContent = lead.purpose || "—";
  document.getElementById("note-input").value = "";

  const notesList = document.getElementById("panel-notes");
  const items = [];
  if (lead.lost_reason) items.push(`Lost reason: ${lead.lost_reason}`);
  if (lead.notes) items.push(lead.notes);
  notesList.innerHTML = items.length
    ? items.map((n) => `<div class="note-item">${escapeHtml(n)}</div>`).join("")
    : `<div class="note-item" style="color:var(--ink-soft)">No notes yet.</div>`;

  panelBackdrop.classList.add("show");
  sidePanel.classList.add("show");
}

function closePanel() {
  panelBackdrop.classList.remove("show");
  sidePanel.classList.remove("show");
  panelLeadId = null;
}
document.getElementById("close-panel").addEventListener("click", closePanel);
panelBackdrop.addEventListener("click", closePanel);

document.getElementById("save-note-btn").addEventListener("click", async () => {
  const lead = leads.find((l) => l.lead_id === panelLeadId);
  if (!lead) return;
  const note = document.getElementById("note-input").value.trim();
  if (!note) return;
  lead.notes = lead.notes ? `${lead.notes}\n${note}` : note;
  openPanel(panelLeadId);
  if (!panelLeadId.startsWith("debug-")) {
    try { await updateLead(panelLeadId, { notes: lead.notes }); }
    catch (err) { console.error("saveNote failed:", err); }
  }
});

// ---------------- Filters ----------------
chips.forEach((chip) => {
  chip.addEventListener("click", () => {
    chips.forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    currentFilter = chip.dataset.filter;
    renderTable();
  });
});

// ---------------- Polling ----------------
async function poll() {
  try {
    const res = await listLeads();
    if (!res.ok) throw new Error(res.error || "list failed");
    const merged = res.leads.map(withComputed);
    // keep any local-only debug leads across polls
    const debugLeads = leads.filter((l) => l.lead_id.startsWith("debug-"));
    leads = [...merged, ...debugLeads];
    renderTable();
    knownIds = new Set(leads.map((l) => l.lead_id));
    setLive(true);
  } catch (err) {
    console.error("poll failed:", err);
    setLive(false);
  }
}

function setLive(ok) {
  livePill.classList.toggle("paused", !ok);
  livePill.innerHTML = ok ? `<span class="dot"></span> Live` : `<span class="dot"></span> Offline`;
}

function startPolling() {
  poll();
  pollTimer = setInterval(poll, POLL_MS);
}
function stopPolling() {
  clearInterval(pollTimer);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopPolling();
    livePill.classList.add("paused");
    livePill.innerHTML = `<span class="dot"></span> Paused`;
  } else {
    startPolling();
  }
});

// ---------------- Time machine (debug helper — Next Steps §Phase 3) ----------------
document.getElementById("time-machine-btn").addEventListener("click", () => {
  const now = Date.now();
  const offsets = [0, 4 * 60 * 1000, 11 * 60 * 1000];
  offsets.forEach((offsetMs, i) => {
    const id = `debug-${now}-${i}`;
    leads.push(withComputed({
      lead_id: id,
      created_at: new Date(now - offsetMs).toISOString(),
      name: `Debug Lead ${i + 1}`,
      phone: "9999900000",
      preferred_localities: "Whitefield",
      budget_min: 8000000,
      budget_max: 12000000,
      purpose: "End-use",
      timeline: "0-3mo",
      status: "NEW",
      source: "Time Machine",
    }));
  });
  renderTable();
});

// ---------------- Boot ----------------
function boot() {
  requestNotificationPermission();
  startPolling();
  escalationTimer = setInterval(tick, ESCALATION_TICK_MS);
}

if (sessionStorage.getItem("truestate_agent_unlocked") === "1") {
  boot();
} else {
  document.addEventListener("truestate:unlocked", boot, { once: true });
}
