import { initializeApp } from 'firebase/app';
import { getAuth, setPersistence, browserSessionPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { getDatabase, ref, onValue, get, set, update, push, query, limitToLast } from 'firebase/database';
import QRCode from 'qrcode';

const firebaseConfig = {
  apiKey: 'AIzaSyBcWbbeS1qMHE3ztGxgQppFpbBtkxld1Kg',
  authDomain: 'hisabmantri-fe57a.firebaseapp.com',
  databaseURL: 'https://hisabmantri-fe57a-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'hisabmantri-fe57a',
  storageBucket: 'hisabmantri-fe57a.firebasestorage.app',
  messagingSenderId: '337012649085',
  appId: '1:337012649085:web:ecf4d8f06b135cce59d514'
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id);
const icons = {
 grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 link:'<path d="m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0) scale(.9)"/>',
 list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
 settings:'<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
 database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 send:'<path d="m21 3-6 18-4-8-8-4 18-6ZM11 13l10-10"/>',
 shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9S4 17 4 12V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
 message:'<path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5Z"/><path d="M8 10h8M8 14h5"/>',
 qr:'<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/><path d="M7 7h3v3H7ZM14 7h3v3h-3ZM7 14h3v3H7ZM14 14h1M18 14v4h-4"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
 menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'
};
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[el.dataset.icon] || ''}</svg>`; });
const escape = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const indiaDate = ms => ms ? new Intl.DateTimeFormat('en-IN', { day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata' }).format(new Date(ms)) : '—';
const indiaDay = ms => new Date(ms + 330 * 60000).toISOString().slice(0,10);
const phoneHash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(x => x.toString(16).padStart(2,'0')).join('');
let demo = false, user = null, admin = false, online = false, jobs = {}, recipients = {}, status = {}, controls = {}, pairing = null, limits = {}, unsub = [], currentTab = 'overview', toastTimer, authVersion = 0, submission = null;
const connectionHome = $('connectionCard').parentElement, composeHome = $('composeCard').parentElement;
function toast(message, error = false) { $('toast').textContent=message; $('toast').className='toast'+(error?' error':''); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),6500); }
function errorMessage(error) {
 const code = String(error?.code || '').toLowerCase();
 if (code.includes('permission')) return 'Access denied. Check admins/YOUR_UID = true and publish the supplied database rules.';
 if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email or password is incorrect.';
 if (code.includes('operation-not-allowed')) return 'Enable Email/Password in Firebase Authentication.';
 if (code.includes('unauthorized-domain')) return 'Add this hostname to Firebase Authentication authorized domains.';
 if (code.includes('too-many-requests')) return 'Too many requests. Please wait and try again.';
 if (code.includes('network')) return 'Network unavailable. Check your connection and try again.';
 if (code.includes('api-key')) return 'Firebase API key rejected. Check your project and key restrictions.';
 return 'Request failed. Check Firebase configuration, network access and account permissions.';
}
function guard() {
 if(demo) { toast('Read-only demo: no data is written and no messages are sent.'); return false; }
 if(!user || !admin) { toast('Administrator access is required.',true); return false; }
 if(!online) { toast('Firebase is offline. Reconnect before making changes.',true); return false; }
 return true;
}
const path = suffix => ref(db, `bots/${user.uid}/${suffix}`);
function clearSubscriptions() { unsub.forEach(fn=>fn()); unsub=[]; }
function showWorkspace() {
 $('login').classList.add('hidden'); $('workspace').classList.remove('hidden'); $('demoBanner').classList.toggle('hidden',!demo);
 $('profileEmail').textContent=demo?'Demo administrator':(user?.email || 'Administrator');
 $('avatar').textContent=demo?'HM':(user?.email || 'HM').slice(0,2).toUpperCase();
 $('ownerUid').textContent=demo?'Demo only — sign in to see your UID':(user?.uid || '');
 $('configDisplay').textContent=`Project: ${firebaseConfig.projectId}\nDatabase: ${firebaseConfig.databaseURL}\nAuth: ${firebaseConfig.authDomain}`;
 render();
}
const tabText = {
 overview:['A clear view of everything.','Your connection, reminders and next steps. All in one place.','Overview'],
 connection:['Your number. Your connection.','Pair privately and keep an eye on worker availability.','WhatsApp connection'],
 queue:['Every reminder, accounted for.','Review requests before they leave your workspace.','Message queue'],
 recipients:['People, not a mailing list.','Keep permission clear and respect every opt-out.','Recipients'],
 setup:['A secure foundation.','A few deliberate steps to connect your workspace.','Setup & security']
};
function tab(name) {
 if(!tabText[name]) return;
 currentTab=name;
 document.querySelectorAll('.view').forEach(v=>v.classList.toggle('hidden',v.id !== `view-${name}`));
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));
 const [title,subtitle,crumb]=tabText[name]; $('pageTitle').textContent=title;$('pageSubtitle').textContent=subtitle;$('breadcrumb').textContent=crumb;
 (name==='connection'?$('connectionSlot'):connectionHome).appendChild($('connectionCard'));
 (name==='queue'?$('composeSlot'):composeHome).prepend($('composeCard'));
 $('sidebar').classList.remove('open');
}
function tableHtml(items, full=false) {
 if(!items.length) return '<div class="empty">No reminders here yet. Add an opted-in recipient to get started.</div>';
 return `<table><thead><tr><th>RECIPIENT / JOB</th><th>STATUS</th><th>ACTIVITY · IST</th>${full?'<th>ACTION</th>':''}</tr></thead><tbody>${items.map(([id,j])=>`<tr><td title="${escape(id)}">${escape(j.recipient || ('Job '+id.slice(-7)))}</td><td><span class="tag ${['pending','processing','submitted','uncertain','blocked','cancelled'].includes(j.status)?j.status:''}">${escape(j.status)}</span></td><td>${escape(indiaDate(j.updatedAt || j.notBefore))}</td>${full?`<td>${j.status==='pending'?`<button class="text-link" data-cancel="${escape(id)}">Cancel</button>`:'—'}</td>`:''}</tr>`).join('')}</tbody></table>`;
}
function renderTables() {
 const items = Object.entries(jobs).sort((a,b)=>(b[1].updatedAt||b[1].notBefore||0)-(a[1].updatedAt||a[1].notBefore||0));
 $('recentTable').innerHTML=tableHtml(items.slice(0,5));
 const filter=$('queueFilter').value;
 $('queueTable').innerHTML=tableHtml(filter==='all'?items:items.filter(([,j])=>j.status===filter),true);
 const contacts=Object.entries(recipients);
 $('recipientTable').innerHTML=contacts.length?`<table><thead><tr><th>RECIPIENT</th><th>PERMISSION</th><th>ACTION</th></tr></thead><tbody>${contacts.map(([id,r])=>`<tr><td><strong>${escape(r.label||'Recipient')}</strong><div class="small">${escape(r.phone)}</div></td><td><span class="tag ${r.enabled && r.consentRecorded?'submitted':'cancelled'}">${r.enabled && r.consentRecorded?'Enabled':'Disabled'}</span></td><td><button class="text-link" data-recipient="${escape(id)}">${r.enabled?'Disable':'Enable'}</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty">No recipients yet. Add someone only after they opt in.</div>';
 const selected=$('recipientSelect').value;
 $('recipientSelect').innerHTML='<option value="">Choose an enabled recipient</option>'+contacts.filter(([,r])=>r.enabled && r.consentRecorded).map(([id,r])=>`<option value="${escape(id)}">${escape(r.label||r.phone)} · ${escape(r.phone)}</option>`).join('');
 if(recipients[selected]?.enabled) $('recipientSelect').value=selected;
 $('statPending').textContent=items.filter(([,j])=>j.status==='pending').length;
 $('statSubmitted').textContent=items.filter(([,j])=>j.status==='submitted' && indiaDay(j.updatedAt||0)===indiaDay(Date.now())).length;
 $('statRecipients').textContent=contacts.filter(([,r])=>r.enabled&&r.consentRecorded).length;
}
function renderStatus() {
 $('dbStatus').textContent=demo?'Demo data':online?'Firebase live':'Firebase offline'; $('dbDot').className='dot'+(online?' on':'');
 const age=Date.now()-(status.updatedAt||0);
 const live=online && age<90000 && (status.endsAt||0)>Date.now();
 const state=live?status.connection:'offline';
 const connected=state==='connected';
 const labels={connected:'Connected',awaiting_qr:'Scan QR',connecting:'Connecting',disconnected:'Disconnected',logged_out:'Logged out',offline:'Offline'};
 const label=labels[state]||'Offline';
 $('statConnection').textContent=label; $('waBadge').textContent=label; $('waDot').className='dot'+(connected?' on':live?' warn':' off');
 $('statHeartbeat').textContent=status.updatedAt?`Last heartbeat ${Math.max(0,Math.floor(age/1000))}s ago`:'Waiting for worker';
 $('checkDb').textContent=online?'Connected':'Offline'; $('checkWorker').textContent=live?'Live':'Offline / stale';
 $('bannerTitle').textContent=connected?(controls.paused?'A moment of pause.':'Connected. Considered. In control.'):(state==='awaiting_qr'?'One scan, and you’re connected.':'Ready when you are.');
 $('bannerText').textContent=connected?'Your worker is connected. Eligible reminders follow consent checks and your sending limits.':'Run your Actions workflow to restore a session or display a private pairing QR.';
 $('sendingState').textContent=controls.paused?'Paused':'Active'; $('pauseButton').textContent=controls.paused?'Resume sending':'Pause sending';
 $('nextSlot').textContent=limits.nextAllowedAt>Date.now()?indiaDate(limits.nextAllowedAt):'Available';
 const remaining=Math.max(0,Math.floor(((status.endsAt||0)-Date.now())/1000));
 $('runtime').textContent=live?`Worker window · ${Math.floor(remaining/60)}m ${remaining%60}s left`:'No active worker';
 const qrValid=!!pairing?.qr && pairing.expiresAt>Date.now() && live && state==='awaiting_qr';
 $('qrLive').classList.toggle('hidden',!qrValid);$('qrEmpty').classList.toggle('hidden',qrValid);
 if(qrValid) $('qrExpiry').textContent=`Private login QR · refreshes automatically · ${Math.max(0,Math.ceil((pairing.expiresAt-Date.now())/1000))}s`;
 $('qrTitle').textContent=connected?'Your WhatsApp is linked':live?'Waiting for a fresh QR':'Start the worker to connect';
 $('qrDescription').textContent=connected?'No QR is needed while this session remains valid. Unlink from your phone at any time.':'Run the workflow in Actions. A live QR appears here when pairing is required.';
}
function render(){renderTables();renderStatus();}
function subscribe(suffix, callback, q=false) {
 const target=q?query(path(suffix),limitToLast(200)):path(suffix);
 unsub.push(onValue(target,s=>{callback(s.val());render();},e=>toast(errorMessage(e),true)));
}
async function connectUser(u) {
 const version=++authVersion;
 clearSubscriptions(); user=u;admin=false;online=false;jobs={};recipients={};status={};controls={};pairing=null;limits={};submission=null;
 if(!u) { if(!demo){$('workspace').classList.add('hidden');$('login').classList.remove('hidden');}return; }
 demo=false;$('accessWarning').classList.add('hidden');showWorkspace();
 try {
   const permission=await get(ref(db,`admins/${u.uid}`));
   if(version!==authVersion) return;
   if(permission.val()!==true) {
     $('accessWarning').textContent='Signed in, but admin access is not provisioned. Set admins/'+u.uid+' to boolean true in Firebase Console, publish the supplied rules, then reload this page.';
     $('accessWarning').classList.remove('hidden');tab('setup');return;
   }
   admin=true;
   unsub.push(onValue(ref(db,'.info/connected'),s=>{online=s.val()===true;renderStatus();}));
   subscribe('status',v=>status=v||{});subscribe('controls',v=>controls=v||{});subscribe('limits',v=>limits=v||{});
   subscribe('jobs',v=>jobs=v||{},true);subscribe('recipients',v=>recipients=v||{});
   subscribe('pairing',async v=>{
     pairing=v;
     if(v?.qr && v.expiresAt>Date.now()) {
       try { await QRCode.toCanvas($('qrCanvas'),v.qr,{width:210,margin:2,errorCorrectionLevel:'M',color:{dark:'#153f35',light:'#ffffff'}}); } catch {toast('QR rendering failed. Wait for the next QR.',true);}
     } else { const c=$('qrCanvas');c.getContext('2d')?.clearRect(0,0,c.width,c.height); }
   });
 } catch(e) {if(version!==authVersion)return;$('accessWarning').textContent=errorMessage(e);$('accessWarning').classList.remove('hidden');tab('setup');}
}
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();$('loginButton').disabled=true;$('loginError').classList.add('hidden');
 try{await setPersistence(auth,browserSessionPersistence);await signInWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);$('password').value='';}
 catch(error){$('loginError').textContent=errorMessage(error);$('loginError').classList.remove('hidden');}
 finally{$('loginButton').disabled=false;}
});
$('signOut').addEventListener('click',async()=>{
 if(demo){leaveDemo();return;}
 try{await signOut(auth);toast('Signed out of dashboard. WhatsApp worker is unchanged.');}catch(e){toast(errorMessage(e),true);}
});
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>tab(b.dataset.tab)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>tab(b.dataset.go)));
$('mobileMenu').addEventListener('click',()=>$('sidebar').classList.toggle('open'));
$('newMessage').addEventListener('click',()=>{tab('queue');$('recipientSelect').focus();});
$('message').addEventListener('input',()=>$('charCount').textContent=`${$('message').value.length} / 2000`);
$('queueFilter').addEventListener('change',renderTables);
$('copyUid').addEventListener('click',async()=>{try{if(!user)return toast('Sign in to copy your UID.');await navigator.clipboard.writeText(user.uid);toast('UID copied.');}catch{toast('Copy the UID shown above manually.');}});
$('pauseButton').addEventListener('click',async()=>{if(!guard())return;try{await set(path('controls'),{paused:!controls.paused,updatedAt:Date.now()});toast(controls.paused?'Sending paused. In-flight sends may already have been submitted.':'Sending resumed.');}catch(e){toast(errorMessage(e),true);}});
$('logoutWhatsApp').addEventListener('click',async()=>{
 if(!guard())return;
 if(Date.now()-(status.updatedAt||0)>90000 || (status.endsAt||0)<Date.now())return toast('Worker is offline. Unlink from WhatsApp → Linked devices on your phone.',true);
 if(!confirm('Unlink this WhatsApp session? The worker will stop. Run Actions again for a fresh QR.'))return;
 try{await set(push(path('commands')),{action:'logout',status:'pending',createdAt:Date.now()});toast('Unlink requested. Wait for worker confirmation; use your phone if it fails.');}catch(e){toast(errorMessage(e),true);}
});
$('recipientForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!guard())return;
 const phone=$('contactPhone').value.trim(),label=$('contactName').value.trim();
 if(!/^\+[1-9]\d{7,14}$/.test(phone)||!label||!$('contactConsent').checked)return toast('Enter a valid international number, label and consent.',true);
 const button=e.submitter;button.disabled=true;
 try{const key=await phoneHash(phone);await set(path(`recipients/${key}`),{phone,label,enabled:true,consentRecorded:true,updatedAt:Date.now()});$('recipientForm').reset();toast('Recipient saved. No message has been sent.');}
 catch(error){toast(errorMessage(error),true);}finally{button.disabled=false;}
});
$('recipientTable').addEventListener('click',async e=>{
 const target=e.target.closest('[data-recipient]');if(!target||!guard())return;
 const id=target.dataset.recipient,r=recipients[id];if(!r||!/^[a-f0-9]{64}$/.test(id))return;
 if(!r.enabled&&!confirm('Re-enable only if this recipient has given permission again. Confirm renewed consent?'))return;
 try{await update(path(`recipients/${id}`),{enabled:!r.enabled,consentRecorded:true,updatedAt:Date.now()});toast(r.enabled?'Recipient disabled.':'Recipient enabled.');}catch(error){toast(errorMessage(error),true);}
});
$('composeForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!guard())return;
 const r=recipients[$('recipientSelect').value],message=$('message').value.trim(),now=Date.now();
 const notBefore=$('sendAt').value?new Date($('sendAt').value).getTime():now;
 if(!r?.enabled||!r?.consentRecorded||!message||message.length>2000||!$('messageConsent').checked)return toast('Select an enabled recipient, enter a message and confirm permission.',true);
 if(!Number.isFinite(notBefore)||notBefore<now-60000||notBefore>now+86400000)return toast('Choose a send time within the next 24 hours.',true);
 if(!submission)submission={id:crypto.randomUUID(),payload:{recipient:r.phone,message,status:'pending',notBefore,expiresAt:notBefore+Number($('expiry').value)*3600000}};
 $('queueButton').disabled=true;
 try{
   // Fixed ID retained after a network failure; reconcile before retrying.
   const destination=path(`jobs/${submission.id}`),existing=await get(destination);
   if(!existing.exists())await set(destination,submission.payload);
   submission=null;$('composeForm').reset();$('charCount').textContent='0 / 2000';toast('Reminder added to queue. Submission and delivery are not yet confirmed.');
 }catch(error){toast(errorMessage(error)+' Retry retains the same request ID.',true);}
 finally{$('queueButton').disabled=false;}
});
$('queueTable').addEventListener('click',async e=>{
 const button=e.target.closest('[data-cancel]');if(!button||!guard())return;
 const id=button.dataset.cancel;if(!/^[A-Za-z0-9_-]+$/.test(id))return;
 if(!confirm('Cancel this pending reminder?'))return;
 try{await update(path(`jobs/${id}`),{status:'cancelled'});toast('Pending reminder cancelled.');}catch(error){toast(errorMessage(error)+' It may already be processing.',true);}
});
function enterDemo(){
 clearSubscriptions();++authVersion;demo=true;user=null;admin=false;online=true;
 const now=Date.now();status={connection:'offline',updatedAt:0};controls={paused:false};limits={};pairing=null;
 recipients={demo1:{label:'Aarav · sample',phone:'+919000000001',enabled:true,consentRecorded:true},demo2:{label:'Meera · sample',phone:'+919000000002',enabled:true,consentRecorded:true},demo3:{label:'Ravi · sample',phone:'+919000000003',enabled:false,consentRecorded:true}};
 jobs={sample_a:{recipient:'+919000000001',status:'pending',notBefore:now+3600000,expiresAt:now+86400000},sample_b:{status:'submitted',updatedAt:now-900000},sample_c:{status:'cancelled',updatedAt:now-7200000},sample_d:{recipient:'+919000000002',status:'pending',notBefore:now+7200000,expiresAt:now+86400000}};
 $('accessWarning').classList.add('hidden');showWorkspace();tab('overview');
}
function leaveDemo(){demo=false;history.replaceState(null,'',location.pathname);connectUser(auth.currentUser);}
$('demoButton').addEventListener('click',enterDemo);$('leaveDemo').addEventListener('click',leaveDemo);
onAuthStateChanged(auth,u=>{if(!demo)connectUser(u);});
if(new URLSearchParams(location.search).get('demo')==='1')enterDemo();
setInterval(()=>{if(!$('workspace').classList.contains('hidden'))renderStatus();},1000);
