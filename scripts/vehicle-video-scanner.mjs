/* =============================================================================
   DM Motor Group — AI VEHICLE VIDEO SCANNER (runs on the computer with the videos)
   -----------------------------------------------------------------------------
   • Reads the original WhatsApp vehicle videos (never modifies or deletes them)
   • Extracts representative frames locally with ffmpeg
   • Identifies the vehicle with Gemini; unknown fields become "Not verified"
   • De-duplicates by file hash and by identified vehicle identity
   • Writes a research report with PRICE NOT VERIFIED until a human researches
     real comparables and records the sources in the admin dashboard

   Usage:
     node scripts/vehicle-video-scanner.mjs --folder "C:\Users\HP\Downloads" --limit 5
     node scripts/vehicle-video-scanner.mjs --folder "C:\Users\HP\Downloads" --limit 200 --api --api-url http://localhost:3000 --token <admin-token>
   ============================================================================= */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const REPORT_FILE = path.join(ROOT, 'data', 'vehicle-video-reports.json');
const FRAME_DIR = path.join(ROOT, '.tmp-video-scan', 'frames');
const PREFIX = 'vehicle_video_report:';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const folder = arg('folder', 'C:\\Users\\HP\\Downloads');
const limit = Math.max(1, Number(arg('limit', '200')));
/* Rotate models: free-tier quota is per model, so a 429 on one model does not
   stop the scan — the next model in the list is tried automatically. */
const MODELS = ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-flash-latest'];
let modelIndex = 0;
const apiUrl = arg('api-url', 'http://localhost:3000');
const token = arg('token', '');
const useApi = args.includes('--api');

function envFile() {
  const out = {};
  for (const f of ['.env.local', '.dev.vars']) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

async function geminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const env = envFile();
  if (env.GEMINI_API_KEY) return env.GEMINI_API_KEY;
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/ai_secrets?select=value&key=eq.gemini_api_key`, {
      headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
    });
    const rows = await r.json().catch(() => []);
    if (rows && rows[0] && rows[0].value) return rows[0].value;
  }
  throw new Error('No Gemini API key found. Add it in Admin → AI API Settings.');
}

const sha256 = async (file) => {
  const h = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const s = fs.createReadStream(file);
    s.on('data', (c) => h.update(c)); s.on('end', resolve); s.on('error', reject);
  });
  return h.digest('hex');
};
const durationOf = async (file) => {
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { maxBuffer: 1024 * 1024 });
  return Number(String(stdout).trim()) || 0;
};
async function extractFrames(file, hash, duration) {
  const dir = path.join(FRAME_DIR, hash);
  fs.mkdirSync(dir, { recursive: true });
  const points = [0.12, 0.38, 0.64, 0.9].map((p) => Math.max(0.3, Math.min(duration - 0.3, duration * p)));
  const frames = [];
  for (let i = 0; i < points.length; i++) {
    const out = path.join(dir, `f${i + 1}.jpg`);
    try {
      await exec('ffmpeg', ['-y', '-v', 'error', '-ss', String(points[i]), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', out], { maxBuffer: 4 * 1024 * 1024 });
      if (fs.existsSync(out)) frames.push(out);
    } catch {}
  }
  return frames;
}

const IDENTIFY_PROMPT = `You are a vehicle identification specialist. Examine ALL supplied frames from ONE video walkaround.
Return ONLY a JSON object, no markdown, with exactly these keys:
{"make","model","year","trim","engine","transmission","body","exterior","interior","features","condition","vin","confidence","evidence","notVerified"}
Rules:
- Use only what is genuinely visible or legible in the frames. Do NOT guess.
- For anything you cannot confirm, write exactly "Not verified".
- year must be a 4-digit number or "Not verified". vin only if a VIN plate/number is actually readable, otherwise "Not verified".
- confidence: one of High, Medium, Low.
- evidence: short factual description of what in the video supports the identification.
- notVerified: array of field names you could not confirm.
- features/interior/exterior/condition: arrays of short observed facts, or ["Not verified"].
Be conservative: a badge, grille, headlight shape or body shape is acceptable evidence; invented trim levels are not.`;

async function identify(frames, key) {
  const parts = frames.map((f) => ({ inline_data: { mime_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } }));
  let lastError = '';
  for (let attempt = 0; attempt < MODELS.length; attempt++) {
    const model = MODELS[(modelIndex + attempt) % MODELS.length];
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: IDENTIFY_PROMPT }, ...parts] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { lastError = j.error && j.error.message ? String(j.error.message).slice(0, 160) : `Gemini HTTP ${r.status}`; continue; }
    const text = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
    if (!text) { lastError = 'Gemini returned no identification.'; continue; }
    modelIndex = (modelIndex + attempt) % MODELS.length;
    return JSON.parse(String(text).replace(/^```json\s*|```$/g, '').trim());
  }
  throw new Error(`All AI models unavailable: ${lastError}`);
}
const norm = (v) => (v == null || v === '' || String(v).toLowerCase() === 'not verified' ? 'Not verified' : Array.isArray(v) ? v : String(v));
const identity = (i) => `${norm(i.make)}|${norm(i.model)}|${norm(i.year)}|${norm(i.trim)}`.toLowerCase();

function loadReports() {
  try { return JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8')); } catch { return []; }
}
function saveReports(reports) {
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(REPORT_FILE, JSON.stringify(reports, null, 2));
}
function saveLocal(report) {
  try {
    const { q } = require(path.join(ROOT, 'lib', 'db.js'));
    q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', PREFIX + report.hash, JSON.stringify(report).slice(0, 20000));
    return true;
  } catch (e) { console.log('  local DB save failed:', e.message); return false; }
}
async function saveApi(report) {
  if (!token) return false;
  const r = await fetch(`${apiUrl}/api/admin/video-scan/import`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'DMAdmin', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ report }),
  });
  return r.ok;
}
/* Push the report into the production admin dashboard using the server-side
   key. This is how the laptop scanner fills the live system without exposing
   the key to the browser. */
async function saveCloud(report) {
  const env = envFile();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return false;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/set_settings`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p: { [`${PREFIX}${report.hash}`]: JSON.stringify(report).slice(0, 20000) } }),
  });
  return r.ok;
}
/* Store the ORIGINAL video in the dealership's storage bucket — no synthetic
   images or re-encoded copies are created. */
