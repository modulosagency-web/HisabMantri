import { reserveGate } from './rate-limit.mjs';
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import { initializeApp, cert, deleteApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import pino from 'pino';
import qr from 'qrcode-terminal';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash, createPrivateKey } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Personal, single-owner prototype. Never expose the Admin SDK to Flutter/web.
const pairMode = process.argv.includes('--pair');
const dashboardPairing = process.env.DASHBOARD_PAIRING === 'true';
let paused = false;
for (const key of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_DATABASE_URL', 'SESSION_ENCRYPTION_KEY', 'OWNER_UID']) {
  if (!process.env[key]) throw new Error(`Missing environment variable: ${key}`);
}
const owner = process.env.OWNER_UID;
if (/[.#$\[\]/]/.test(owner)) throw new Error('Invalid OWNER_UID');
const encKey = Buffer.from(process.env.SESSION_ENCRYPTION_KEY, 'base64');
if (encKey.length !== 32) throw new Error('SESSION_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
// BEGIN SAFE FIREBASE VALIDATOR
function loadFirebaseConfig(env) {
  const fail = code => { throw new Error(code); };
  let raw = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').replace(/^\uFEFF/, '').trim();
  if (!raw) fail('FB_JSON_EMPTY: Set FIREBASE_SERVICE_ACCOUNT_JSON in the workflow environment or repository secrets.');
  if (raw.startsWith('```')) fail('FB_JSON_CODE_FENCE: Paste only the JSON file content, without Markdown backticks.');
  let account;
  try { account = JSON.parse(raw); }
  catch { fail('FB_JSON_INVALID: Secret is not valid JSON. Paste the COMPLETE downloaded service-account file, not its filename or one field.'); }
  // Accept a JSON object accidentally encoded as one additional JSON string.
  if (typeof account === 'string') {
    try { account = JSON.parse(account); }
    catch { fail('FB_JSON_DOUBLE_ENCODED: Recopy the original service-account JSON object without wrapping it in quotes.'); }
  }
  if (!account || typeof account !== 'object' || Array.isArray(account)) {
    fail('FB_JSON_NOT_OBJECT: Secret must contain the complete service-account JSON object.');
  }
  if (account.apiKey || account.authDomain || account.appId) {
    fail('FB_WRONG_WEB_CONFIG: This is browser firebaseConfig, not a service-account key. Download it from Project settings > Service accounts.');
  }
  if (account.type !== 'service_account') {
    fail('FB_WRONG_ACCOUNT_TYPE: Expected type service_account. Download a Firebase Admin SDK service-account key.');
  }
  for (const name of ['project_id', 'client_email', 'private_key']) {
    if (typeof account[name] !== 'string' || !account[name].trim()) {
      fail(`FB_MISSING_${name.toUpperCase()}: Required field is absent or empty. Recopy the complete downloaded JSON file.`);
    }
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(account.client_email)) {
    fail('FB_EMAIL_INVALID: client_email is malformed. Recopy the original file without editing its fields.');
  }
  // JSON.parse normally decodes these already; normalize accidental double escaping.
  account.private_key = account.private_key.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n');
  if (!account.private_key.includes('-----BEGIN PRIVATE KEY-----') || !account.private_key.includes('-----END PRIVATE KEY-----')) {
    fail('FB_KEY_HEADERS_MISSING: private_key is incomplete or is not the original PEM private key. Download/re-copy the service-account JSON.');
  }
  let parsedKey;
  try { parsedKey = createPrivateKey(account.private_key); }
  catch { fail('FB_KEY_PEM_INVALID: private_key cannot be parsed. It may be truncated or edited. Download/re-copy the original JSON; do not manually rebuild it.'); }
  if (parsedKey.asymmetricKeyType !== 'rsa') {
    fail('FB_KEY_NOT_RSA: Expected the original Google service-account RSA private key.');
  }
  let url;
  try { url = new URL((env.FIREBASE_DATABASE_URL || '').trim()); }
  catch { fail('FB_DATABASE_URL_INVALID: Paste the Realtime Database HTTPS URL, not a console URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '') ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:firebaseio\.com|firebasedatabase\.app)$/.test(url.hostname)) {
    fail('FB_DATABASE_URL_INVALID: Expected an HTTPS Firebase Realtime Database root URL without a path or query.');
  }
  return { account, databaseURL: url.origin };
}
// END SAFE FIREBASE VALIDATOR
const firebase = loadFirebaseConfig(process.env);
let app;
try {
  app = initializeApp({ credential: cert(firebase.account), databaseURL: firebase.databaseURL });
} catch {
  throw new Error('FB_ADMIN_INIT_FAILED: JSON/key format passed local validation, but Admin SDK initialization failed. Check the original service-account file.');
}
console.log('Firebase credentials format validated. Checking network/database access next.');
const db = getDatabase(app);
const root = db.ref(`bots/${owner}`);
const runId = randomUUID();
const dir = await mkdtemp(join(tmpdir(), 'hm-wa-'));
const maxRuntime = Math.min(3300, Math.max(60, Number(process.env.MAX_RUNTIME_SECONDS || 3300))) * 1000;
const gap = Math.max(3600, Number(process.env.MESSAGE_GAP_SECONDS || 3600)) * 1000;
const started = Date.now();
let sock, connected = false, stopping = false, locked = false, sessionInvalid = false, leaseTimer, backupTimer;
let persistChain = Promise.resolve();
let lastSessionDigest = '';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hashPhone = phone => createHash('sha256').update(phone).digest('hex');
const indiaDay = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
let connectionState = 'offline';
const publicStatus = async status => {
  connectionState = status;
  await root.child('status').set({ connection: status, paused, runId, updatedAt: Date.now(), startedAt: started, endsAt: started + maxRuntime });
};

function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encKey, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
function decrypt(value) {
  const decipher = createDecipheriv('aes-256-gcm', encKey, Buffer.from(value.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
}
async function saveSessionNow() {
  if (sessionInvalid || !locked) return;
  const files = {};
  for (const name of (await readdir(dir)).sort()) {
    if (name.endsWith('.json')) files[name] = (await readFile(join(dir, name))).toString('base64');
  }
  if (files['creds.json']) {
    const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex');
    if (digest === lastSessionDigest) return;
    await root.child('private/session').set(encrypt(files));
    lastSessionDigest = digest;
  }
}
function persistSession() {
  persistChain = persistChain.then(saveSessionNow);
  return persistChain;
}
async function renewLease() {
  const now = Date.now();
  const result = await root.child('private/lease').transaction(current => {
    if (current && current.runId !== runId && current.expiresAt > now) return;
    return { runId, expiresAt: now + 90000 };
  });
  locked = result.committed;
  if (!locked) throw new Error('Another worker owns this bot');
}
async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState(dir);
  sock = makeWASocket({ auth: state, logger: pino({ level: 'silent' }), markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', () => {
    saveCreds().then(() => persistSession()).catch(() => { stopping = true; console.error('Session persistence failed; stopping.'); });
  });
  sock.ev.on('connection.update', async update => {
    try {
      if (update.qr) {
        if (pairMode) {
          console.log('Scan on YOUR PRIVATE terminal: WhatsApp > Linked devices > Link a device.');
          qr.generate(update.qr, { small: true });
        } else if (dashboardPairing) {
          await root.child('pairing').set({ qr: update.qr, expiresAt: Date.now() + 45000 });
          await publicStatus('awaiting_qr');
        } else {
          console.error('Session requires login. Run npm run pair on your own computer. QR is NOT printed in Actions.');
          stopping = true;
        }
      }
      if (update.connection === 'open') {
        connected = true;
        await root.child('pairing').remove();
        await persistSession();
        await publicStatus('connected');
        console.log('WhatsApp connected.');
        if (pairMode) {
          console.log('Pairing complete. Saving session for 15 seconds; no messages sent in pairing mode.');
          setTimeout(() => { stopping = true; }, 15000);
        }
      }
      if (update.connection === 'close') {
        connected = false;
        await root.child('pairing').remove();
        await publicStatus('disconnected');
        const code = update.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          sessionInvalid = true;
          await persistChain.catch(() => {});
          await root.child('private/session').remove();
          console.error('Logged out. Pair locally again.');
          stopping = true;
        } else if (!stopping) {
          await sleep(5000);
          if (!stopping) await connect();
        }
      }
    } catch {
      console.error('Connection/session operation failed; stopping.');
      stopping = true;
    }
  });
  // Best-effort STOP handling for direct phone-number JIDs (not all LID cases).
  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const m of messages || []) {
      if (m.key?.fromMe) continue;
      const jid = m.key?.remoteJidAlt?.endsWith('@s.whatsapp.net') ? m.key.remoteJidAlt : m.key?.remoteJid;
      if (!jid?.endsWith('@s.whatsapp.net')) continue;
      const text = m.message?.conversation || m.message?.extendedTextMessage?.text || '';
      if (!['stop', 'unsubscribe', 'band', 'band karo'].includes(text.trim().toLowerCase())) continue;
      const key = hashPhone('+' + jid.split('@')[0]);
      try {
        const recipient = root.child(`recipients/${key}`);
        if ((await recipient.get()).exists()) await recipient.update({ enabled: false, optedOutAt: Date.now() });
      } catch { stopping = true; }
    }
  });
}
async function processOne() {
  if (!connected || !locked || pairMode || stopping || paused) return;
  await renewLease(); // Must succeed before claiming ANY message.
  const jobs = await root.child('jobs').orderByChild('status').equalTo('pending').limitToFirst(50).get();
  for (const [id, job] of Object.entries(jobs.val() || {})) {
    if (!connected || stopping) return;
    if (job.notBefore > Date.now()) continue;
    const jobRef = root.child(`jobs/${id}`);
    const valid = /^\+[1-9]\d{7,14}$/.test(job.recipient || '') && typeof job.message === 'string' && job.message.length > 0 && job.message.length <= 2000 && Number.isFinite(job.expiresAt);
    if (!valid || job.expiresAt <= Date.now()) {
      await jobRef.update({ status: 'cancelled', reason: 'invalid_or_expired', updatedAt: Date.now() });
      continue;
    }
    const phoneHash = hashPhone(job.recipient);
    // Database rules require a separately provisioned administrator allowlist.
    const allowed = (await root.child(`recipients/${phoneHash}`).get()).val();
    if (!allowed || allowed.enabled !== true || allowed.consentRecorded !== true) {
      await jobRef.update({ status: 'blocked', reason: 'recipient_not_allowed', updatedAt: Date.now() });
      continue;
    }
    const claim = await jobRef.transaction(current => {
      if (!current || current.status !== 'pending') return;
      return { ...current, status: 'processing', runId, updatedAt: Date.now() };
    });
    if (!claim.committed) continue;
    // Job payloads are immutable to app clients; send the claimed snapshot.
    const claimed = claim.snapshot.val();
    const now = Date.now(), day = indiaDay();
    // One atomic gate covers BOTH global interval and per-recipient daily limit.
    // Reservation counts even if sending fails: deliberately conservative.
    const reservation = await root.child('private/dispatchGate').transaction(current =>
      reserveGate(current, { now, day, phoneHash, id, gap })
    );
    if (!reservation.committed) {
      await jobRef.update({ status: 'pending', runId: null, updatedAt: Date.now() });
      continue;
    }
    await root.child('limits').set({ nextAllowedAt: now + gap, updatedAt: Date.now() });
    // Verify connection/lease and expiry after the reservation. Never automatically
    // retry a job once sendMessage may have been called: delivery can be uncertain.
    try {
      await renewLease();
      const latestAllowed = (await root.child(`recipients/${phoneHash}`).get()).val();
      const latestControls = (await root.child('controls').get()).val();
      if (!connected || stopping || latestControls?.paused || !latestAllowed?.enabled || !latestAllowed?.consentRecorded || claimed.expiresAt <= Date.now()) throw new Error('unavailable');
      const result = await sock.sendMessage(`${claimed.recipient.slice(1)}@s.whatsapp.net`, { text: claimed.message });
      await persistSession();
      await jobRef.update({ status: 'submitted', whatsappMessageId: result?.key?.id || null, message: null, recipient: null, updatedAt: Date.now() });
      console.log('One reminder submitted. Delivery is not confirmed by this prototype.');
    } catch {
      await jobRef.update({ status: 'uncertain', message: null, recipient: null, updatedAt: Date.now() });
      console.error('Submission uncertain; manual review required. No automatic resend.');
    }
    return;
  }
}

// Safe diagnostics: never print the raw SDK error/message, token, key, or URL.
let startupStage = 'initializing';
function stage(name) { startupStage = name; console.log(`STEP: ${name}`); }
async function withDeadline(promise, ms = 45000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('HM_OPERATION_TIMEOUT')), ms);
    })]);
  } finally { clearTimeout(timer); }
}
function safeFailure(error, where) {
  const text = String(error?.message || '').toLowerCase();
  const code = String(error?.code || error?.errorInfo?.code || '').toLowerCase();
  if (text.includes('another worker owns')) return 'WORKER_BUSY: Another worker holds this bot lease. Stop the duplicate run or wait for the lease to expire.';
  if (text.includes('hm_operation_timeout')) return 'OPERATION_TIMEOUT: This step exceeded 45 seconds. Check database existence/URL, network and service-account access.';
  if (where === 'session_decrypt') return 'SESSION_DECRYPT_FAILED: Saved session could not be decrypted or restored. Keep the original encryption key, or unlink on your phone and remove ONLY the saved private/session before re-pairing.';
  if (text.includes('invalid_grant') || text.includes('invalid jwt') || text.includes('invalid signature')) return 'AUTH_TOKEN_REJECTED: Google rejected the service-account token. Verify the key is active and belongs to this account; replace any revoked, mismatched or edited key.';
  if (code.includes('permission') || text.includes('permission_denied') || text.includes('permission denied') || text.includes('insufficient permission')) return 'DATABASE_PERMISSION_DENIED: Check service-account IAM permissions and the database project. Admin SDK access is not fixed by making browser database rules public.';
  if (where === 'firebase_auth') return 'FIREBASE_AUTH_FAILED: Could not obtain a Google access token. Check active service-account/key status. Correct JSON format alone does not prove credentials are authorized.';
  if (text.includes('no saved session')) return 'PAIRING_REQUIRED: Enable DASHBOARD_PAIRING=true or run local pairing.';
  if (where === 'database_lease' || where === 'session_read' || where === 'queue_recovery' || where === 'status_write') return 'DATABASE_ACCESS_FAILED: Verify Realtime Database exists, the URL matches its console URL, and the service account has access to that project.';
  return 'WORKER_OPERATION_FAILED: Review the reported STEP. No raw exception is printed to protect credentials.';
}

