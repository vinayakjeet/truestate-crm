// Single source of truth for constants used across form.js, dashboard.js, notify.js, scoring.js.
// Never hand-retype these values elsewhere.

export const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzirmUYvNGVYcO8yjahr4HhjoyjyIuXkJwtTWx1jvWrKA7s9Ve84tjAhqkM0zSXFr7UOA/exec";

// Escalation timing (ms)
export const FIRST_CALL_MS = 2 * 60 * 1000; // 2 min
export const REMINDER1_MS = 5 * 60 * 1000; // 5 min
export const REMINDER2_MS = 10 * 60 * 1000; // 10 min

// Dashboard polling
export const POLL_MS = 15 * 1000;
export const ESCALATION_TICK_MS = 1000;

// Loan pre-qual assumptions
export const FOIR = 0.45; // 45% fixed obligation to income ratio
export const LOAN_RATE_MONTHLY = 0.0075; // ~9%/yr
export const LOAN_TENURE_MONTHS = 240; // 20yr
export const ASSUMED_DOWNPAYMENT_PCT = 0.2;

// Agent passcode gate (demo-grade only, NOT real security — see README)
// Hash is SHA-256 hex of the team passcode, checked client-side in gate.js via Web Crypto.
// The plaintext passcode is not stored anywhere in this repo — see README for how to rotate it.
export const AGENT_PASSCODE_HASH = "98e646848e7c955fe33a167e103b885c864189c046467fc280d9ed5ba9f33230";

// Canonical field list — reused by form rendering, payload building, and the dashboard.
// Never hand-retype field names elsewhere.
export const FIELDS = [
  { key: "name", label: "Full Name", type: "text", required: true },
  { key: "phone", label: "Phone Number", type: "tel", required: true },
  { key: "email", label: "Email", type: "email", required: false },
  { key: "property_type", label: "Property Type", type: "select", required: true,
    options: ["Apartment", "Villa", "Plot", "Commercial"] },
  { key: "configuration", label: "Configuration", type: "select", required: false,
    options: ["1BHK", "2BHK", "3BHK", "4BHK+", "NA"] },
  { key: "preferred_localities", label: "Preferred Localities", type: "text", required: true },
  { key: "budget_min", label: "Budget Min (₹)", type: "number", required: true },
  { key: "budget_max", label: "Budget Max (₹)", type: "number", required: true },
  { key: "purpose", label: "Purpose", type: "radio", required: true,
    options: ["End-use", "Investment"] },
  { key: "timeline", label: "Timeline", type: "select", required: true,
    options: ["0-3mo", "3-6mo", "6-12mo", "Exploring"] },
  { key: "monthly_income", label: "Monthly Income (₹)", type: "number", required: false },
  { key: "existing_emi", label: "Existing EMI (₹)", type: "number", required: false },
  { key: "language_pref", label: "Preferred Language", type: "select", required: false,
    options: ["English", "Hindi", "Kannada", "Telugu", "Tamil"] },
];

export const STATUS_FLOW = ["NEW", "CONTACTED", "SITE_VISIT", "NEGOTIATION", "WON", "LOST"];

export const LOST_REASONS = [
  "Budget mismatch",
  "Chose competitor",
  "Location not available",
  "Not ready to buy",
  "Unresponsive",
  "Other",
];
