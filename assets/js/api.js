// Network layer only — no rendering, no validation, no scoring logic lives here.
import { APPS_SCRIPT_URL } from "./config.js";

// Apps Script chokes on a JSON preflight (FP-1): send text/plain, parse JSON server-side.
async function postAction(body) {
  const res = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function createLead(payload) {
  return postAction({ action: "create", payload });
}

export async function updateLead(lead_id, changes) {
  return postAction({ action: "update", lead_id, changes });
}

export async function listLeads(since) {
  const url = new URL(APPS_SCRIPT_URL);
  url.searchParams.set("action", "list");
  if (since) url.searchParams.set("since", since);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
