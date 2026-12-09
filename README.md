# HisabMantri Control Center v0.2

A Firebase-configured HTML dashboard plus a finite-duration WhatsApp Web worker for a SINGLE trusted administrator. **This is an unofficial integration prototype, not an official WhatsApp API service, permanent Actions server, or production-certified messaging system.**

## What is built

- Self-contained `dashboard/index.html`: white/evergreen responsive design; Firebase Email/Password sign-in; live worker heartbeat; private QR display; queue creation/filter/cancel; consented recipient administration; pause/resume; unlink request; setup instructions.
- `.github/workflows/main.yml`: manual worker run (~55 minutes maximum); restores encrypted session or publishes a fresh login QR to your authenticated admin dashboard.
- `.github/workflows/pages.yml`: optional manual GitHub Pages deployment of ONLY the public dashboard HTML.
- `worker.mjs`: Baileys transport; server-side Firebase Admin connection; encrypted linked-device auth snapshot; durable rate-limit state; queue claims; conservative uncertain-send handling.
- `database.rules.json`: admin-allowlisted access; no browser access to encrypted session credentials or worker lease.
- Source, dependency lock, build script and test results.

**What is NOT built:** automatic GitHub workflow start from the dashboard, a runtime-limit bypass, Flutter app integration, an automatic due-date engine reading your local ledger, payment verification, guaranteed delivery/receipt tracking, a multi-shop SaaS, or a fully managed compliance system.

## 1. Firebase setup (your project config is already in the HTML)

Project: `hisabmantri-fe57a`.

1. Firebase Console → Authentication → Sign-in method → enable **Email/Password**.
2. Authentication → Users → Add user. Create YOUR private admin account; choose a strong password.
3. Copy the new user's UID.
4. Realtime Database → Data: create the path `admins/YOUR_UID` with **boolean** value `true` (NOT the string `"true"`). Use the console, not the public dashboard, to provision administrators. Do not overwrite your whole existing database.
5. Realtime Database → Rules: publish the complete supplied `database.rules.json`. Never enable public `.read` or `.write`.
6. Authentication → Settings → Authorized domains: add your hosted dashboard hostname (no path). For local testing use `localhost` as appropriate.

The administrator path is a separate trusted allowlist. A normal Firebase user or someone who knows your public web config does NOT gain admin access. Browser reads are limited to that administrator's own bot paths. `/private` stays inaccessible to browser clients, including the administrator; server-side Admin SDK credentials bypass rules and must be protected separately.

**All apps logged in with this owner's credentials have administrator powers. Do not ship this account's password in Flutter or give it to staff.** Use a separate limited-role app backend/rules design before multi-user rollout.

The web API key/project ID are public identifiers. They are not service-account credentials. Analytics is intentionally disabled.

## 2. Upload files to your repository

Upload the CONTENTS of this package to the repository root. Preserve the hidden `.github` folder and workflow paths. Do not upload local credentials, auth files, environment files or node_modules.

```
.github/workflows/main.yml
.github/workflows/pages.yml
dashboard/index.html
dashboard/template.html
dashboard/src/dashboard.js
worker.mjs
rate-limit.mjs
admin.mjs
package.json
package-lock.json
database.rules.json
build-dashboard.mjs
README.md
```

## 3. Add worker secrets

Repository Settings → Environments → create `whatsapp`. Add environment secrets:

| Secret | Value |
| --- | --- |
| FIREBASE_SERVICE_ACCOUNT_JSON | Complete Firebase service-account JSON; never put this in HTML or Git |
| FIREBASE_DATABASE_URL | `https://hisabmantri-fe57a-default-rtdb.asia-southeast1.firebasedatabase.app` |
| OWNER_UID | EXACT UID of the admin user you provisioned |
| SESSION_ENCRYPTION_KEY | Base64-encoded random 32-byte key; keep it stable across runs |

Generate the session encryption key ON YOUR OWN COMPUTER, e.g. with `openssl rand -base64 32`. Store the result directly as a secret and in a password manager; do not print it into Actions logs or chat. A new key cannot decrypt an old session. If you lose the key, unlink the device and clear the saved session via Firebase Console before pairing again.

Create/download a service-account credential via your Firebase/Google Cloud project settings. Prefer a dedicated account with only required Realtime Database permissions; do not grant project Owner unnecessarily. Do not send the JSON to an assistant or put it in the browser. For production, replace long-lived keys with workload identity where practical.

Protect repository write access and the `whatsapp` environment with appropriate approvals. Any code running in this job can access its secrets; database rules do not constrain an Admin SDK key.

## 4. Host/open the dashboard

### GitHub Pages

1. Repository Settings → Pages → Source: **GitHub Actions** (availability depends on repository/account plan).
2. Actions → **Publish control-center dashboard** → Run workflow.
3. Open its deployment URL. Add that hostname to Firebase Auth authorized domains.

The Pages workflow uploads only `dashboard/index.html`, never server credentials or worker source. The HTML itself is public; account protection and Firebase rules secure the data. Public hosting is NOT a replacement for administrator access controls. A stolen admin account can view live login QRs and send permitted queued messages, so protect it carefully.

### Other hosting/local

Upload `dashboard/index.html` to a static HTTPS host, or locally:

```bash
python3 -m http.server 8090 --directory dashboard
```

Open `http://localhost:8090`. Do not double-click a `file://` URL. The HTML bundles Firebase and QR code libraries; no CDN scripts/fonts are required, but it DOES require network access to Firebase for live mode. Arena's file viewer blocks network; use the live server preview or actual hosting for sign-in.

Click **Explore the read-only demo** (or add `?demo=1`) to preview the UI without credentials. Demo actions do NOT write to Firebase or send WhatsApp messages. Do not confuse demo metrics with a real connection.

