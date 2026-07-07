/**
 * TruEstate Lead-Capture CRM — Apps Script backend (Backlog §4).
 * Deploy: Web app, Execute as Me, Access Anyone.
 * Sheet must have a "Leads" tab with the exact header row from Backlog §3.
 */

// Columns A–Z, in schema order. Single source of truth for row<->object mapping.
var HEADERS = [
  "lead_id", "created_at", "name", "phone", "email", "property_type", "configuration",
  "preferred_localities", "budget_min", "budget_max", "purpose", "timeline",
  "monthly_income", "existing_emi", "language_pref", "source", "financeable_budget",
  "lead_score", "status", "lost_reason", "assigned_agent", "called_at",
  "reminder5_sent", "reminder10_sent", "notes", "last_updated_at",
];

var REQUIRED_FIELDS = [
  "name", "phone", "property_type", "preferred_localities",
  "budget_min", "budget_max", "purpose", "timeline",
];

var SHEET_NAME = "Leads";
var DEFAULT_AGENT = "Default Agent";

function sheet_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
}

function uuid_() {
  return Utilities.getUuid();
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function rowToObj_(row) {
  var obj = {};
  HEADERS.forEach(function (key, i) { obj[key] = row[i]; });
  return obj;
}

function objToRow_(obj) {
  return HEADERS.map(function (key) { return obj[key] !== undefined ? obj[key] : ""; });
}

function findRowIndexById_(sh, leadId) {
  var ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 0), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] === leadId) return i + 2; // +2: header row + 1-indexing
  }
  return -1;
}

function doGet(e) {
  var action = e.parameter.action;
  if (action === "list") {
    return jsonOut_(getLeads_(e.parameter.since));
  }
  return jsonOut_({ ok: false, error: "Unknown action" });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut_({ ok: false, error: "Invalid JSON body" });
  }

  if (body.action === "create") return jsonOut_(createLead_(body.payload || {}));
  if (body.action === "update") return jsonOut_(updateLead_(body.lead_id, body.changes || {}));
  return jsonOut_({ ok: false, error: "Unknown action" });
}

function createLead_(payload) {
  var missing = REQUIRED_FIELDS.filter(function (f) {
    return payload[f] === undefined || payload[f] === null || payload[f] === "";
  });
  if (missing.length > 0) {
    return { ok: false, error: "Missing required field(s): " + missing.join(", ") };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000); // FP-7: serialize concurrent submits
  try {
    var sh = sheet_();
    var now = new Date().toISOString();
    var record = {
      lead_id: uuid_(),
      created_at: now,
      name: payload.name,
      phone: payload.phone,
      email: payload.email || "",
      property_type: payload.property_type,
      configuration: payload.configuration || "",
      preferred_localities: payload.preferred_localities,
      budget_min: payload.budget_min,
      budget_max: payload.budget_max,
      purpose: payload.purpose,
      timeline: payload.timeline,
      monthly_income: payload.monthly_income || "",
      existing_emi: payload.existing_emi || "",
      language_pref: payload.language_pref || "",
      source: payload.source || "Website",
      financeable_budget: payload.financeable_budget || "",
      lead_score: payload.lead_score || "",
      status: "NEW",
      lost_reason: "",
      assigned_agent: DEFAULT_AGENT,
      called_at: "",
      reminder5_sent: false,
      reminder10_sent: false,
      notes: "",
      last_updated_at: now,
    };
    sh.appendRow(objToRow_(record));
    return { ok: true, lead_id: record.lead_id, created_at: record.created_at };
  } finally {
    lock.releaseLock();
  }
}

function updateLead_(leadId, changes) {
  if (!leadId) return { ok: false, error: "lead_id is required" };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000); // FP-2: check-then-set guards must not race across dashboards
  try {
    var sh = sheet_();
    var rowIndex = findRowIndexById_(sh, leadId);
    if (rowIndex === -1) return { ok: false, error: "Lead not found" };

    var range = sh.getRange(rowIndex, 1, 1, HEADERS.length);
    var current = rowToObj_(range.getValues()[0]);

    Object.keys(changes).forEach(function (key) {
      if (HEADERS.indexOf(key) !== -1) current[key] = changes[key];
    });
    current.last_updated_at = new Date().toISOString();

    range.setValues([objToRow_(current)]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function getLeads_(since) {
  var sh = sheet_();
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: true, leads: [] };

  var rows = sh.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var leads = rows.map(rowToObj_).filter(function (l) { return l.lead_id; });

  if (since) {
    var sinceMs = new Date(since).getTime();
    leads = leads.filter(function (l) { return new Date(l.created_at).getTime() > sinceMs; });
  }

  return { ok: true, leads: leads };
}

/**
 * Optional (US-3.5, P2): time-driven trigger, run every minute.
 * Emails the assigned agent for leads past 5/10 min with no called_at, once per threshold.
 */
function sendEscalationEmails() {
  var sh = sheet_();
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return;

  var rows = sh.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var now = Date.now();

  rows.forEach(function (row, i) {
    var lead = rowToObj_(row);
    if (!lead.lead_id || lead.called_at || ["WON", "LOST"].indexOf(lead.status) !== -1) return;
    if (!lead.email) return;

    var elapsedMin = (now - new Date(lead.created_at).getTime()) / 60000;
    var rowIndex = i + 2;

    if (elapsedMin >= 10 && lead.reminder10_sent !== true) {
      MailApp.sendEmail(lead.email, "INCOMPLETE TASK: " + lead.name + " still not called",
        "10 minutes have passed since this lead came in with no logged call.");
      sh.getRange(rowIndex, HEADERS.indexOf("reminder10_sent") + 1).setValue(true);
    } else if (elapsedMin >= 5 && lead.reminder5_sent !== true) {
      MailApp.sendEmail(lead.email, "Reminder: " + lead.name + " still not called",
        "5 minutes have passed since this lead came in with no logged call.");
      sh.getRange(rowIndex, HEADERS.indexOf("reminder5_sent") + 1).setValue(true);
    }
  });
}

/** Run once manually to create the Leads tab with the correct header row (Backlog §3 / US-2.1). */
function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sh.setFrozenRows(1);
}

/** Run once manually to seed 3 dummy leads at 0/4/11 minutes old (US-2.2). */
function seedDummyLeads() {
  var sh = sheet_();
  var now = Date.now();
  var offsetsMin = [0, 4, 11];
  offsetsMin.forEach(function (min, i) {
    sh.appendRow(objToRow_({
      lead_id: uuid_(),
      created_at: new Date(now - min * 60000).toISOString(),
      name: "Dummy Lead " + (i + 1),
      phone: "9876500" + (i + 1) + "0" + (i + 1),
      email: "",
      property_type: "Apartment",
      configuration: "2BHK",
      preferred_localities: "Whitefield,Sarjapur",
      budget_min: 8000000,
      budget_max: 12000000,
      purpose: "End-use",
      timeline: "0-3mo",
      monthly_income: 250000,
      existing_emi: 30000,
      language_pref: "English",
      source: "Seed",
      financeable_budget: "",
      lead_score: "",
      status: "NEW",
      lost_reason: "",
      assigned_agent: DEFAULT_AGENT,
      called_at: "",
      reminder5_sent: false,
      reminder10_sent: false,
      notes: "",
      last_updated_at: new Date().toISOString(),
    }));
  });
}
