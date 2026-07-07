# TruEstate Lead-Capture CRM

Two static pages (`index.html` customer form, `agent.html` agent CRM) backed by a Google
Apps Script Web App writing to a Google Sheet. Built from `TruEstate_CRM_Backlog.md`.

## Architecture

```
[Customer Browser: index.html] --POST {lead}--> [Apps Script Web App] <--> [Google Sheet: Leads]
                                                          ^  GET ?action=list
[Agent Browser: agent.html] ------------------------------┘
   ├─ poll every 15s
   ├─ escalation engine (2 / 5 / 10 min timers, client-side, from created_at)
   └─ notify: banner + sound + Notification API + Vibration API
```

## Setup

### 1. Google Sheet + Apps Script backend

1. Create a Google Sheet (e.g. `TruEstate-CRM-DB`).
2. Extensions → Apps Script. Paste the contents of `apps-script/Code.gs`.
3. Run `setupSheet` once (from the Apps Script editor) to create the `Leads` tab with the
   correct header row. Run `seedDummyLeads` once to get 3 test rows at 0/4/11 minutes old.
4. Deploy → New deployment → **Web app** → Execute as **Me**, Access **Anyone**. Copy the URL.
5. (Optional) Triggers → add a time-driven trigger for `sendEscalationEmails`, every minute.

### 2. Frontend config

Edit `assets/js/config.js`:
- `APPS_SCRIPT_URL` — paste the Web App URL from step above.
- `AGENT_PASSCODE_HASH` — SHA-256 hex of your chosen agent passcode. The plaintext passcode
  is intentionally not written anywhere in this repo — only its hash. To set or rotate it,
  compute the new hash (e.g. in a browser console:
  `crypto.subtle.digest('SHA-256', new TextEncoder().encode('yourpasscode'))` → hex-encode)
  and paste it in.

### 3. Deploy to GitHub Pages

1. Push this repo to GitHub.
2. Repo → Settings → Pages → Source: `main` / root.
3. Visit `https://<user>.github.io/<repo>/` for the form, `/agent.html` for the dashboard.

## Known limitations (by design, for a demo build)

- **Agent passcode gate is client-side only** (`assets/js/gate.js`). It deters casual access
  via a `sessionStorage` flag but is not a real security boundary — anyone with dev tools can
  bypass it. A real V2 needs the gate enforced inside Apps Script (validate a server-side
  token before returning leads).
- **Lead scoring / financeable budget are heuristics** (Backlog §8), not a real underwriting
  or valuation model. `scoring.js` has a `TODO(valuation-api)` marker where TruEstate's
  TruEstimate valuation API would plug in.
- **Escalation timers are client-side**, computed from the server-provided `created_at` to
  avoid clock-skew (FP-3). The optional `sendEscalationEmails` trigger is the only
  server-side enforcement.
- **Single default agent** — no multi-agent assignment in this MVP.

## Debug helper

Agent dashboard has a **⏱ Time Machine** button that injects 3 local-only leads at 0 / 4 / 11
minutes old, so you can see all three escalation colors (amber/orange/red) immediately without
waiting for real timers. These are not sent to the backend.

## Failure points handled (Backlog §10)

| # | Issue | Handled by |
|---|---|---|
| FP-1 | CORS preflight | POST body sent as `text/plain`, parsed server-side (`api.js`, `Code.gs`) |
| FP-2 | Race on reminder guards | `LockService.getScriptLock()` around `updateLead_` |
| FP-3 | Clock skew | Escalation computed from server `created_at`, never client time |
| FP-4 | Audio autoplay block | `unlockAudio()` fired on the gate submit click (`gate.js`) |
| FP-5 | Notification denied | Feature-detected, degrades to visual+sound+vibration |
| FP-6 | Vibration unsupported | Guarded with `'vibrate' in navigator` |
| FP-7 | Sheet concurrency | `LockService` around append too |
| FP-8 | Apps Script quotas | 15s poll, paused on hidden tab (`visibilitychange`) |
| FP-9 | Injection / dirty input | All rendering uses `textContent`-safe escaping, never `innerHTML` on user text |
| FP-10 | GitHub Pages base path | All asset paths are relative (`assets/...`, not `/assets/...`) |
| FP-11 | Lost data on network fail | Form only resets after `{ok:true}`; error state keeps entered data |
| FP-12 | Phone/budget parsing | Non-digits stripped before validation |
