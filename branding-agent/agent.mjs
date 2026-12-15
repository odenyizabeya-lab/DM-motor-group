#!/usr/bin/env node
/* =============================================================================
 * DM Motor Group — branding renderer agent.
 *
 * Runs anywhere Node 18+ and ffmpeg/ffprobe are installed (your PC left on,
 * a small VPS, etc.). Cloudflare Workers cannot transcode video, so the
 * website sends each YouTube-bound video here; the agent renders:
 *   premium intro card (logo + slogan) -> vehicle video with subtle
 *   top-right logo watermark + website text -> outro card (logo + slogan
 *   + call to action), formatted for Shorts (1080x1920) or standard
 *   YouTube (1920x1080), then hands the finished MP4 back (uploaded to
 *   Supabase Storage `vehicle-media` when configured, else served from
 *   this machine at an unguessable /files/<token>.mp4 URL with Range).
 *
 * Env:
 *   PORT=8787
 *   BRANDING_SECRET=...        shared secret the worker sends (required for /brand)
 *   SUPABASE_URL=...           optional: upload branded files to Storage
 *   SUPABASE_SERVICE_KEY=...   optional (same)
 *   BRAND_BUCKET=vehicle-media optional
 *   LOGO_PATH=...              optional transparent logo override
 *   DATA_DIR=./data            local render/job storage
 *
 * CLI test render (no server):
 *   node agent.mjs --render in.mp4 out.mp4 [--shorts|--standard]
 *   node agent.mjs --render in.mp4 out.mp4 --intro 2.5 --outro 3 --no-watermark
 * ========================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BRAND, detectFormat, buildFilterGraph } from '../shared/branding.js';

const ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const FILES_DIR = path.join(DATA_DIR, 'files');
const JOBS = new Map();
const PORT = +(process.env.PORT || 8787);
const SECRET = String(process.env.BRANDING_SECRET || '');
const LOGO_PATH = process.env.LOGO_PATH || path.join(ROOT, 'public', 'assets', 'dm-motor-group-logo-transparent.png');
const FPS = 30;

fs.mkdirSync(FILES_DIR, { recursive: true });

const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { windowsHide: true, cwd: opts.cwd });
  let err = '';
  p.stderr.on('data', (c) => { err += c; if (err.length > 20000) err = err.slice(-20000); });
  p.on('error', reject);
  p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${err.slice(-1500)}`))));
});
const execOut = (cmd, args) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { windowsHide: true });
  let out = '', err = '';
  p.stdout.on('data', (c) => { out += c; });
  p.stderr.on('data', (c) => { err += c; });
  p.on('error', reject);
  p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${(err || out).slice(-1200)}`))));
});
async function ffmpegOk() {
  try { await execOut('ffmpeg', ['-version']); return true; } catch { return false; }
}
function pickFont(candidates) {
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch {} }
  return '';
}
const fonts = {
  heading: pickFont([
    'C:/Windows/Fonts/georgia.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
  ]),
  headingBold: pickFont([
    'C:/Windows/Fonts/georgiab.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  ]),
  body: pickFont([
    'C:/Windows/Fonts/arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  ]),
  bodyBold: pickFont([
    'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  ]),
};
/* Copy fonts next to the agent data dir and reference them RELATIVELY in
 * the filtergraph ("fonts/arial.ttf"): an absolute Windows path embeds a
 * drive-letter colon that ffmpeg's filter parser cannot be made to accept
 * reliably through process spawning. */
function localFont(absPath) {
  if (!absPath) return '';
  try {
    const dir = path.join(DATA_DIR, 'fonts');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(absPath));
    if (!fs.existsSync(dest)) fs.copyFileSync(absPath, dest);
    return `fonts/${path.basename(absPath)}`;
  } catch { return ''; }
}
const localFonts = {
  heading: localFont(fonts.heading), body: localFont(fonts.body),
  headingBold: localFont(fonts.headingBold), bodyBold: localFont(fonts.bodyBold),
};

