// Passcode gate only (US-7.1). Client-side session flag — NOT a real security boundary,
// see README. Dispatches "truestate:unlocked" so dashboard.js knows when to start polling.
import { AGENT_PASSCODE_HASH } from "./config.js";
import { unlockAudio } from "./notify.js";

const SESSION_KEY = "truestate_agent_unlocked";

const gateScreen = document.getElementById("gate-screen");
const appShell = document.getElementById("app-shell");
const gateForm = document.getElementById("gate-form");
const passcodeInput = document.getElementById("passcode-input");
const gateError = document.getElementById("gate-error");
const gateSubmit = document.getElementById("gate-submit");

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function unlock() {
  sessionStorage.setItem(SESSION_KEY, "1");
  gateScreen.classList.add("hidden");
  appShell.classList.add("show");
  document.dispatchEvent(new CustomEvent("truestate:unlocked"));
}

if (sessionStorage.getItem(SESSION_KEY) === "1") {
  unlock();
}

gateForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  unlockAudio(); // FP-4: unlock playback on this user gesture before any alert needs to fire

  gateSubmit.disabled = true;
  const hash = await sha256Hex(passcodeInput.value.trim());

  if (hash === AGENT_PASSCODE_HASH) {
    gateError.classList.remove("show");
    unlock();
  } else {
    gateError.textContent = "Incorrect passcode. Try again.";
    gateError.classList.remove("show");
    void gateError.offsetWidth;
    gateError.classList.add("show");
    passcodeInput.value = "";
    passcodeInput.focus();
  }
  gateSubmit.disabled = false;
});

document.getElementById("logout-btn")?.addEventListener("click", () => {
  sessionStorage.removeItem(SESSION_KEY);
  location.reload();
});
