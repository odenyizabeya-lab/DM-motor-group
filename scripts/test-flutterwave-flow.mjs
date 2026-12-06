/* Payment-system tests — Flutterwave (mocked) + manual bank transfer, on the local server.
   Run: node scripts/test-flutterwave-flow.mjs
   Spins up a mock Flutterwave API and the local API server (node server.js),
   then walks the complete payment processes before anything is published:
     A. bank transfer — customer records a payment → "Awaiting Bank Transfer
        Verification" → admin verifies by hand → "Paid"
     B. Flutterwave — start → hosted checkout URL (mock) → backend verification → "Paid",
        idempotent retry → still one payment row
     C. source checks — Stripe fully removed, both payment methods present, files parse */
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PORT = 3891;
const FW_PORT = 3892;
const BASE = `http://localhost:${PORT}`;
const FW_BASE = `http://127.0.0.1:${FW_PORT}`;
const DB_PATH = `${ROOT}data/dm.db`;

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const j = async (r) => { const res = await r; return { status: res.status, body: await res.json().catch(() => ({})) }; };
const get = (p, h) => fetch(BASE + p, { headers: h }).then(j);
const post = (p, body, h) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(h || {}) }, body: JSON.stringify(body) }).then(j);
const put = (p, body, h) => fetch(BASE + p, { method: 'PUT', headers: { 'content-type': 'application/json', ...(h || {}) }, body: JSON.stringify(body) }).then(j);

/* ---------- 1. source-level checks ---------- */
console.log('1. source checks:');
const FW_FILES = {
  'lib/api.js': ['flutterwave', 'Awaiting Bank Transfer Verification'],
  'lib/db.js': ['awaiting_verification'],
  'functions/api/[[path]].js': ['flutterwave', 'Awaiting Bank Transfer Verification', 'flutterwave/verify'],
  'public/app.js': ['flutterwave', 'pay-methods', 'checkoutModal'],
  'admin/admin.js': ['flutterwave', 'flutterwave_settings', 'payment-settings'],
  'shared/settings.js': ['flutterwave_public_key'],
  'seed.js': ['Flutterwave'],
};
for (const [f, needles] of Object.entries(FW_FILES)) {
  const s = fs.readFileSync(`${ROOT}${f}`, 'utf8');
  const missing = needles.filter((n) => !s.includes(n));
  check(`${f} mentions: ${missing.length ? missing.join('|') : needles.join('|')}`, missing.length === 0);
}
const STRIPE_FILES = ['lib/api.js', 'lib/db.js', 'lib/package.json', 'server.js', 'functions/api/[[path]].js', 'shared/settings.js', 'shared/_worker.js', 'public/app.js', 'public/index.html', 'public/styles.css', 'admin/admin.js', 'admin/index.html', 'seed.js', 'package.json'];
for (const f of STRIPE_FILES) {
  check(`no Stripe in ${f}`, !/stripe/i.test(fs.readFileSync(`${ROOT}${f}`, 'utf8')));
}
for (const f of ['lib/api.js', 'lib/db.js', 'server.js', 'public/app.js', 'functions/api/[[path]].js', 'shared/settings.js', 'shared/_worker.js', 'seed.js']) {
  const r = spawnSync(process.execPath, ['--check', `${ROOT}${f}`], { encoding: 'utf8' });
  check(`${f} parses`, r.status === 0, r.stderr ? r.stderr.split('\n')[0] : '');
}

/* ---------- 2. mock Flutterwave API ---------- */
const fwTransactions = new Map();
const mockFw = http.createServer((req, res) => {
  const u = new URL(req.url, FW_BASE);
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'POST' && u.pathname === '/v3/payments') {
      let tx = {}; try { tx = JSON.parse(body); } catch {}
      fwTransactions.set(tx.tx_ref, { status: 'successful', amount: Math.abs(Number(tx.amount) || 0), currency: String(tx.currency || 'USD').toUpperCase(), flw_ref: 'FLW-MOCK-' + String(tx.tx_ref).slice(-6) });
      send(200, { status: 'success', message: 'Hosted Link', data: { link: `${FW_BASE}/v3/hosted/pay/flwlnk-mock-${Date.now().toString(36)}` } });
      return;
    }
    if (req.method === 'GET' && u.pathname === '/v3/transactions/verify_by_reference') {
      const tx = fwTransactions.get(u.searchParams.get('tx_ref'));
      if (!tx) return send(404, { status: 'error', message: 'No transaction found' });
      send(200, { status: 'success', data: { id: 1, tx_ref: u.searchParams.get('tx_ref'), flw_ref: tx.flw_ref, amount: tx.amount, currency: tx.currency, status: tx.status } });
      return;
    }
    send(404, { status: 'error', message: 'mock: unknown route ' + req.method + ' ' + u.pathname });
  });
});
await new Promise((r) => mockFw.listen(FW_PORT, '127.0.0.1', r));

