// Capture only — renders the form from FIELDS, validates, and submits. No render calls
// live in api.js and no fetch calls live here beyond the one submit action.
import { FIELDS } from "./config.js";
import { createLead } from "./api.js";
import { financeableBudget } from "./scoring.js";

const grid = document.getElementById("field-grid");
const progressBar = document.getElementById("form-progress");
const form = document.getElementById("lead-form");
const submitBtn = document.getElementById("submit-btn");
const submitLabel = document.getElementById("submit-label");
const successState = document.getElementById("success-state");
const errorState = document.getElementById("error-state");
const prequalWidget = document.getElementById("prequal-widget");
const prequalAmount = document.getElementById("prequal-amount");

const REQUIRED_KEYS = FIELDS.filter((f) => f.required).map((f) => f.key);

function fieldMarkup(f) {
  const reqStar = f.required ? '<span class="req">*</span>' : "";
  const wrapClass = f.type === "radio" || f.key === "preferred_localities" ? "field full" : "field";

  let control = "";
  if (f.type === "select") {
    const opts = f.options.map((o) => `<option value="${o}">${o}</option>`).join("");
    control = `<select id="fld-${f.key}" name="${f.key}" ${f.required ? "required" : ""}>
      <option value="" disabled selected>Select ${f.label.toLowerCase()}</option>${opts}
    </select>`;
  } else if (f.type === "radio") {
    control = `<div class="radio-row">${f.options
      .map(
        (o, i) => `<label><input type="radio" name="${f.key}" value="${o}" ${i === 0 ? "" : ""} ${f.required ? "required" : ""}> ${o}</label>`
      )
      .join("")}</div>`;
  } else {
    control = `<input type="${f.type}" id="fld-${f.key}" name="${f.key}" ${f.required ? "required" : ""} placeholder="${f.label}">`;
  }

  return `<div class="${wrapClass}" data-key="${f.key}">
    <label>${f.label} ${reqStar}</label>
    ${control}
    <span class="err" data-err="${f.key}"></span>
  </div>`;
}

grid.innerHTML = FIELDS.map(fieldMarkup).join("");

// Hidden UTM-sourced field, per Backlog §3 col P.
const hiddenSource = document.createElement("input");
hiddenSource.type = "hidden";
hiddenSource.name = "source";
hiddenSource.value = new URLSearchParams(location.search).get("utm_source") || "Website";
form.appendChild(hiddenSource);

function renderProgress() {
  const filled = REQUIRED_KEYS.filter((k) => {
    const el = form.elements[k];
    if (!el) return false;
    if (el instanceof RadioNodeList) return !!el.value;
    return !!el.value?.trim();
  }).length;

  progressBar.innerHTML = REQUIRED_KEYS.map(
    (_, i) => `<span class="${i < filled ? "done" : ""}"></span>`
  ).join("");
}
renderProgress();
form.addEventListener("input", renderProgress);
form.addEventListener("change", renderProgress);

function setError(key, message) {
  const errEl = form.querySelector(`[data-err="${key}"]`);
  const inputEl = form.elements[key];
  if (errEl) errEl.textContent = message || "";
  const target = inputEl instanceof RadioNodeList ? null : inputEl;
  if (target) target.classList.toggle("invalid", !!message);
}

function normalizePhone(raw) {
  return (raw || "").replace(/[^\d+]/g, "");
}

function validate(data) {
  let ok = true;

  FIELDS.forEach((f) => setError(f.key, ""));

  if (!data.name?.trim()) { setError("name", "Name is required."); ok = false; }

  const phone = normalizePhone(data.phone);
  if (!/^(\+?\d{10,13})$/.test(phone)) {
    setError("phone", "Enter a valid 10-digit number (or +country code)."); ok = false;
  }

  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    setError("email", "That doesn't look like a valid email."); ok = false;
  }

  if (!data.property_type) { setError("property_type", "Pick a property type."); ok = false; }
  if (!data.preferred_localities?.trim()) { setError("preferred_localities", "Add at least one locality."); ok = false; }

  const min = Number(data.budget_min), max = Number(data.budget_max);
  if (!data.budget_min) { setError("budget_min", "Required."); ok = false; }
  if (!data.budget_max) { setError("budget_max", "Required."); ok = false; }
  if (min && max && max < min) { setError("budget_max", "Max budget must be ≥ min budget."); ok = false; }

  if (!data.purpose) { setError("purpose", "Choose end-use or investment."); ok = false; }
  if (!data.timeline) { setError("timeline", "Pick a timeline."); ok = false; }

  return ok;
}

function collectData() {
  const fd = new FormData(form);
  const data = {};
  for (const [k, v] of fd.entries()) data[k] = v;
  return data;
}

function updatePrequal(data) {
  if (data.monthly_income) {
    const amount = financeableBudget({
      monthly_income: data.monthly_income,
      existing_emi: data.existing_emi || 0,
      budget_max: data.budget_max || 0,
    });
    prequalAmount.textContent = `₹${amount.toLocaleString("en-IN")}`;
    prequalWidget.classList.add("show");
  } else {
    prequalWidget.classList.remove("show");
  }
}
form.addEventListener("input", () => updatePrequal(collectData()));

let lastPayload = null;

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = collectData();
  if (!validate(data)) return;

  data.phone = normalizePhone(data.phone);
  data.budget_min = Number(data.budget_min);
  data.budget_max = Number(data.budget_max);
  if (data.monthly_income) data.monthly_income = Number(data.monthly_income);
  if (data.existing_emi) data.existing_emi = Number(data.existing_emi);
  data.financeable_budget = data.monthly_income ? financeableBudget(data) : undefined;

  lastPayload = data;
  await submitLead(data);
});

document.getElementById("retry-btn").addEventListener("click", () => {
  if (lastPayload) submitLead(lastPayload);
});

document.getElementById("submit-another").addEventListener("click", () => {
  successState.classList.remove("show");
  form.style.display = "block";
  form.reset();
  renderProgress();
});

async function submitLead(data) {
  submitBtn.disabled = true;
  errorState.classList.remove("show");
  submitLabel.innerHTML = `<span class="spinner"></span> Sending…`;

  try {
    await createLead(data);
    form.style.display = "none";
    successState.classList.add("show");
  } catch (err) {
    console.error("createLead failed:", err);
    errorState.classList.add("show");
    document.getElementById("error-message").textContent =
      "Your details are still here — check your connection and try again.";
  } finally {
    submitBtn.disabled = false;
    submitLabel.textContent = "Request a Call Back";
  }
}
