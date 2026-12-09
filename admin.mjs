import { initializeApp, cert, deleteApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const [command, phone, arg] = process.argv.slice(2);
if (!['allow', 'revoke', 'enqueue'].includes(command) || !/^\+[1-9]\d{7,14}$/.test(phone || '')) {
  console.error('Usage: node admin.mjs allow +COUNTRYNUMBER --consent-confirmed | revoke +COUNTRYNUMBER | enqueue +COUNTRYNUMBER message.txt');
  process.exit(1);
}
if (command === 'allow' && arg !== '--consent-confirmed') throw new Error('Obtain consent first, then pass --consent-confirmed');
const app = initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)), databaseURL: process.env.FIREBASE_DATABASE_URL });
try {
  const root = getDatabase(app).ref(`bots/${process.env.OWNER_UID}`);
  const hash = createHash('sha256').update(phone).digest('hex');
  if (command === 'allow') {
    await root.child(`recipients/${hash}`).set({ phone, label: '', enabled: true, consentRecorded: true, updatedAt: Date.now() });
    console.log('Recipient allowed. Administrator must retain evidence of consent.');
  } else if (command === 'revoke') {
    await root.child(`recipients/${hash}`).set({ phone, label: '', enabled: false, consentRecorded: false, updatedAt: Date.now() });
    console.log('Recipient disabled.');
  } else {
    if (!arg) throw new Error('Provide a local UTF-8 message file');
    const message = (await readFile(arg, 'utf8')).trim();
    if (!message || message.length > 2000) throw new Error('Message must be 1-2000 characters');
    const job = root.child('jobs').push();
    await job.set({ recipient: phone, message, status: 'pending', notBefore: Date.now(), expiresAt: Date.now() + 86400000 });
    console.log(`Job created: ${job.key}`);
  }
} finally { await deleteApp(app); }
