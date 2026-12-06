/* Verify that the public collection exposes EVERY vehicle and EVERY video in
 * the database — no status filter, no silent pagination cap.
 * Usage: node scripts/verify-collection.mjs [base-url]
 * Exit code 1 if any record is missing. */
import { readFile } from 'node:fs/promises';

const BASE = process.argv[2] || 'https://dmmotorgroup.com';
const env = {};
for (const line of (await readFile('.env.local', 'utf8')).trim().split(/\r?\n/)) {
  const i = line.indexOf('='); if (i > 0) env[line.slice(0, i)] = line.slice(i + 1);
}
const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` };
const db = async (table, q = '') => fetch(`${env.SUPABASE_URL}/rest/v1/${table}${q}`, { headers: H }).then((r) => r.json());
const api = async (path) => fetch(BASE + path).then((r) => r.json());

async function all(path, per) {
  const items = []; let page = 1, pages = 1;
  do {
    const r = await api(`${path}${path.includes('?') ? '&' : '?'}per=${per}&page=${page}`);
    items.push(...(r.items || []));
    pages = Math.max(1, Number(r.pages || 1)); page++;
  } while (page <= pages && page < 10000);
  return items;
}

let failed = false;
for (const [label, table, query, path, per] of [
  ['vehicles', 'vehicles', '?select=id', '/api/vehicles?scope=collection', 100],
  ['videos', 'media', '?type=eq.video&select=id', '/api/videos?scope=collection', 50],
]) {
  const dbRows = await db(table, query);
  const listed = await all(path, per);
  const dbIds = new Set(dbRows.map((r) => r.id));
  const listedIds = new Set(listed.map((r) => r.id));
  const missing = [...dbIds].filter((id) => !listedIds.has(id));
  const extra = [...listedIds].filter((id) => !dbIds.has(id));
  const ok = !missing.length && !extra.length && listed.length === dbIds.size;
  if (!ok) failed = true;
  console.log(`${ok ? '✔' : '✘'} ${label}: database=${dbIds.size} public=${listed.length} missing=${missing.length} extra=${extra.length}`);
  if (missing.length) console.log('  missing ids:', missing.slice(0, 20).join(','));
}
process.exit(failed ? 1 : 0);