async function probe(file) {
  const j = JSON.parse(await execOut('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
  const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
  return {
    width: +(v.width || 0), height: +(v.height || 0),
    durationSec: +(j.format?.duration || v.duration || 0),
    hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio'),
  };
}

/** Render one branded file. opts: {input, output, brand:{...}, forceFormat, vehicle:{brand,model,year,price,currency,location}} */
export async function renderBranded({ input, output, brand = {}, forceFormat = '', vehicle = null }) {
  if (!fs.existsSync(LOGO_PATH)) throw new Error(`Transparent logo not found at ${LOGO_PATH}`);
  const meta = await probe(input);
  const det = forceFormat === 'shorts'
    ? { format: 'shorts', isShorts: true, canvasW: 1080, canvasH: 1920 }
    : forceFormat === 'standard'
      ? { format: 'standard', isShorts: false, canvasW: 1920, canvasH: 1080 }
      : detectFormat(meta);
  const graph = buildFilterGraph({
    canvasW: det.canvasW, canvasH: det.canvasH, fps: FPS,
    introSeconds: brand.introSeconds ?? 3, outroSeconds: brand.outroSeconds ?? 3.5,
    mainDuration: meta.durationSec, hasAudio: meta.hasAudio, watermark: brand.watermark !== false,
    slogan: brand.slogan || BRAND.slogan, cta: brand.cta || BRAND.cta, siteText: BRAND.siteText,
    fontFile: localFonts.body, headingFontFile: localFonts.heading || localFonts.body,
    headingBoldFontFile: localFonts.headingBold, bodyBoldFontFile: localFonts.bodyBold,
    vehicle,
  });
  await run('ffmpeg', [
    '-y', '-i', input,
    '-loop', '1', '-framerate', String(FPS), '-i', LOGO_PATH,
    '-filter_complex', graph,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
    output,
  ], { cwd: DATA_DIR });
  const st = fs.statSync(output);
  const outMeta = await probe(output).catch(() => ({}));
  return { format: det.format, isShorts: det.isShorts, width: outMeta.width || det.canvasW, height: outMeta.height || det.canvasH, durationSec: outMeta.durationSec || 0, sizeBytes: st.size, source: meta };
}

async function uploadToStorage(file, vehicleId, slugHint, ext = 'mp4', mime = 'video/mp4') {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_KEY || '');
  if (!base || !key) return null;
  const bucket = process.env.BRAND_BUCKET || 'vehicle-media';
  const name = `${String(slugHint || 'vehicle').replace(/[^a-z0-9-]+/gi, '-').slice(0, 60)}-branded-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}.${ext}`;
  const objectPath = vehicleId ? `v${vehicleId}/${name}` : `branded/${name}`;
  const body = fs.readFileSync(file);
  const r = await fetch(`${base}/storage/v1/object/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': mime, 'x-upsert': 'false' },
    body,
  });
  if (!r.ok) throw new Error(`Storage upload failed (HTTP ${r.status}): ${(await r.text().catch(() => '')).slice(0, 300)}`);
  return `${base}/storage/v1/object/public/${bucket}/${objectPath}`;
}

/* Branded 1280x720 thumbnail: poster frame + DM logo (bottom-left) +
 * website pill (bottom-right). Synchronous single-frame render. */
export async function renderThumbnail({ sourceUrl, output }) {
  if (!fs.existsSync(LOGO_PATH)) throw new Error(`Transparent logo not found at ${LOGO_PATH}`);
  const fontOpt = localFonts.body ? `fontfile=${localFonts.body.replace(/:/g, '\\:')}:` : '';
  const graph = `[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1[bg];` +
    `[1:v]scale=170:-1:flags=lanczos,format=rgba[lg];` +
    `[bg][lg]overlay=28:H-h-28:format=auto,` +
    `drawtext=${fontOpt}text='${BRAND.siteText}':fontsize=58:fontcolor=white:x=W-text_w-40:y=H-text_h-48:box=1:boxcolor=black@0.5:boxborderw=16,format=yuvj420p[out]`;
  /* seek to 1.5s for video posters; retry from frame 0 for still images
   * (seeking past a still image's duration yields zero frames) */
  const attempt = async (seek) => {
    try { fs.unlinkSync(output); } catch {}
    await run('ffmpeg', [
      '-y', ...(seek ? ['-ss', '1.5'] : []), '-i', sourceUrl,
      '-i', LOGO_PATH, '-filter_complex', graph, '-map', '[out]',
      '-frames:v', '1', '-q:v', '2', output,
    ], { cwd: DATA_DIR });
    return fs.existsSync(output) && fs.statSync(output).size > 1024;
  };
  if (!(await attempt(true)) && !(await attempt(false))) {
    throw new Error('thumbnail render produced no image');
  }
  return { sizeBytes: fs.statSync(output).size };
}

function authorized(req) {
  if (!SECRET) return true;
  const h = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = String(req.headers['x-branding-secret'] || '');
  return h === SECRET || s === SECRET;
}
const sendJson = (res, code, obj) => {
  const b = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(b) });
  res.end(b);
};

async function processJob(job, payload) {
  job.status = 'rendering';
  const id = job.id;
  const srcPath = path.join(FILES_DIR, `${id}-src.mp4`);
  const outPath = path.join(FILES_DIR, `${id}.mp4`);
  try {
    const r = await fetch(payload.sourceUrl);
    if (!r.ok) throw new Error(`Source video fetch failed (HTTP ${r.status})`);
    fs.writeFileSync(srcPath, Buffer.from(await r.arrayBuffer()));
    const result = await renderBranded({
      input: srcPath, output: outPath,
      brand: payload.brand || {}, forceFormat: String(payload.format || ''),
      vehicle: payload.vehicle && typeof payload.vehicle === 'object' ? payload.vehicle : null,
    });
    let url = null;
    try { url = await uploadToStorage(outPath, payload.vehicleId, payload.slug || payload.vehicleLabel); } catch (e) { job.storageError = String(e.message || e).slice(0, 300); }
    if (!url) {
      /* local-file mode: unguessable token filename acts as the capability URL */
      if (!fs.existsSync(outPath)) throw new Error('Rendered file missing');
      url = `__LOCAL_FILE__:${id}.mp4`;
      job.localFile = `${id}.mp4`;
    } else {
      try { fs.unlinkSync(outPath); } catch {}
    }
    try { fs.unlinkSync(srcPath); } catch {}
    job.status = 'done';
    job.result = { ...result, url, finishedAt: new Date().toISOString() };
  } catch (e) {
    job.status = 'failed';
    job.error = String(e && e.message || e).slice(0, 600);
    try { fs.unlinkSync(srcPath); } catch {}
  }
}

function serveFile(req, res, name) {
  const safe = path.basename(name);
  const file = path.join(FILES_DIR, safe);
  if (!fs.existsSync(file)) return sendJson(res, 404, { ok: false, error: 'file not found' });
  const size = fs.statSync(file).size;
  const range = String(req.headers.range || '');
  const m = range.match(/bytes=(\d*)-(\d*)/);
  if (m) {
    const start = m[1] ? +m[1] : 0;
    const end = m[2] ? +m[2] : size - 1;
    res.writeHead(206, {
      'content-type': 'video/mp4', 'accept-ranges': 'bytes',
      'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1,
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': size });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (u.pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'dm-branding-agent', ffmpeg: await ffmpegOk(), fonts: !!localFonts.body, jobs: JOBS.size, storage: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) });
    }
    if (u.pathname.startsWith('/files/')) {
      const token = u.pathname.slice('/files/'.length);
      return serveFile(req, res, token);
    }
    if (!authorized(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    if (req.method === 'POST' && u.pathname === '/brand') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { ok: false, error: 'invalid JSON' }); }
        if (!payload.sourceUrl) return sendJson(res, 400, { ok: false, error: 'sourceUrl required' });
        const id = 'job' + Date.now().toString(36) + crypto.randomBytes(6).toString('hex');
        const job = { id, status: 'queued', createdAt: new Date().toISOString() };
        JOBS.set(id, job);
        processJob(job, payload).catch(() => {});
        sendJson(res, 202, { ok: true, jobId: id, status: job.status });
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/thumbnail') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', async () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { ok: false, error: 'invalid JSON' }); }
        if (!payload.sourceUrl) return sendJson(res, 400, { ok: false, error: 'sourceUrl required' });
        const id = 'thumb' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
        const outPath = path.join(FILES_DIR, `${id}.jpg`);
        try {
          await renderThumbnail({ sourceUrl: payload.sourceUrl, output: outPath });
          let url = await uploadToStorage(outPath, payload.vehicleId, payload.slug || 'thumb', 'jpg', 'image/jpeg').catch(() => null);
          if (!url) url = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}/files/${id}.jpg`;
          else { try { fs.unlinkSync(outPath); } catch {} }
          sendJson(res, 200, { ok: true, url });
        } catch (e) {
          sendJson(res, 502, { ok: false, error: String(e && e.message || e).slice(0, 400) });
        }
      });
      return;
    }
    const jm = u.pathname.match(/^\/jobs\/([\w-]+)$/);
    if (req.method === 'GET' && jm) {
      const job = JOBS.get(jm[1]);
      if (!job) return sendJson(res, 404, { ok: false, error: 'job not found' });
      const out = { ok: true, jobId: job.id, status: job.status, createdAt: job.createdAt };
      if (job.status === 'done' && job.result) {
        out.result = { ...job.result };
        out.result.url = String(job.result.url).startsWith('__LOCAL_FILE__:')
          ? `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}/files/${String(job.result.url).slice('__LOCAL_FILE__:'.length)}`
          : job.result.url;
      }
      if (job.error) out.error = job.error;
      if (job.storageError) out.storageError = job.storageError;
      return sendJson(res, 200, out);
    }
    return sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: String(e && e.message || e).slice(0, 400) });
  }
});