async function uploadOriginalVideo(report, file, hash) {
  const env = envFile();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY || !args.includes('--upload-video')) return;
  const object = `video-scans/${hash}.mp4`;
  const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/vehicle-media/${object}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'content-type': 'video/mp4', 'x-upsert': 'true' },
    body: fs.readFileSync(file),
  });
  if (r.ok) report.videoUrl = `${env.SUPABASE_URL}/storage/v1/object/public/vehicle-media/${object}`;
  else report.uploadError = `Video upload failed (HTTP ${r.status}).`;
}

async function main() {
  if (!fs.existsSync(folder)) throw new Error(`Video folder not found: ${folder}`);
  const key = await geminiKey();
  const videos = fs.readdirSync(folder).filter((f) => /^WhatsApp Video .*\.mp4$/i.test(f)).sort();
  console.log(`Found ${videos.length} WhatsApp videos in ${folder}`);
  const reports = loadReports();
  let processed = 0, skipped = 0, failed = 0;
  /* Only successful reports count. A video that failed because of an API
   * error must be retried on the next run, never skipped as "already scanned". */
  const seen = new Map(reports.filter((r) => r && !r.error && r.identified && r.identified.make && r.identified.make !== 'Not verified').map((r) => [identity(r.identified), r.hash]));

  for (const name of videos) {
    if (processed >= limit) break;
    const file = path.join(folder, name);
    let hash;
    try { hash = await sha256(file); } catch (e) { console.log(`✗ ${name}: ${e.message}`); failed++; continue; }
    const existing = reports.find((r) => r && r.hash === hash);
    if (existing && !existing.error) { skipped++; console.log(`– ${name}: already scanned (duplicate file)`); continue; }
    const replaceIndex = existing ? reports.indexOf(existing) : -1;
    try {
      const duration = await durationOf(file);
      const frames = await extractFrames(file, hash, duration);
      if (!frames.length) throw new Error('Could not extract frames from this video.');
      const identified = await identify(frames, key);
      const i = {
        make: norm(identified.make), model: norm(identified.model), year: norm(identified.year),
        trim: norm(identified.trim), engine: norm(identified.engine), transmission: norm(identified.transmission),
        body: norm(identified.body), exterior: norm(identified.exterior), interior: norm(identified.interior),
        features: norm(identified.features), condition: norm(identified.condition), vin: norm(identified.vin),
      };
      const dup = seen.get(identity(i));
      const report = {
        hash, sourceFile: name, originalPath: file, duration, frames,
        identified: i, confidence: norm(identified.confidence),
        evidence: String(identified.evidence || 'Not verified').slice(0, 1200),
        notVerified: Array.isArray(identified.notVerified) ? identified.notVerified.slice(0, 30) : [],
        duplicateOf: dup || null,
        status: 'needs_review',
        priceResearch: { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', sources: [], researchedAt: null, method: 'Not yet researched — add real comparables and links in Admin → AI Vehicle Video Scanner.' },
        scannedAt: new Date().toISOString(), error: '',
      };
      await uploadOriginalVideo(report, file, hash);
      if (replaceIndex >= 0) reports[replaceIndex] = report; else reports.push(report);
      if (!dup) seen.set(identity(i), hash);
      saveReports(reports);
      saveLocal(report);
      await saveCloud(report);
      if (useApi) await saveApi(report);
      processed++;
      console.log(`✓ ${name} → ${i.make} ${i.model} ${i.year}${dup ? ` (duplicate of ${String(dup).slice(0, 10)})` : ''}`);
    } catch (e) {
      /* Never silently skip: record the failure for admin review. */
      const report = { hash, sourceFile: name, originalPath: file, identified: {}, confidence: 'Not verified', evidence: '', notVerified: [], duplicateOf: null, status: 'needs_review', priceResearch: { status: 'PRICE NOT VERIFIED', sources: [] }, scannedAt: new Date().toISOString(), error: `Identification failed: ${e.message}` };
      if (replaceIndex >= 0) reports[replaceIndex] = report; else reports.push(report);
      saveReports(reports); saveLocal(report); await saveCloud(report);
      if (useApi) await saveApi(report);
      failed++; console.log(`✗ ${name}: ${e.message}`);
    }
  }
  console.log(`\nProcessed ${processed}, already scanned ${skipped}, failed ${failed}. Total reports: ${reports.length}`);
  console.log(`Report file: ${REPORT_FILE}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
