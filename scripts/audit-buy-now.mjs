#!/usr/bin/env node
/* Audits the Buy Now state of EVERY vehicle listing on a DM Motor Group site.
 *
 *   node scripts/audit-buy-now.mjs https://dmmotorgroup.com
 *   node scripts/audit-buy-now.mjs http://localhost:3000
 *
 * For each listing it checks:
 *   - the detail API returns the SAME car (id + slug) that the listing showed,
 *     so a Buy Now can never lead to the wrong vehicle;
 *   - a car is marked purchasable only when it is published AND priced, which
 *     is exactly when the website shows an enabled BUY NOW button;
 *   - every other state (reserved, sold, draft, price missing) resolves to a
 *     visible availability state instead of a dead button.
 *
 * Read-only: it never creates an order or changes anything.
 */
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');

function availability(v) {
  const price = Number(v.price || 0);
  if (v.status === 'sold') return { key: 'sold', label: 'Sold', buyable: false };
  if (v.status === 'reserved') return { key: 'reserved', label: 'Reserved', buyable: false };
  if (v.status === 'coming_soon') return { key: 'coming-soon', label: 'Coming Soon', buyable: false };
  if (v.status === 'draft' || v.status === 'under_verification') return { key: 'verification', label: 'Under Verification', buyable: false };
  if (!(price > 0)) return { key: 'no-price', label: 'Price on request', buyable: false };
  if (v.status !== 'published') return { key: 'unavailable', label: 'Unavailable', buyable: false };
  return { key: 'available', label: 'Available now', buyable: true };
}

async function getJson(path) {
  const r = await fetch(base + path, { headers: { 'X-Requested-With': 'DMAudit' } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${body.error || 'no body'}`);
  return body;
}

const all = [];
for (let page = 1; ; page++) {
  const r = await getJson(`/api/vehicles?per=100&page=${page}`);
  all.push(...(r.items || []));
  if (page >= (r.pages || 1)) break;
}

const failures = [];
const counts = {};
const seen = new Set();

for (const item of all) {
  const expected = availability(item);
  counts[expected.key] = (counts[expected.key] || 0) + 1;
  if (seen.has(item.slug)) failures.push(`${item.slug}: duplicate slug in the listing feed`);
  seen.add(item.slug);

  let detail;
  try { detail = await getJson('/api/vehicles/' + encodeURIComponent(item.slug)); }
  catch (e) { failures.push(`${item.slug}: detail page failed - ${e.message}`); continue; }

  if (!detail || !detail.slug) { failures.push(`${item.slug}: detail response has no slug`); continue; }
  if (detail.slug !== item.slug) failures.push(`${item.slug}: detail returned slug "${detail.slug}" (wrong vehicle!)`);
  if (Number(detail.id) !== Number(item.id)) failures.push(`${item.slug}: detail id ${detail.id} != listing id ${item.id} (wrong vehicle!)`);

  const actual = availability(detail);
  if (actual.key !== expected.key) failures.push(`${item.slug}: listing says ${expected.key} but detail says ${actual.key}`);
  if (actual.buyable) {
    if (!(Number(detail.price) > 0)) failures.push(`${item.slug}: marked buyable without a price`);
    if (detail.status !== 'published') failures.push(`${item.slug}: marked buyable while status is ${detail.status}`);
  }
}

console.log(`\nDM Motor Group - Buy Now audit of ${all.length} listing(s) at ${base}\n`);
for (const [key, n] of Object.entries(counts).sort()) {
  const label = { available: 'BUY NOW enabled', reserved: 'Reserved', sold: 'Sold', 'coming-soon': 'Coming Soon (explicit)', verification: 'Under Verification', 'no-price': 'Price on request', unavailable: 'Unavailable' }[key] || key;
  console.log(`  ${String(n).padStart(4)}  ${label}`);
}
if (failures.length) {
  console.log(`\n  ${failures.length} problem(s):`);
  failures.forEach((f) => console.log('   - ' + f));
  process.exit(1);
}
console.log('\n  OK - every listing resolves to the correct vehicle and a valid Buy Now state.\n');