/* hourly cleanup of finished jobs older than 24h (local files only) */
setInterval(() => {
  const cutoff = Date.now() - 24 * 3600e3;
  for (const [id, job] of JOBS) {
    if ((job.status === 'done' || job.status === 'failed') && Date.parse(job.createdAt || 0) < cutoff) {
      if (job.localFile) { try { fs.unlinkSync(path.join(FILES_DIR, job.localFile)); } catch {} }
      JOBS.delete(id);
    }
  }
}, 3600e3).unref?.();

/* ---------------- CLI mode ---------------- */
const argv = process.argv.slice(2);
if (argv[0] === '--render') {
  const [input, output] = argv.slice(1, 3);
  if (!input || !output) { console.error('usage: node agent.mjs --render <in.mp4> <out.mp4> [--shorts|--standard] [--intro N] [--outro N] [--no-watermark]'); process.exit(2); }
  const brand = {};
  let forceFormat = '';
  for (let i = 3; i < argv.length; i++) {
    if (argv[i] === '--shorts') forceFormat = 'shorts';
    else if (argv[i] === '--standard') forceFormat = 'standard';
    else if (argv[i] === '--no-watermark') brand.watermark = false;
    else if (argv[i] === '--intro') brand.introSeconds = +argv[++i];
    else if (argv[i] === '--outro') brand.outroSeconds = +argv[++i];
  }
  renderBranded({ input, output, brand, forceFormat })
    .then((r) => { console.log(JSON.stringify(r)); process.exit(0); })
    .catch((e) => { console.error('RENDER FAILED:', e.message); process.exit(1); });
} else {
  server.listen(PORT, () => console.log(`DM Motor Group branding agent listening on :${PORT} (ffmpeg fonts: heading=${fonts.heading || 'default'} body=${fonts.body || 'default'})`));
}
export default { renderBranded, renderThumbnail };
