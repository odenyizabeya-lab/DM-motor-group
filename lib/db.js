'use strict';
/* DM Motor Group — data layer (Node built-in SQLite, zero dependencies) */
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(__dirname, '..', 'uploads'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'dm.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/* ---------- schema ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer',           -- admin | manager | viewer | customer
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',            -- draft | published | reserved | sold
  brand TEXT NOT NULL, model TEXT NOT NULL, year INTEGER NOT NULL,
  price REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'USD',
  mileage INTEGER NOT NULL DEFAULT 0,
  engine TEXT DEFAULT '', transmission TEXT DEFAULT '', fuel TEXT DEFAULT '',
  body_type TEXT DEFAULT '', exterior_color TEXT DEFAULT '', interior_color TEXT DEFAULT '',
  vin TEXT DEFAULT '', condition TEXT NOT NULL DEFAULT 'Used',
  registration TEXT DEFAULT '', location TEXT DEFAULT '',
  description TEXT DEFAULT '',
  features TEXT NOT NULL DEFAULT '[]',             -- JSON array
  safety_features TEXT NOT NULL DEFAULT '[]',      -- JSON array
  ownership_info TEXT DEFAULT '',                  -- verified ownership history (dealership-supplied)
  inspection_status TEXT NOT NULL DEFAULT 'none',  -- none | dealership_inspected | third_party_inspected
  inspection_report TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'sedan',          -- featured grouping: suv|sedan|sports|electric|luxury|truck|family
  is_featured INTEGER NOT NULL DEFAULT 0,
  cover_media_id INTEGER,                          -- FK set when cover chosen
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status);
CREATE INDEX IF NOT EXISTS idx_vehicles_brand ON vehicles(brand);
CREATE INDEX IF NOT EXISTS idx_vehicles_category ON vehicles(category);
CREATE INDEX IF NOT EXISTS idx_vehicles_price ON vehicles(price);
CREATE INDEX IF NOT EXISTS idx_vehicles_year ON vehicles(year);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                              -- image | video
  url TEXT NOT NULL,
  thumb_url TEXT DEFAULT '',
  caption TEXT DEFAULT '',
  category TEXT DEFAULT 'exterior',                -- exterior|interior|engine|dashboard|boot|wheel|damage|video
  position INTEGER NOT NULL DEFAULT 0,
  is_video_cover INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_media_vehicle ON media(vehicle_id, position);
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'question',           -- price|question|pictures|videos|inspection|testdrive|delivery|purchase
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',              -- new | in_progress | responded | closed
  admin_notes TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status);
CREATE TABLE IF NOT EXISTS ai_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_token TEXT NOT NULL UNIQUE,
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',          -- active | escalated | closed
  customer_name TEXT DEFAULT '', customer_email TEXT DEFAULT '',
  first_message TEXT DEFAULT '', reference_id TEXT DEFAULT '',
  admin_note TEXT DEFAULT '', corrected_by TEXT DEFAULT '',
  escalated INTEGER NOT NULL DEFAULT 0, human_requested INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_status ON ai_sessions(status, created_at);