## 5. Pair WhatsApp from the dashboard

1. Sign in using the Firebase admin email/password.
2. Verify the UID in Setup & security matches the Actions `OWNER_UID`.
3. Run **HisabMantri WhatsApp worker (prototype)** in Actions.
4. Open the dashboard's WhatsApp connection page. With no valid saved session, the worker publishes a private login QR to `bots/UID/pairing`.
5. On your phone: WhatsApp → Linked devices → Link a device → scan the dashboard QR.
6. Wait for **Connected**. QR data is removed on connection/clean shutdown; expired QRs are hidden in the UI. If the runner is forcibly killed, expired QR data may remain in Firebase until the next cleanup—only the allowed admin can read it.

No QR is printed into Actions logs. The dashboard's QR renderer runs locally; it does not send your QR to an image-generation website.

The worker saves session files encrypted with AES-256-GCM under `bots/UID/private/session`, which browser rules deny. An attacker with both server credentials and encryption key can recover the session; encryption does not remove the need to protect secrets.

## 6. Test a message responsibly

Start with YOUR OWN WhatsApp number. In Recipients:

1. Add a full international number (e.g. `+91` followed by your actual number), label and consent assertion.
2. In Send a reminder, select it, enter a policy-permitted test message and confirm permission.
3. Leave Send after empty for now; expiry defaults to 24 hours.
4. Add to queue and watch status.

`pending` → `processing` → `submitted` means the send call returned, **not confirmed delivery**. `uncertain` means delivery is ambiguous; this worker intentionally does not automatically retry it. Sending/rate-limit failures count conservatively against the attempt limits.

Changes to local Flutter salary/khata data are NOT connected to this queue yet. The worker cannot know a payment was made unless the queue is cancelled/updated through a trusted integration. This dashboard can cancel jobs still `pending`; it cannot unsend an in-flight message. A network retry retains a fixed request ID until it is reconciled.

Scheduling in this dashboard means a `notBefore` timestamp, not a guaranteed exact-time send. The worker must be running and an eligible rate-limit slot must exist. New jobs can be scheduled within the next 24 hours, expiring at most 48 hours from creation.

## 7. Controls and recipient opt-outs

- Pause/resume is persistent in Firebase and checked before submission; an already-submitted message cannot be recalled.
- Disable a recipient immediately when they opt out. Re-enable only after renewed permission.
- The worker has best-effort handling for exact incoming STOP/UNSUBSCRIBE/BAND/BAND KARO text on direct phone-number JIDs. Some LID-addressed messages or alternate formats may not resolve. Monitor replies and use manual Disable; do not rely on this as complete opt-out automation.
- Unlink session sends a short-lived command to the running worker. It deletes the saved session, attempts WhatsApp logout, then stops. Run the workflow again to get a fresh QR.
- If the worker is offline or logout is uncertain, use WhatsApp → Linked devices on your PHONE to revoke the device. Old logout commands expire after two minutes.
- Dashboard Sign out only signs out the browser; it does not unlink WhatsApp.

## 8. Rate limits, retries and retention

- One attempt/reservation per recipient per **India calendar day**.
- At least one hour between outgoing reminder attempts globally.
- Gate + lease use Firebase transactions; state survives runner restarts.
- Submissions with ambiguous outcomes are never blindly retried. Crash-left `processing` jobs become `uncertain` next run. This favors fewer duplicates over guaranteed delivery; exactly-once delivery is not promised.
- QR reads and all administrator mutations require both Firebase Auth and `admins/UID = true`.
- The dashboard displays at most 200 recent jobs; counters reflect those loaded jobs, not lifetime totals.
- Queue scanning is a small-volume prototype (50 pending jobs per pass), not a fair/high-scale queue.
- Recipient numbers/labels, consent assertions, pending message payloads, session data and rate-limit records ARE stored. Submitted/uncertain payloads are scrubbed; old cancelled/blocked job data needs manual retention cleanup or a future retention task. This is not a zero-storage setup.

## 9. Runtime and policy limitations

No keep-alive or self-restarting workflow chain bypasses Actions limits. The worker exits around 55 minutes, with a 65-minute workflow timeout including setup. Offline worker = delayed queue. Stale heartbeats show Offline after 90 seconds (or after the worker window ends). Optional commented schedule is intermittent, not permanent hosting. Use a persistent service for real continuous availability.

Baileys is unofficial WhatsApp Web automation. Account restrictions, broken sessions and protocol changes are possible; low volume is not a guarantee against restrictions. Consent and all applicable WhatsApp restrictions still matter, including debt collection/lending restrictions. Do not use this transport to evade them. Official WhatsApp Business Platform is recommended for a supported production integration.

Firebase quotas and Actions minutes still apply. No lifetime-free or uninterrupted-service promise is made.

## 10. Development and checks

Node.js 22 is required for the worker:

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm test
npm run build:dashboard
```

`dashboard/index.html` is already built. Rebuild after editing `dashboard/src/dashboard.js` or `dashboard/template.html`. The public Firebase configuration is in the JS source, not a secret.

Verification performed in the workspace:

- Dependency resolution and actual Baileys/Firebase imports.
- JavaScript syntax checks and self-contained dashboard bundling.
- Desktop/mobile browser tests for login rendering, five tabs, queue filtering, demo mutation guards, demo exit, and mobile overflow.
- Six unit tests for global cooldown, daily per-recipient caps, next-day behavior and transaction-state immutability. Database rules are supplied but have not been deployed or emulator-tested in this workspace.

**No authenticated test against your real Firebase project, no real QR login and no live WhatsApp delivery were performed.** You have supplied public config, not admin credentials; those setup steps must be completed in your own consoles.
