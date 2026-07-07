// Alert channels only — no polling, no escalation math lives here.
let audioUnlocked = false;
let alertAudio = null;

function getAudio() {
  if (!alertAudio) alertAudio = new Audio("assets/sounds/alert.wav");
  return alertAudio;
}

// FP-4: browsers block Audio.play() until a user gesture. Call this from the agent's
// first click (e.g. the passcode submit button) to unlock playback for the session.
export function unlockAudio() {
  if (audioUnlocked) return;
  const a = getAudio();
  a.volume = 0;
  a.play().then(() => {
    a.pause();
    a.currentTime = 0;
    a.volume = 1;
    audioUnlocked = true;
  }).catch(() => { /* still locked; will retry silently on next real alert */ });
}

export function playAlertSound() {
  try {
    const a = getAudio();
    a.currentTime = 0;
    a.volume = 1;
    a.play().catch(() => {});
  } catch (_) { /* non-fatal — visual channel still fires */ }
}

export function requestNotificationPermission() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

// FP-5: Notification permission denied/unsupported degrades gracefully.
export function showBrowserNotification(title, body) {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, icon: "assets/img/favicon.svg" });
  } catch (_) { /* no-op */ }
}

// FP-6: navigator.vibrate may not exist (desktop, iOS Safari).
export function vibrateDevice(pattern = [200, 100, 200]) {
  if ("vibrate" in navigator) {
    try { navigator.vibrate(pattern); } catch (_) { /* no-op */ }
  }
}

const TOAST_META = {
  CALL_DUE: { cls: "amber", icon: "⏰", title: (n) => `Call ${n} now` },
  REMINDER1: { cls: "orange", icon: "🔥", title: (n) => `Reminder — ${n} still not called` },
  REMINDER2: { cls: "red", icon: "🚨", title: (n) => `INCOMPLETE TASK — ${n}` },
};

function ensureToastStack() {
  let stack = document.getElementById("toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "toast-stack";
    document.body.appendChild(stack);
  }
  return stack;
}

export function showToast(threshold, leadName, detail) {
  const meta = TOAST_META[threshold] || TOAST_META.CALL_DUE;
  const stack = ensureToastStack();
  const el = document.createElement("div");
  el.className = `toast ${meta.cls}`;
  el.innerHTML = `
    <div class="toast-ic">${meta.icon}</div>
    <div class="toast-body">
      <h4>${meta.title(leadName)}</h4>
      <p>${detail}</p>
    </div>
    <div class="toast-close">✕</div>
  `;
  el.querySelector(".toast-close").addEventListener("click", () => el.remove());
  stack.prepend(el);
  setTimeout(() => el.remove(), 8000);

  if (threshold === "REMINDER2") flashScreen();
}

function flashScreen() {
  let flash = document.getElementById("alert-flash");
  if (!flash) {
    flash = document.createElement("div");
    flash.id = "alert-flash";
    document.body.appendChild(flash);
  }
  flash.classList.remove("flash");
  // restart animation
  void flash.offsetWidth;
  flash.classList.add("flash");
}

// Fires all four channels for a given escalation threshold, once per call.
export function fireEscalationAlert(threshold, lead) {
  const detail = {
    CALL_DUE: "First-call window has elapsed — dial now.",
    REMINDER1: "5 minutes since inquiry with no logged call.",
    REMINDER2: "10 minutes since inquiry — this lead is going cold.",
  }[threshold];

  showToast(threshold, lead.name, detail);
  playAlertSound();
  showBrowserNotification(`Call ${lead.name} now`, detail);
  vibrateDevice(threshold === "REMINDER2" ? [200, 80, 200, 80, 200] : [200, 100, 200]);
}