CREATE TABLE IF NOT EXISTS ai_session_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,                        -- user | ai | admin_note
  body_text TEXT NOT NULL DEFAULT '',
  corrected_by TEXT DEFAULT '',                   -- admin email if AI reply was corrected
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_session_messages_session ON ai_session_messages(session_id, created_at);
CREATE TABLE IF NOT EXISTS favourites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, vehicle_id)
);
CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, location TEXT DEFAULT '', rating INTEGER NOT NULL DEFAULT 5,
  text TEXT NOT NULL,
  vehicle_slug TEXT DEFAULT '', vehicle_label TEXT DEFAULT '', topic TEXT DEFAULT '', avatar_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | approved
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS customer_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, location TEXT DEFAULT '', topic TEXT DEFAULT '',
  rating INTEGER NOT NULL DEFAULT 5,
  text TEXT NOT NULL,
  photo_url TEXT DEFAULT '', highlights TEXT DEFAULT '',
  review_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published',
  verified INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'profile',
  country_code TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, subtitle TEXT DEFAULT '',
  image TEXT DEFAULT '', link TEXT DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT DEFAULT '',
  link TEXT DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ai_conversations (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  reply_token        TEXT NOT NULL UNIQUE,
  customer_email     TEXT NOT NULL DEFAULT '',
  customer_name      TEXT NOT NULL DEFAULT '',
  vehicle_id         INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  subject            TEXT NOT NULL DEFAULT '',
  channel            TEXT NOT NULL DEFAULT 'web',
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','closed')),
  ai_paused          INTEGER NOT NULL DEFAULT 0,
  human_takeover     INTEGER NOT NULL DEFAULT 0,
  escalated          INTEGER NOT NULL DEFAULT 0,
  escalation_reason  TEXT NOT NULL DEFAULT '',
  last_direction     TEXT NOT NULL DEFAULT '',
  last_message_at    TEXT,
  message_count      INTEGER NOT NULL DEFAULT 0,
  important          INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_conversations_token_idx ON ai_conversations(reply_token);
CREATE INDEX IF NOT EXISTS ai_conversations_status_idx ON ai_conversations(status, updated_at DESC);
CREATE TABLE IF NOT EXISTS ai_messages (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id     INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  direction           TEXT NOT NULL CHECK (direction IN ('inbound','outbound','internal')),
  channel             TEXT NOT NULL DEFAULT 'web',
  from_email          TEXT NOT NULL DEFAULT '',
  to_email            TEXT NOT NULL DEFAULT '',
  subject             TEXT NOT NULL DEFAULT '',
  body_text           TEXT NOT NULL DEFAULT '',
  body_html           TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','delivered','read','received','failed','bounced','skipped')),
  provider            TEXT NOT NULL DEFAULT '',
  provider_message_id TEXT NOT NULL DEFAULT '',
  error               TEXT NOT NULL DEFAULT '',
  meta                TEXT NOT NULL DEFAULT '{}',
  created_at          TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_messages_conv_idx ON ai_messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS vehicle_payment_terms (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id              INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  purchase_enabled        INTEGER NOT NULL DEFAULT 1,
  instalment_allowed      INTEGER NOT NULL DEFAULT 0,
  deposit_required        INTEGER NOT NULL DEFAULT 0,
  deposit_percent         REAL NOT NULL DEFAULT 10,
  deposit_min_amount      REAL NOT NULL DEFAULT 0,
  deposit_refundable      INTEGER NOT NULL DEFAULT 1,
  deposit_refund_window_days INTEGER NOT NULL DEFAULT 7,
  reservation_expiry_days INTEGER NOT NULL DEFAULT 14,
  currency                TEXT NOT NULL DEFAULT 'USD',
  created_at              TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(vehicle_id)
);
CREATE TABLE IF NOT EXISTS vehicle_purchases (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_reference      TEXT NOT NULL UNIQUE,
  vehicle_id              INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE SET NULL,
  customer_id             INTEGER REFERENCES users(id) ON DELETE CASCADE,
  customer_name           TEXT NOT NULL,
  customer_email          TEXT NOT NULL,
  vehicle_price           REAL NOT NULL,
  currency                TEXT NOT NULL DEFAULT 'USD',
  deposit_amount          REAL NOT NULL DEFAULT 0,
  total_paid              REAL NOT NULL DEFAULT 0,
  status                  TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','payment_awaiting','partially_paid','paid','completed','cancelled','refunded')),
  payment_method          TEXT NOT NULL DEFAULT 'bank_transfer',
  reservation_expires_at  TEXT,
  deposit_paid_at         TEXT,
  fully_paid_at           TEXT,
  completed_at            TEXT,
  admin_confirmed_at      TEXT,
  admin_confirmed_by      TEXT,
  delivery_status         TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','preparing','documentation','shipping','in_transit','delivered','collected')),
  internal_notes          TEXT DEFAULT '',
  created_at              TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_purchases_customer ON vehicle_purchases(customer_id);
CREATE INDEX IF NOT EXISTS idx_purchases_vehicle ON vehicle_purchases(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_purchases_status ON vehicle_purchases(status);
CREATE INDEX IF NOT EXISTS idx_purchases_reference ON vehicle_purchases(purchase_reference);
CREATE TABLE IF NOT EXISTS purchase_payments (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id             INTEGER NOT NULL REFERENCES vehicle_purchases(id) ON DELETE CASCADE,
  payment_reference       TEXT NOT NULL UNIQUE,
  amount                  REAL NOT NULL,
  currency                TEXT NOT NULL DEFAULT 'USD',
  payment_type            TEXT NOT NULL DEFAULT 'deposit' CHECK (payment_type IN ('deposit','instalment','full_payment','balance')),
  status                  TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','awaiting_verification','under_verification','verified','rejected','failed','refunded')),
  payment_method          TEXT NOT NULL DEFAULT 'bank_transfer',
  transaction_reference   TEXT DEFAULT '',
  verified_at             TEXT,
  verified_by             TEXT,
  rejection_reason        TEXT DEFAULT '',
  receipt_url             TEXT DEFAULT '',
  customer_reference      TEXT DEFAULT '',
  amount_transferred      REAL DEFAULT 0,
  payment_date            TEXT DEFAULT '',
  payment_notes           TEXT DEFAULT '',
  internal_note           TEXT DEFAULT '',
  created_at              TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase ON purchase_payments(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_payments_reference ON purchase_payments(payment_reference);
CREATE TABLE IF NOT EXISTS payment_receipts (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id             INTEGER NOT NULL REFERENCES vehicle_purchases(id) ON DELETE CASCADE,
  payment_id              INTEGER REFERENCES purchase_payments(id) ON DELETE SET NULL,
  receipt_number          TEXT NOT NULL UNIQUE,
  receipt_url             TEXT DEFAULT '',
  amount                  REAL NOT NULL,
  currency                TEXT NOT NULL DEFAULT 'USD',
  issued_at               TEXT NOT NULL DEFAULT (datetime('now')),
  created_at              TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_receipts_purchase ON payment_receipts(purchase_id);
CREATE TABLE IF NOT EXISTS bank_accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  bankName      TEXT NOT NULL,
  accountName   TEXT NOT NULL,
  accountNumber TEXT NOT NULL,
  routing_number TEXT DEFAULT '',
  accountType   TEXT DEFAULT 'business',
  currency      TEXT NOT NULL DEFAULT 'USD',
  country       TEXT DEFAULT '',
  branch        TEXT DEFAULT '',
  swift         TEXT DEFAULT '',
  iban          TEXT DEFAULT '',
  label         TEXT DEFAULT '',
  instructions  TEXT DEFAULT '',
  active        INTEGER NOT NULL DEFAULT 1,
  position      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

/* ---------- query helpers ---------- */
const q = {
  all(sql, ...p) { return db.prepare(sql).all(...p); },
  get(sql, ...p) { return db.prepare(sql).get(...p); },
  run(sql, ...p) { return db.prepare(sql).run(...p); },
};

/* Later columns on existing databases (safe to re-run) */
(() => {
  const baCols = new Set(q.all('PRAGMA table_info(bank_accounts)').map((r) => r.name));
  if (!baCols.has('routing_number')) q.run("ALTER TABLE bank_accounts ADD COLUMN routing_number TEXT DEFAULT ''");
  const ppCols = new Set(q.all('PRAGMA table_info(purchase_payments)').map((r) => r.name));
  if (!ppCols.has('bank_snapshot')) q.run("ALTER TABLE purchase_payments ADD COLUMN bank_snapshot TEXT DEFAULT ''");
  const userCols = new Set(q.all('PRAGMA table_info(users)').map((r) => r.name));
  if (!userCols.has('google_sub')) q.run("ALTER TABLE users ADD COLUMN google_sub TEXT DEFAULT ''");
  if (!userCols.has('avatar_url')) q.run("ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''");
  const bannerCols = new Set(q.all('PRAGMA table_info(banners)').map((r) => r.name));
  if (!bannerCols.has('pages')) q.run("ALTER TABLE banners ADD COLUMN pages TEXT DEFAULT 'all'");
  const cpCols = new Set(q.all('PRAGMA table_info(customer_profiles)').map((r) => r.name));
  if (cpCols.size && !cpCols.has('verified')) q.run('ALTER TABLE customer_profiles ADD COLUMN verified INTEGER NOT NULL DEFAULT 0');
  if (cpCols.size && !cpCols.has('kind')) q.run("ALTER TABLE customer_profiles ADD COLUMN kind TEXT NOT NULL DEFAULT 'profile'");
  if (cpCols.size && !cpCols.has('country_code')) q.run("ALTER TABLE customer_profiles ADD COLUMN country_code TEXT NOT NULL DEFAULT ''");
  const tstCols = new Set(q.all('PRAGMA table_info(testimonials)').map((r) => r.name));
  if (!tstCols.has('vehicle_slug')) q.run("ALTER TABLE testimonials ADD COLUMN vehicle_slug TEXT DEFAULT ''");
  if (!tstCols.has('topic')) q.run("ALTER TABLE testimonials ADD COLUMN topic TEXT DEFAULT ''");
  if (!tstCols.has('avatar_url')) q.run("ALTER TABLE testimonials ADD COLUMN avatar_url TEXT DEFAULT ''");
  if (!tstCols.has('vehicle_label')) q.run("ALTER TABLE testimonials ADD COLUMN vehicle_label TEXT DEFAULT ''");
  if (!bannerCols.has('video_url')) q.run("ALTER TABLE banners ADD COLUMN video_url TEXT DEFAULT ''");
  q.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub != ''");
})();

/* Customer review profiles: seed the 10 current profiles once (admin-editable in
   Admin -> Customer Profiles afterwards; never re-seeded over admin edits). */
(() => {
  if (q.get('SELECT COUNT(*) AS n FROM customer_profiles').n) return;
  const rows = [
    {"slug":"marcus-bennett","name":"Marcus Bennett","location":"Dallas, Texas","topic":"Quality & condition","rating":5,"text":"“The car was exactly as clean as the photos suggested — paint, interior and tyres all matched what I’d seen in the walkaround video. It drives beautifully and feels properly looked after. I’m very happy with the quality for the money.”","photo_url":"/assets/reviews/profiles-photos/marcus-bennett.jpg","highlights":"Paint, interior and tyres matched the listing photos and walkaround video|Car drives beautifully and feels properly looked after|Very happy with the quality for the money","review_date":"2026-11-18","status":"published","sort_order":1},
    {"slug":"sofia-ramirez","name":"Sofia Ramirez","location":"Phoenix, Arizona","topic":"Smooth buying process","rating":5,"text":"“I was a bit nervous buying a car without visiting in person, but I love how this dealer explains everything so patiently. The whole process was straightforward — every document arrived in order, each step was explained before I paid anything, and there were no surprises at all from start to finish. I found them through the website and I’m so glad I did.”","photo_url":"/assets/reviews/profiles-photos/sofia-ramirez.jpg","highlights":"Love how patiently this dealer explains everything|Every document arrived in order, each step explained before payment|No surprises from start to finish","review_date":"2026-12-03","status":"published","sort_order":2},
    {"slug":"james-whitfield","name":"James Whitfield","location":"Atlanta, Georgia","topic":"Delivery service","rating":5,"text":"“The delivery driver kept me updated on the morning of arrival and brought the car right to my driveway. He walked me through the paperwork, gave me time to look around it, and was gone within twenty minutes — effortless.”","photo_url":"/assets/reviews/profiles-photos/james-whitfield.jpg","highlights":"Kept updated on the morning of arrival|Car brought directly to the driveway|Delivery paperwork handled smoothly and quickly","review_date":"2026-11-27","status":"published","sort_order":3},
    {"slug":"amara-okafor","name":"Amara Okafor","location":"Houston, Texas","topic":"Communication & support","rating":5,"text":"“What stood out most was the communication. I had questions about the inspection notes and the paperwork, and I always got a clear written reply the same day. Friendly, patient and never pushy — exactly how car buying should feel.”","photo_url":"/assets/reviews/profiles-photos/amara-okafor.jpg","highlights":"Clear written replies the same day|Questions about inspection notes and paperwork handled patiently|Friendly and never pushy","review_date":"2026-12-09","status":"published","sort_order":4},
    {"slug":"daniel-kowalski","name":"Daniel Kowalski","location":"Chicago, Illinois","topic":"Arrived in excellent condition","rating":5,"text":"“After a long trip on the transporter I expected it to need a proper clean, but it arrived spotless and in excellent condition — inside and out, just as it left Texas. Even the small things, like the handbook and spare key, were exactly as described.”","photo_url":"/assets/reviews/profiles-photos/daniel-kowalski.jpg","highlights":"Arrived spotless, inside and out|Condition matched how the car left Texas|Handbook and spare key exactly as described","review_date":"2026-11-21","status":"published","sort_order":5},
    {"slug":"emily-hart","name":"Emily Hart","location":"Denver, Colorado","topic":"Price & overall experience","rating":4,"text":"“The website made it so easy to compare cars and prices, and DM Motor Group were sharper than two local dealers quoting for a similar car — nothing was added at the last minute. We even ordered a bicycle for my daughter through them and it arrived safely too. The only reason for four stars is the paperwork took an extra day while a bank detail was confirmed, but they kept me informed throughout and I’d buy from them again.”","photo_url":"/assets/reviews/profiles-photos/emily-hart.jpg","highlights":"Website made comparing cars and prices easy|Sharper price than two local dealers, nothing added at the last minute|Bicycle for my daughter arrived safely too|Paperwork took an extra day — with updates throughout","review_date":"2026-11-14","status":"published","sort_order":6},
    {"slug":"lars-johansson","name":"Lars Johansson","location":"Gothenburg, Sweden","topic":"Professional service","rating":5,"text":"“Buying from abroad felt just as professional as buying locally. The export paperwork, shipping updates and final documents were all handled clearly and on schedule, and the car left the US exactly as presented. A very capable team.”","photo_url":"/assets/reviews/profiles-photos/lars-johansson.jpg","highlights":"Export paperwork and final documents handled clearly|Shipping updates provided on schedule|Car left the US exactly as presented","review_date":"2026-11-30","status":"published","sort_order":7},
    {"slug":"priya-nair","name":"Priya Nair","location":"Austin, Texas","topic":"Delivery timing","rating":4,"text":"“My car arrived four days later than the first estimate — weather on the route, apparently — so I knocked a star off for that. To be fair, they answered my messages right away, kept me updated, and the car itself is lovely. Delighted with it overall, just plan a little buffer on timing.”","photo_url":"/assets/reviews/profiles-photos/priya-nair.jpg","highlights":"Arrived four days later than the first estimate|Messages answered right away while waiting|Delighted with the car overall — allow a little buffer on timing","review_date":"2026-12-06","status":"published","sort_order":8},
    {"slug":"oliver-thompson","name":"Oliver Thompson","location":"Nashville, Tennessee","topic":"Matched the online listing","rating":5,"text":"“I compared the listing photos and video against the car piece by piece when it arrived: same marks, same mileage, same spec, nothing missed. That honesty is rare when you’re buying sight-unseen, and it’s why I’d recommend them.”","photo_url":"/assets/reviews/profiles-photos/oliver-thompson.jpg","highlights":"Listing photos and video matched the car piece by piece|Same marks, mileage and spec as described|Would recommend DM Motor Group","review_date":"2026-11-25","status":"published","sort_order":9},
    {"slug":"charlotte-dubois","name":"Charlotte Dubois","location":"Lyon, France","topic":"Buying & delivery experience","rating":5,"text":"“From my first enquiry to the keys in my hand, everything ran smoothly — honest photos, clear pricing, careful delivery and a follow-up afterwards to check I was happy. It felt like buying from people who genuinely care about their customers. Friends keep asking where I bought it, and when I’m ready for my next car, DM Motor Group will be my first call.”","photo_url":"/assets/reviews/profiles-photos/charlotte-dubois.jpg","highlights":"Smooth from first enquiry to handover|Honest photos and clear pricing|Follow-up afterwards — and my first call for the next car","review_date":"2026-12-01","status":"published","sort_order":10}
  ];
  const ins = db.prepare('INSERT INTO customer_profiles (slug, name, location, topic, rating, text, photo_url, highlights, review_date, status, sort_order) VALUES (@slug,@name,@location,@topic,@rating,@text,@photo_url,@highlights,@review_date,@status,@sort_order)');
  rows.forEach((r) => ins.run(r));
  console.log('[dm] seeded customer review profiles');
})();

/* Customer profile templates (150 reusable templates, 5 per country for 30
   countries): seeded once when none exist. Templates carry no review text and
   are never published as reviews — Admin turns one into a genuine profile. */
(() => {
  if (q.get("SELECT COUNT(*) AS n FROM customer_profiles WHERE kind = 'template'").n) return;
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(path.join(__dirname, 'profile-templates.json'), 'utf8')); } catch { return; }
  const today = new Date().toISOString().slice(0, 10);
  const ins = db.prepare("INSERT INTO customer_profiles (slug, name, location, country_code, kind, rating, text, photo_url, highlights, topic, review_date, status, verified, sort_order) VALUES (@slug,@name,@location,@country_code,'template',5,'',@photo,'','',@review_date,'draft',0,@sort_order)");
  rows.forEach((r, i) => ins.run({ slug: r.slug, name: r.name, location: r.location, country_code: r.countryCode || '', photo: r.photo, sort_order: 1001 + i, review_date: today }));
  console.log('[dm] seeded 150 customer profile templates');
})();

/* Ensure the dealership's verified Bank of America checking account exists
   so customers always have a real account to transfer to at checkout. */
(() => {
  const existing = q.get('SELECT id FROM bank_accounts WHERE bankName = ? AND accountNumber = ?', 'Bank of America, N.A.', '8981 7373 1324');
  if (!existing) {
    q.run(`INSERT INTO bank_accounts (bankName, accountName, accountNumber, routing_number, accountType, currency, country, branch, swift, iban, label, instructions, active, position, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      'Bank of America, N.A.', 'DONNA MOURRA', '8981 7373 1324', '063100277', 'Checking Account', 'USD', 'United States',
      '2546 SW 12TH ST, BOYNTON BEACH, FL 33426', '', '',
      'Bank of America · Checking · USD',
      'Transfer the exact amount shown at checkout and quote your order reference as the payment reference. Our accounts team verifies every transfer by hand before the order is confirmed.',
      1, 0, new Date().toISOString());
    console.log('[dm] seeded Bank of America checking account for manual bank transfers');
  } else {
    q.run("UPDATE bank_accounts SET routing_number = '063100277' WHERE id = ? AND (routing_number IS NULL OR routing_number = '')", existing.id);
  }
})();
/* enquiries gained an AI reference column — added after launch; safe on old DBs */
const __enqCols = new Set(q.all('PRAGMA table_info(enquiries)').map((r) => r.name));
if (!__enqCols.has('reference_id')) q.run('ALTER TABLE enquiries ADD COLUMN reference_id TEXT');

/* Payment status "awaiting_verification" (Payment Submitted) and
 * "under_verification" (Under Verification): a customer's bank transfer sits
 * there until staff confirm it. SQLite cannot alter a CHECK constraint, so
 * rebuild the table on old DBs. */
(() => {
  const row = q.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'purchase_payments'`);
  if (!row || (String(row.sql || '').includes('awaiting_verification') && String(row.sql || '').includes('under_verification'))) return;
  const NEW_DDL = `CREATE TABLE purchase_payments (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id             INTEGER NOT NULL REFERENCES vehicle_purchases(id) ON DELETE CASCADE,
    payment_reference       TEXT NOT NULL UNIQUE,
    amount                  REAL NOT NULL,
    currency                TEXT NOT NULL DEFAULT 'USD',
    payment_type            TEXT NOT NULL DEFAULT 'deposit' CHECK (payment_type IN ('deposit','instalment','full_payment','balance')),
    status                  TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','awaiting_verification','under_verification','verified','rejected','failed','refunded')),
    payment_method          TEXT NOT NULL DEFAULT 'bank_transfer',
    transaction_reference   TEXT DEFAULT '',
    verified_at             TEXT,
    verified_by             TEXT,
    rejection_reason        TEXT DEFAULT '',
    receipt_url             TEXT DEFAULT '',
    customer_reference      TEXT DEFAULT '',
    amount_transferred      REAL DEFAULT 0,
    payment_date            TEXT DEFAULT '',
    payment_notes           TEXT DEFAULT '',
    internal_note           TEXT DEFAULT '',
    created_at              TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
  )`;
  /* legacy_alter_table keeps SQLite from rewriting FK references in other
   * tables while the table is renamed, so after the rebuild the FKs keep
   * pointing at "purchase_payments" (the new table). */
  q.run('PRAGMA legacy_alter_table = ON');
  q.run('ALTER TABLE purchase_payments RENAME TO purchase_payments_old');
  q.run(NEW_DDL);
  q.run(`INSERT INTO purchase_payments (id, purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, transaction_reference, verified_at, verified_by, rejection_reason, receipt_url, created_at, updated_at)
    SELECT id, purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, transaction_reference, verified_at, verified_by, rejection_reason, receipt_url, created_at, updated_at FROM purchase_payments_old`);
  q.run('DROP TABLE purchase_payments_old');
  q.run('PRAGMA legacy_alter_table = OFF');
  console.log('[dm] migrated purchase_payments to the new payment statuses');
})();

/* Guest checkout: an order can be placed without an account, so customer_id
 * must be nullable. Old databases were created with NOT NULL - rebuild the
 * table once, preserving every order. */
(() => {
  const row = q.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'vehicle_purchases'`);
  if (!row || !/customer_id\s+INTEGER\s+NOT NULL/i.test(String(row.sql || ''))) return;
  const cols = q.all('PRAGMA table_info(vehicle_purchases)').map((r) => r.name);
  q.run('PRAGMA foreign_keys = OFF');
  q.run('PRAGMA legacy_alter_table = ON');
  q.run('ALTER TABLE vehicle_purchases RENAME TO vehicle_purchases_old');
  q.run(`CREATE TABLE vehicle_purchases (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_reference      TEXT NOT NULL UNIQUE,
    vehicle_id              INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE SET NULL,
    customer_id             INTEGER REFERENCES users(id) ON DELETE CASCADE,
    customer_name           TEXT NOT NULL,
    customer_email          TEXT NOT NULL,
    vehicle_price           REAL NOT NULL,
    currency                TEXT NOT NULL DEFAULT 'USD',
    deposit_amount          REAL NOT NULL DEFAULT 0,
    total_paid              REAL NOT NULL DEFAULT 0,
    status                  TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','payment_awaiting','partially_paid','paid','completed','cancelled','refunded')),
    payment_method          TEXT NOT NULL DEFAULT 'bank_transfer',
    reservation_expires_at  TEXT,
    deposit_paid_at         TEXT,
    fully_paid_at           TEXT,
    completed_at            TEXT,
    admin_confirmed_at      TEXT,
    admin_confirmed_by      TEXT,
    delivery_status         TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','preparing','documentation','shipping','in_transit','delivered','collected')),
    internal_notes          TEXT DEFAULT '',
    created_at              TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  q.run(`INSERT INTO vehicle_purchases (${cols.join(',')}) SELECT ${cols.join(',')} FROM vehicle_purchases_old`);
  q.run('DROP TABLE vehicle_purchases_old');
  q.run('CREATE INDEX IF NOT EXISTS idx_purchases_customer ON vehicle_purchases(customer_id)');
  q.run('CREATE INDEX IF NOT EXISTS idx_purchases_vehicle ON vehicle_purchases(vehicle_id)');
  q.run('CREATE INDEX IF NOT EXISTS idx_purchases_status ON vehicle_purchases(status)');
  q.run('CREATE INDEX IF NOT EXISTS idx_purchases_reference ON vehicle_purchases(purchase_reference)');
  q.run('PRAGMA legacy_alter_table = OFF');
  q.run('PRAGMA foreign_keys = ON');
  console.log('[dm] migrated vehicle_purchases to allow guest checkout');
})();

/* Repair: an earlier rebuild of vehicle_purchases ran with foreign keys
 * enabled, so SQLite rewrote child REFERENCES clauses to the temporary
 * "vehicle_purchases_old" name before that table was dropped. Rebuild any
 * child table that still points at the dropped name. */
(() => {
  for (const name of ['purchase_payments', 'payment_receipts']) {
    const row = q.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, name);
    if (!row || !String(row.sql || '').includes('vehicle_purchases_old')) continue;
    const fixed = String(row.sql).replace(/"vehicle_purchases_old"/g, 'vehicle_purchases');
    const cols = q.all(`PRAGMA table_info(${name})`).map((r) => r.name);
    q.run('PRAGMA foreign_keys = OFF');
    q.run('PRAGMA legacy_alter_table = ON');
    q.run(`ALTER TABLE ${name} RENAME TO ${name}_legacy`);
    q.run(fixed);
    q.run(`INSERT INTO ${name} (${cols.join(',')}) SELECT ${cols.join(',')} FROM ${name}_legacy`);
    q.run(`DROP TABLE ${name}_legacy`);
    q.run('PRAGMA legacy_alter_table = OFF');
    q.run('PRAGMA foreign_keys = ON');
    console.log(`[dm] repaired ${name} foreign key to vehicle_purchases`);
  }
  q.run('CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase ON purchase_payments(purchase_id)');
  q.run('CREATE INDEX IF NOT EXISTS idx_purchase_payments_reference ON purchase_payments(payment_reference)');
  q.run('CREATE INDEX IF NOT EXISTS idx_receipts_purchase ON payment_receipts(purchase_id)');
})();

/* Repair: an earlier table rebuild left payment_receipts referencing a
 * dropped "purchase_payments_old" table. Rebuild it against the live table. */
(() => {
  const row = q.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payment_receipts'`);
  if (!row || !String(row.sql || '').includes('purchase_payments_old')) return;
  q.run('PRAGMA foreign_keys = OFF');
  q.run('ALTER TABLE payment_receipts RENAME TO payment_receipts_legacy');
  q.run(`CREATE TABLE payment_receipts (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id             INTEGER NOT NULL REFERENCES vehicle_purchases(id) ON DELETE CASCADE,
    payment_id              INTEGER REFERENCES purchase_payments(id) ON DELETE SET NULL,
    receipt_number          TEXT NOT NULL UNIQUE,
    receipt_url             TEXT DEFAULT '',
    amount                  REAL NOT NULL,
    currency                TEXT NOT NULL DEFAULT 'USD',
    issued_at               TEXT NOT NULL DEFAULT (datetime('now')),
    created_at              TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  q.run(`INSERT INTO payment_receipts (id, purchase_id, payment_id, receipt_number, receipt_url, amount, currency, issued_at, created_at)
    SELECT id, purchase_id, payment_id, receipt_number, receipt_url, amount, currency, issued_at, created_at FROM payment_receipts_legacy`);
  q.run('CREATE INDEX IF NOT EXISTS idx_receipts_purchase ON payment_receipts(purchase_id)');
  q.run('DROP TABLE payment_receipts_legacy');
  q.run('PRAGMA foreign_keys = ON');
  console.log('[dm] repaired payment_receipts foreign key');
})();

/* Customer chat read receipts: ai_messages.status gained 'read'. SQLite
 * cannot alter a CHECK constraint, so rebuild the table on older databases,
 * preserving every message and its metadata. */
(() => {
  const row = q.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ai_messages'`);
  if (!row || String(row.sql || '').includes("'read'")) return;
  q.run('PRAGMA legacy_alter_table = ON');
  q.run('ALTER TABLE ai_messages RENAME TO ai_messages_old');
  q.run(`CREATE TABLE ai_messages (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id     INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    direction           TEXT NOT NULL CHECK (direction IN ('inbound','outbound','internal')),
    channel             TEXT NOT NULL DEFAULT 'web',
    from_email          TEXT NOT NULL DEFAULT '',
    to_email            TEXT NOT NULL DEFAULT '',
    subject             TEXT NOT NULL DEFAULT '',
    body_text           TEXT NOT NULL DEFAULT '',
    body_html           TEXT NOT NULL DEFAULT '',
    status              TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','delivered','read','received','failed','bounced','skipped')),
    provider            TEXT NOT NULL DEFAULT '',
    provider_message_id TEXT NOT NULL DEFAULT '',
    error               TEXT NOT NULL DEFAULT '',
    meta                TEXT NOT NULL DEFAULT '{}',
    created_at          TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  q.run(`INSERT INTO ai_messages (id, conversation_id, direction, channel, from_email, to_email, subject, body_text, body_html, status, provider, provider_message_id, error, meta, created_at, updated_at)
    SELECT id, conversation_id, direction, channel, from_email, to_email, subject, body_text, body_html, status, provider, provider_message_id, error, meta, created_at, updated_at FROM ai_messages_old`);
  q.run('CREATE INDEX IF NOT EXISTS ai_messages_conv_idx ON ai_messages(conversation_id, created_at)');
  q.run('DROP TABLE ai_messages_old');
  q.run('PRAGMA legacy_alter_table = OFF');
  console.log('[dm] migrated ai_messages to support read receipts');
})();

const jparse = (s, d = []) => { try { return JSON.parse(s); } catch { return d; } };

/* ---------- auth primitives (built-in crypto, no deps) ---------- */
function secret() {
  const f = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s);
  return s;
}
const hashPassword = (pw) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
};
const verifyPassword = (pw, stored) => {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const h = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hash));
};
const signToken = (payload) => {
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return body + '.' + sig;
};
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || Date.now() > p.exp) return null;
    return p;
  } catch { return null; }
}

function logActivity(actor, action, detail = '') {
  q.run('INSERT INTO activities (actor, action, detail) VALUES (?,?,?)', actor, action, detail);
}

module.exports = { db, q, jparse, hashPassword, verifyPassword, signToken, verifyToken, logActivity };