process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });
try {
  stage('firebase_auth');
  await withDeadline(app.options.credential.getAccessToken());
  console.log('AUTH_OK: Google accepted the service-account credentials.');
  stage('database_lease');
  await withDeadline(renewLease());
  console.log('DATABASE_OK: Bot lease acquired.');
  leaseTimer = setInterval(() => {
    renewLease().then(() => publicStatus(connectionState)).catch(() => { locked = false; stopping = true; });
  }, 20000);
  stage('session_read');
  const saved = (await withDeadline(root.child('private/session').get())).val();
  if (saved) {
    stage('session_decrypt');
    for (const [name, value] of Object.entries(decrypt(saved))) {
      if (!/^[a-zA-Z0-9_.@-]+\.json$/.test(name)) throw new Error('Unsafe session filename');
      await writeFile(join(dir, name), Buffer.from(value, 'base64'), { mode: 0o600 });
    }
  } else if (!pairMode && !dashboardPairing) throw new Error('No saved session: pair on your own computer first');
  // Previous worker may have crashed after a send. Do NOT resend processing jobs.
  stage('queue_recovery');
  const previous = await withDeadline(root.child('jobs').orderByChild('status').equalTo('processing').get());
  for (const [id] of Object.entries(previous.val() || {})) {
    await root.child(`jobs/${id}`).update({ status: 'uncertain', message: null, recipient: null, updatedAt: Date.now() });
  }
  stage('status_write');
  await withDeadline(publicStatus('connecting'));
  stage('whatsapp_connect');
  await connect();
  backupTimer = setInterval(() => { persistSession().catch(() => { stopping = true; }); }, 5000);
  stage('queue_loop');
  while (!stopping && Date.now() - started < maxRuntime) {
    paused = (await root.child('controls/paused').get()).val() === true;
    const commands = await root.child('commands').orderByChild('status').equalTo('pending').limitToFirst(10).get();
    for (const [id, command] of Object.entries(commands.val() || {})) {
      const commandRef = root.child(`commands/${id}`);
      if (command.createdAt < Date.now() - 120000 || command.action !== 'logout') {
        await commandRef.update({ status: 'expired' });
        continue;
      }
      await commandRef.update({ status: 'done' });
      stopping = true;
      sessionInvalid = true;
      await persistChain.catch(() => {});
      await root.child('private/session').remove();
      // Local credentials are discarded too; fallback: unlink from phone if offline.
      try { if (connected) await sock.logout(); } catch {}
      await publicStatus('logged_out');
    }
    if (!stopping) await processOne();
    await sleep(5000);
  }
} catch (error) {
  // No raw SDK errors or request payloads: these can contain credentials/PII.
  console.error(`FAILED_STEP: ${startupStage}`);
  console.error(safeFailure(error, startupStage));
  process.exitCode = 1;
} finally {
  stopping = true;
  clearInterval(leaseTimer);
  clearInterval(backupTimer);
  try { if (locked) await persistSession(); } catch { process.exitCode = 1; }
  try { sock?.end(undefined); } catch {}
  if (locked) {
    try {
      await root.child('pairing').remove();
      await publicStatus(sessionInvalid ? 'logged_out' : 'offline');
      await root.child('private/lease').transaction(current => current?.runId === runId ? null : undefined);
    } catch {}
  }
  await rm(dir, { recursive: true, force: true });
  await deleteApp(app);
  // Some socket timers may linger after end(). Auth has already been flushed.
  process.exit(process.exitCode || 0);
}