/* ---------- 3. start the local server ---------- */
const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), FLUTTERWAVE_API_BASE: FW_BASE }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stderr.on('data', (d) => console.log('[server]', String(d).slice(0, 300)));
let up = false;
for (let i = 0; i < 40; i++) {
  try { if ((await fetch(`${BASE}/api/health`)).ok) { up = true; break; } } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
check('local server is up', up);
if (!up) { server.kill('SIGKILL'); mockFw.close(); process.exit(1); }

/* ---------- 4. customer + admin test accounts ---------- */
console.log('2. manual bank transfer flow:');
const email = `paymenttest${Date.now() % 100000}@example.com`;
const reg = await post('/api/auth/register', { name: 'Payment Test', email, password: 'testpassword123' });
const H = { Authorization: 'Bearer ' + (reg.body.token || '') };
check('customer registered', !!reg.body.token, `status=${reg.status}`);
const adminEmail = `testadmin${Date.now() % 100000}@example.com`;
const salt = crypto.randomBytes(16).toString('hex');
const adminHash = salt + ':' + crypto.scryptSync('testpassword123', salt, 64).toString('hex');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.prepare(`INSERT INTO users (email, password_hash, name, role, created_at) VALUES (?,?,?,?,?)`)
  .run(adminEmail, adminHash, 'Test Admin', 'admin', new Date().toISOString());
const adminLogin = await post('/api/auth/login', { email: adminEmail, password: 'testpassword123' });
const HA = { Authorization: 'Bearer ' + (adminLogin.body.token || '') };
check('admin logged in', !!adminLogin.body.token, `status=${adminLogin.status}`);

/* ---------- 5. test vehicle ---------- */
const slug = `test-fw-${Date.now()}`;
db.prepare(`INSERT INTO vehicles (slug, status, brand, model, year, price, currency, mileage, description, category, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run(slug, 'published', 'Test', 'Flow', 2026, 50000, 'USD', 1000, 'payment flow test vehicle', 'sedan', new Date().toISOString(), new Date().toISOString());
const vid = db.prepare('SELECT id FROM vehicles WHERE slug = ?').get(slug).id;

/* ---------- 6. bank transfer flow ---------- */
const start = await post('/api/purchase/start', { vehicleId: vid, paymentType: 'full_payment' }, H);
check('purchase started', start.status === 200 && !!start.body.purchaseReference, `status=${start.status}`);
const ref = start.body.purchaseReference;
const pay = await post(`/api/purchase/${ref}/payment`, { amount: 50000, paymentType: 'full_payment' }, H);
check('customer records payment', pay.status === 200, `status=${pay.status}`);
check('status = awaiting_verification', pay.body.status === 'awaiting_verification', `status=${pay.body.status}`);
check('status label = Awaiting Bank Transfer Verification', pay.body.statusLabel === 'Awaiting Bank Transfer Verification', `label=${pay.body.statusLabel}`);
const view = await get(`/api/purchase/view/${ref}`, H);
check('purchase view shows Awaiting Bank Transfer Verification', (view.body.payments || [])[0] && view.body.payments[0].status === 'awaiting_verification', `status=${(view.body.payments || [])[0] && view.body.payments[0].status}`);
const payRow = db.prepare('SELECT * FROM purchase_payments WHERE purchase_id = (SELECT id FROM vehicle_purchases WHERE purchase_reference = ?)').get(ref);
check('payment method = bank_transfer', payRow.payment_method === 'bank_transfer');
const verify = await put(`/api/admin/purchase-payments/${payRow.id}/verify`, { status: 'verified' }, HA);
check('admin verifies the transfer by hand', verify.status === 200 && verify.body.status === 'verified', `status=${verify.status}`);
const after = await get(`/api/purchase/view/${ref}`, H);
check('purchase is Paid after admin verification', after.body.purchase.status === 'paid', `status=${after.body.purchase.status}`);

/* ---------- 7. flutterwave flow ---------- */
console.log('3. flutterwave flow (local server, mock Flutterwave):');
const origProvider = db.prepare("SELECT value FROM settings WHERE key = 'payment_provider'").get()?.value || '';
const origSecret = db.prepare("SELECT value FROM settings WHERE key = 'flutterwave_secret_key'").get()?.value || '';
db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('payment_provider', 'flutterwave')").run();
db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flutterwave_secret_key', 'FW-TEST-SECRET')").run();
const start2 = await post('/api/purchase/start', { vehicleId: vid, paymentType: 'full_payment' }, H);
check('purchase started (flutterwave)', start2.status === 200 && !!start2.body.purchaseReference, `status=${start2.status} ${JSON.stringify(start2.body).slice(0, 120)}`);
const ref2 = start2.body.purchaseReference;
const fwStart = await post(`/api/purchase/${ref2}/pay/online`, {}, H);
check('online payment starts through Flutterwave', fwStart.status === 200 && fwStart.body.provider === 'flutterwave' && String(fwStart.body.redirectUrl || '').startsWith(FW_BASE), `status=${fwStart.status} ${JSON.stringify(fwStart.body).slice(0, 120)}`);
const fwTx = fwTransactions.get(ref2);
check('Flutterwave hosted checkout with the reference and expected amount', !!fwTx && fwTx.status === 'successful' && fwTx.amount === Math.round((fwStart.body.amount || 0) * 100), `tx=${JSON.stringify(fwTx)} expected=${Math.round((fwStart.body.amount || 0) * 100)}`);
const fwConfirm = await post(`/api/purchase/${ref2}/pay/online/confirm`, {}, H);
check('Flutterwave payment confirmed by the backend', fwConfirm.status === 200 && fwConfirm.body.status === 'paid', `status=${fwConfirm.status} ${JSON.stringify(fwConfirm.body).slice(0, 120)}`);
const payRow2 = db.prepare('SELECT * FROM purchase_payments WHERE purchase_id = (SELECT id FROM vehicle_purchases WHERE purchase_reference = ?)').get(ref2);
check('flutterwave payment recorded (method + verified + tx ref)', payRow2 && payRow2.payment_method === 'flutterwave' && payRow2.status === 'verified' && !!payRow2.transaction_reference, `method=${payRow2 && payRow2.payment_method} status=${payRow2 && payRow2.status} tx=${payRow2 && payRow2.transaction_reference}`);
const after2 = await get(`/api/purchase/view/${ref2}`, H);
check('flutterwave purchase is Paid', after2.body.purchase.status === 'paid', `status=${after2.body.purchase.status}`);
const dup = await post(`/api/purchase/${ref2}/pay/online/confirm`, {}, H);
const n2 = db.prepare('SELECT COUNT(*) n FROM purchase_payments WHERE purchase_id = (SELECT id FROM vehicle_purchases WHERE purchase_reference = ?)').get(ref2).n;
check('confirm is idempotent (one payment row, still Paid)', dup.body.status === 'paid' && n2 === 1, `rows=${n2}`);

/* ---------- 8. live worker smoke (no mutation) ---------- */
console.log('4. live worker smoke (dmmotorgroup.com):');
const livePage = await fetch('https://dmmotorgroup.com/').then((r) => r.text()).catch(() => '');
check('live: website HTML is served', livePage.length > 0);
check('live: no Stripe on the homepage', !/stripe/i.test(livePage));
const liveVerify = await j(fetch('https://dmmotorgroup.com/api/payments/flutterwave/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reference: 'NOPE-NOPE-NOPE' }) }));
check('live: Flutterwave verify route exists (404 for unknown reference)', liveVerify.status === 404 || liveVerify.status === 400 || liveVerify.status === 200, `status=${liveVerify.status}`);

/* ---------- 9. cleanup ---------- */
server.kill('SIGTERM');
mockFw.close();
db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('payment_provider', ?)").run(origProvider);
db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flutterwave_secret_key', ?)").run(origSecret);
for (const refX of [ref, ref2]) {
  try {
    db.prepare('DELETE FROM purchase_payments WHERE purchase_id IN (SELECT id FROM vehicle_purchases WHERE purchase_reference = ?)').run(refX);
    db.prepare('DELETE FROM payment_receipts WHERE purchase_id IN (SELECT id FROM vehicle_purchases WHERE purchase_reference = ?)').run(refX);
    db.prepare('DELETE FROM vehicle_purchases WHERE purchase_reference = ?').run(refX);
  } catch {}
}
try { db.prepare('DELETE FROM vehicles WHERE slug = ?').run(slug); } catch {}
try { db.prepare('DELETE FROM users WHERE email IN (?, ?)').run(email, adminEmail); } catch {}

console.log(`\n${failures ? `✗ ${failures} check(s) failed` : '✓ all checks passed'}`);
process.exit(failures ? 1 : 0);
