'use strict';
/* DM Motor Group — local database seeder: staff accounts, dealership settings
 * and the bank-transfer account. No inventory is seeded: the database starts
 * empty and genuine vehicles are added through Admin with their own media. */
const fs = require('fs');
const path = require('path');
const { db, q, hashPassword, logActivity } = require('./lib/db');

const IMG_DIR = path.join(__dirname, 'public', 'assets', 'img');
fs.mkdirSync(IMG_DIR, { recursive: true });
fs.mkdirSync(path.join(__dirname, 'uploads', 'banners'), { recursive: true });

/* ---------- wipe & seed ---------- */
if (process.argv.includes('--force')) {
  db.exec('DELETE FROM media; DELETE FROM vehicles; DELETE FROM banners; DELETE FROM testimonials; DELETE FROM enquiries; DELETE FROM favourites; DELETE FROM notifications; DELETE FROM activities; DELETE FROM reset_tokens; DELETE FROM users; DELETE FROM settings;');
  console.log('Existing data cleared (-force).');
}
if (q.get('SELECT id FROM users WHERE role = ? LIMIT 1', 'admin')) { console.log('Database already seeded (use --force to rebuild).'); process.exit(0); }

/* staff */
q.run('INSERT INTO users (email, password_hash, name, phone, role) VALUES (?,?,?,?,?)',
  'admin@dmmotorgroup.com', hashPassword('Admin#2026'), 'Platform Administrator', '', 'admin');
q.run('INSERT INTO users (email, password_hash, name, phone, role) VALUES (?,?,?,?,?)',
  'sales@dmmotorgroup.com', hashPassword('Sales#2026'), 'Sofia Nakamura — Sales Director', '', 'manager');

/* dealership settings */
const SETTINGS = {
  company_name: 'DM Motor Group',
  tagline: 'Premium United States automobile dealership — verified vehicles, transparent pricing, worldwide delivery.',
  phone_main: '', phone_sales: '',
  whatsapp: '',
  email_sales: 'sales@dmmotorgroup.com', email_support: 'support@dmmotorgroup.com',
  address_primary: '3005 Flameleaf St, Garland, TX 75044-6539, USA',
  address_secondary: '',
  hours: 'Mon–Sat 9:00–19:00 · Sunday showings by appointment',
  trade_license: '',
  payment_info: 'Pay online with Flutterwave — cards and other supported methods — or pay by bank transfer to our verified company accounts. Details are issued with your transaction reference — we never ask for card details or transfers through messaging apps. Bank charges for international wires are payable by the buyer.',
  inspection_note: 'Vehicles marked “dealership inspected” have passed our 150-point workshop inspection; “third-party inspected” carry an independent report. Reports are available in the showroom.',
  social_instagram: 'https://instagram.com/dmmotorgroup', social_facebook: 'https://facebook.com/dmmotorgroup', social_youtube: 'https://youtube.com/@dmmotorgroup', social_linkedin: 'https://linkedin.com/company/dmmotorgroup',
  currency: 'USD', per_page: '12', dev_reset_tokens: '1',
  verification_status: 'not_verified',
  verification_legal_name: '',
  verification_registration_no: '',
  verification_verified_at: '',
  verification_note: '',
  /* AI customer service */
  ai_assistant_enabled: '1',
  ai_provider: 'gemini',
  ai_model: 'gemini-2.5-flash',
  ai_knowledge: '',
};
for (const [k, v] of Object.entries(SETTINGS)) q.run('INSERT INTO settings (key, value) VALUES (?,?)', k, v);

/* ===== Bank account for manual bank transfers (customers see active accounts at checkout) ===== */
q.run(`INSERT INTO bank_accounts (bankName, accountName, accountNumber, accountType, currency, country, branch, swift, iban, label, instructions, active, position, created_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  'Bank of America, N.A.', 'DONNA MOURRA', '8981 7373 1324', 'Checking Account', 'USD', 'United States',
  '2546 SW 12TH ST, BOYNTON BEACH, FL 33426', '', '',
  'Bank of America · Checking · USD',
  'Transfer the exact amount shown at checkout and quote your order reference as the payment reference. Our accounts team verifies every transfer by hand before the order is confirmed.',
  1, 0, new Date().toISOString());

logActivity('system', 'seed', 'Database seeded with staff accounts and settings (no inventory)');
console.log('✔ Seed complete: staff accounts ready, inventory empty.');
console.log('  Admin login      → admin@dmmotorgroup.com / Admin#2026');
console.log('  Manager login    → sales@dmmotorgroup.com / Sales#2026');

/* ---------- pure-Node PNG icons for the mobile app (PWA) ---------- */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function writePng(file, size, fn) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // RGBA
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) { const [r, g, b, a] = fn(x, y, size); row.set([r, g, b, a], 1 + x * 4); }
    rows.push(row);
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', require('zlib').deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
}
const inRadius = (x, y, s, r) => {
  const c = r;
  const dx = x < c ? c - x : x > s - 1 - c ? x - (s - 1 - c) : 0;
  const dy = y < c ? c - y : y > s - 1 - c ? y - (s - 1 - c) : 0;
  return Math.hypot(dx, dy) <= r;
};
const iconPixel = (x, y, s) => {
  if (!inRadius(x, y, s, s * 0.21)) return [0, 0, 0, 0];
  const border = inRadius(x, y, s, s * 0.19) && !inRadius(x, y, s * 0.985, s * 0.165);
  const dm = y > s * 0.30 && y < s * 0.62 && (x > s * 0.30 && x < s * 0.47 || x > s * 0.53 && x < s * 0.70);
  const underline = y > s * 0.68 && y < s * 0.74 && x > s * 0.28 && x < s * 0.72;
  if (border || dm || underline) return [201, 164, 92, 255];
  return [16, 19, 24, 255];
};
writePng(path.join(IMG_DIR, 'icon-192.png'), 192, iconPixel);
writePng(path.join(IMG_DIR, 'maskable-192.png'), 192, (x, y, s) => inRadius(x, y, s, s / 2) ? iconPixel(x, y, s) : [16, 19, 24, 255]);
console.log('✔ App icons generated (icon-192.png, maskable-192.png).');
