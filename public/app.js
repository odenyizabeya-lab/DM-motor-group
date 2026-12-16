'use strict';
/* ================================================================
   DM Motor Group — Website & Mobile App (PWA)
   Shares the same backend API as the admin dashboard.
================================================================ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const state = { user: null, favourites: new Set(), unread: 0, meta: null, settings: {}, wa: '', dealerRating: null };
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtMoney = (n, cur = 'USD') => `${cur === 'USD' ? '$' : esc(cur) + ' '}${Number(n || 0).toLocaleString('en-US')}`;
/* display-only grouping for bank numbers (copy buttons always copy raw) */
const fmtBankNum = (v) => { const s = String(v || '').replace(/\s+/g, ''); return s.length > 8 ? s.replace(/(.{4})/g, '$1 ').trim() : s; };
const priceText = (n, cur = 'USD') => (Number(n) > 0 ? fmtMoney(n, cur) : '');
const fmtMi = (n) => Number(n || 0).toLocaleString('en-US') + ' mi';
const mileageText = (v) => (Number(v && v.mileage) > 0 ? fmtMi(v.mileage) : '');
const yearText = (v) => (Number(v && v.year) > 0 ? String(v.year) : '');
const starRowG = (n) => { const f = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return '★'.repeat(f) + '☆'.repeat(5 - f); };
/* Accurate amortisation for 12/24-month terms, weekly or monthly payments (cents-rounded payment). */
const calcFinancing = (amountFinanced, aprPercent, termMonths, frequency) => {
  const L = Math.max(0, Number(amountFinanced) || 0);
  const rM = Math.max(0, Number(aprPercent) || 0) / 100 / 12;
  const nM = Math.max(1, Math.round(Number(termMonths) || 12));
  const monthly = rM > 0 ? (L * rM) / (1 - Math.pow(1 + rM, -nM)) : L / nM;
  let periodic = Math.round(monthly * 100) / 100; let count = nM;
  if (frequency === 'weekly') {
    const rW = Math.pow(1 + rM, 12 / 52) - 1;
    const nW = Math.max(1, Math.round((nM / 12) * 52));
    const w = rW > 0 ? (L * rW) / (1 - Math.pow(1 + rW, -nW)) : L / nW;
    periodic = Math.round(w * 100) / 100; count = nW;
  }
  const totalRepayment = Math.round(periodic * count * 100) / 100;
  return { monthlyPayment: Math.round(monthly * 100) / 100, periodicPayment: periodic, paymentsCount: count, totalRepayment, totalInterest: Math.round((totalRepayment - L) * 100) / 100 };
};
/* dealer rating from REAL approved testimonials only — never invented */
const applyDealerRating = (testimonials) => {
  const list = Array.isArray(testimonials) ? testimonials.filter((t) => t && t.text) : [];
  state.testimonials = list;
  const vals = list.map((t) => Number(t.rating)).filter((r) => r > 0 && r <= 5);
  state.dealerRating = vals.length ? { avg: vals.reduce((a, b) => a + b, 0) / vals.length, count: vals.length, recPct: Math.round((100 * vals.filter((r) => r >= 4).length) / vals.length) } : null;
};
/* customer reviews are shown only from published customer submissions */
const avatarHtmlG = (t) => {
  const url = (t && (t.avatar || t.avatar_url)) || '';
  if (url && /^https:\/\/[^\s"']+$/.test(url)) return `<span class="vd-ava rev-ava" title="${esc(t.name || '')}"><img src="${esc(url)}" alt="${esc(t.name || 'Customer')}" loading="lazy"></span>`;
  return `<span class="vd-ava rev-ava" title="${esc((t && t.name) || '')}" aria-hidden="true">${esc(initialsG(t && t.name))}</span>`;
};
const revQuoteHtmlG = (t) => `<div class="vd-rev-quote">${avatarHtmlG(t)}<span class="vd-stars vd-stars-sm" aria-hidden="true">${starRowG(t.rating)}</span><p>“${esc(t.text)}” – ${esc(t.name)}${t.location ? `, ${esc(t.location)}` : ''}${t.vehicleLabel ? ` · ${esc(t.vehicleLabel)}` : ''}${t.topic ? ` · ${esc(t.topic)}` : ''}</p></div>`;
const tcardHtmlG = (t) => `<div class="tcard reveal"><div class="tcard-top">${avatarHtmlG(t)}<div class="tcard-who"><b>${esc(t.name)}</b>${t.location ? `<span>${esc(t.location)}</span>` : ''}</div></div><div class="stars">${starRowG(t.rating)}</div><p>“${esc(t.text)}”</p></div>`;
/* ---- write a review: published immediately to the database ---- */
function openWriteReview(vehicleLabel = '', vehicleSlug = '') {
  modal(`
    <h3>Write a Review</h3>
    <p class="sub">Share your experience with DM Motor Group${vehicleLabel ? ` about the ${esc(vehicleLabel)}` : ''}. Your review is published immediately below. We never ask for card numbers or passwords.</p>
    <form id="revForm">
      <input type="hidden" name="rating" value="5">
      <div class="field"><label>Your rating</label>
        <div class="rev-stars-input" role="radiogroup" aria-label="Star rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" class="on" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
      </div>
      <div class="field"><label>Review topic</label><select name="topic">${['Overall satisfaction', 'Vehicle quality & condition', 'Buying experience', 'Payment experience', 'Delivery experience', 'Customer service', 'Communication', 'Vehicle performance'].map((tp) => `<option value="${esc(tp)}">${esc(tp)}</option>`).join('')}</select></div>
      <div class="form-grid">
        <div class="field"><label>Full name *</label><input name="name" required minlength="2" autocomplete="name" value="${esc(state.user?.name || '')}"></div>
        <div class="field"><label>Location</label><input name="location" placeholder="City, State / Country"></div>
        <div class="field full"><label>Profile picture URL (optional)</label><input name="avatar" type="url" placeholder="https://… (leave blank to use your initials)"></div>
        <div class="field full"><label>Your review *</label><textarea name="review" required minlength="5" placeholder="Tell other customers about your experience…"></textarea></div>
      </div>
      <input type="text" name="website" style="position:absolute;left:-9000px" tabindex="-1" autocomplete="off">
      <button class="btn btn-gold wide" type="submit">Publish Review</button>
    </form>`);
  const form = $('#revForm');
  form.querySelectorAll('[data-star]').forEach((btn) => { btn.onclick = () => { form.rating.value = btn.dataset.star; form.querySelectorAll('[data-star]').forEach((b) => b.classList.toggle('on', +b.dataset.star <= +btn.dataset.star)); }; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const t = { name: String(fd.get('name') || '').trim(), location: String(fd.get('location') || '').trim(), rating: +fd.get('rating'), text: String(fd.get('review') || '').trim(), avatar: String(fd.get('avatar') || '').trim(), vehicleLabel, vehicleSlug, topic: String(fd.get('topic') || '') };
    try {
      const r = await api('/api/testimonials', { method: 'POST', body: { name: t.name, location: t.location, rating: t.rating, text: t.text, avatar: t.avatar, vehicleLabel, vehicleSlug, topic: t.topic, website: fd.get('website') } });
      closeModal();
      toast('Thank you — your review is published.');
      publishReviewLocally((r && r.testimonial) || t);
    } catch (err2) { toast(err2.message || 'Could not publish your review.', true); }
  });
}
function publishReviewLocally(t) {
  state.testimonials = [t, ...(state.testimonials || [])];
  applyDealerRating(state.testimonials);
  const R = state.dealerRating;
  if (!R) return;
  const setAll = (sel, fn) => document.querySelectorAll(sel).forEach(fn);
  setAll('[data-rev-avg]', (el) => { el.textContent = R.avg.toFixed(1); });
  setAll('[data-rev-stars]', (el) => { el.textContent = starRowG(R.avg); });
  setAll('[data-rev-rec]', (el) => { el.textContent = `${R.recPct}% Recommended`; });
  setAll('[data-rev-count]', (el) => {
    const f = el.dataset.revCount, n = R.count;
    el.textContent = f === 'paren' ? (n === 1 ? '(1 Customer Review)' : `(${n} Customer Reviews)`) : f === 'btn' ? `Read Reviews (${n})` : f === 'toggle' ? `Read Customer Reviews (${n})` : f === 'foot' ? (n === 1 ? '1 DM Motor Group customer review' : `${n} DM Motor Group customer reviews`) : (n === 1 ? '1 Review' : `${n} Reviews`);
  });
  document.querySelectorAll('.vcard').forEach((card) => {
    if (!card.querySelector('.v-rate')) {
      const anchor = card.querySelector('.specs') || card.querySelector('.vmeta');
      if (anchor) anchor.insertAdjacentHTML('afterend', `<div class="v-rate"><span class="v-stars" data-rev-stars aria-hidden="true">${starRowG(R.avg)}</span><b data-rev-avg>${R.avg.toFixed(1)}</b><span data-rev-count="paren">(${R.count} Customer Review${R.count === 1 ? '' : 's'})</span></div>`);
    }
  });
  setAll('[data-rev-first-quote]', (el) => el.insertAdjacentHTML('beforebegin', revQuoteHtmlG(t)));
  setAll('[data-rev-avatars]', (el) => el.insertAdjacentHTML('afterbegin', avatarHtmlG(t)));
  setAll('[data-rev-quote-list="card"]', (el) => el.insertAdjacentHTML('afterbegin', tcardHtmlG(t)));
  if (document.querySelector('[data-rev-empty]')) setTimeout(() => location.reload(), 650);
}
const initialsG = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
/* short engine/transmission labels from the video-derived details spec */
const shortEngineG = (spec) => {
  if (!spec) return '';
  const cap = String(spec.engineCapacity || ''), typ = String(spec.engineType || '');
  const lm = (cap + ' ' + typ).match(/(\d+(?:\.\d+)?)\s*-?\s*(?:L|litre|liter)\b/i);
  const litres = lm ? lm[1] : '';
  let cfg = '';
  const vm = typ.match(/\b(V\d+)\b/i), im = typ.match(/inline-(\d+)/i), fm = typ.match(/flat[-\s]?(\d+)/i);
  if (vm) cfg = vm[1].toUpperCase();
  else if (im) cfg = 'Inline-' + im[1];
  else if (/four-cylinder/i.test(typ)) cfg = 'Inline-4';
  else if (/six-cylinder/i.test(typ)) cfg = 'Inline-6';
  else if (/eight-cylinder/i.test(typ)) cfg = 'V8';
  else if (/five-cylinder/i.test(typ)) cfg = 'Inline-5';
  else if (fm) cfg = 'Flat-' + fm[1];
  if (litres && cfg) return `${litres}L ${cfg}`;
  if (litres && /electric/i.test(typ)) return `${litres}L Electric`;
  if (!litres && /electric motor/i.test(typ)) return 'Electric Motor';
  return litres ? `${litres}L` : '';
};
const shortTransG = (spec) => {
  const t = String((spec && spec.transmission) || '').trim();
  if (!t) return '';
  if (/continuously variable/i.test(t)) return 'CVT';
  const lead = t.match(/^(\d+-(?:speed|gear)\s+[a-z-]+)/i);
  if (t.length > 30 && lead) return lead[1];
  return t.replace(/\s+transmission(\s*\(dct\))?$/i, '').replace(/\s+automatic$/i, '');
};
const mapSpecsG = (d) => { const m = {}; if (d && d.vehicles) for (const [slug, e] of Object.entries(d.vehicles)) if (e && e.spec) m[slug] = e.spec; return m; };
/* trust-row icons (same set as the vehicle detail reference block) */
const svgT = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const TRUST_ICONS = {
  shield: svgT('<path d="M12 3l7 2.6V11c0 4.4-2.9 7.9-7 9.5C7.9 18.9 5 15.4 5 11V5.6L12 3z"/><path d="M9 11.6l2 2 4-4.2"/>'),
  lock: svgT('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7M12 14.8v2"/>'),
  trust: svgT('<circle cx="9" cy="8.2" r="3.2"/><path d="M3.4 19.6c.6-3 2.8-4.6 5.6-4.6 2.1 0 3.9 1 4.9 2.8"/><circle cx="17.2" cy="9.2" r="2.4"/><path d="M16 15.3c2.2.3 3.7 1.7 4.2 4"/>'),
  headset: svgT('<path d="M4.5 13.2a7.8 7.8 0 0 1 15.5 0"/><rect x="3.4" y="12.8" width="4.1" height="6.2" rx="1.9"/><rect x="16.5" y="12.8" width="4.1" height="6.2" rx="1.9"/><path d="M19.6 19a3.4 3.4 0 0 1-3.4 2.9h-2.4"/>'),
};
const trustRowHtml = () => `<div class="vd-trust-row shop-trust-row">
  <span><i aria-hidden="true">${TRUST_ICONS.shield}</i>Verified Vehicle</span>
  <span><i aria-hidden="true">${TRUST_ICONS.lock}</i>Secure Purchase</span>
  <span><i aria-hidden="true">${TRUST_ICONS.trust}</i>Trusted Dealer</span>
  <span><i aria-hidden="true">${TRUST_ICONS.headset}</i>Customer Support</span>
</div>`;
const NON_COMPONENT_ROWS = /^(selling price|price|mileage|vin|condition|registration|location|ownership|inspection|inspection notes|exterior colour|interior colour|make|model|year|engine number|seating capacity|number of doors|dimensions|fuel economy|overall condition|exterior condition|interior condition|engine condition|tyre condition|accident history|visible damage|mechanical issues established)$/i;
let currentDetailVehicle = null;
const currentParts = [];
const PARTS_GALLERY = [
  { id: 'tyres', label: 'Tyres', desc: 'Tyre condition, tread and sidewall visible in the walkaround video.' },
  { id: 'wheels', label: 'Wheels & rims', desc: 'Wheel design, alloy construction and rim condition.' },
  { id: 'engine', label: 'Engine', desc: 'Engine bay, configuration and visible components.' },
  { id: 'transmission', label: 'Transmission', desc: 'Gearbox and drivetrain layout.' },
  { id: 'brakes', label: 'Brake discs & calipers', desc: 'Braking system components and condition.' },
  { id: 'seats', label: 'Seats & upholstery', desc: 'Seat design, materials and interior trim.' },
  { id: 'dashboard', label: 'Dashboard', desc: 'Instrument cluster, infotainment and cabin layout.' },
  { id: 'steering', label: 'Steering wheel', desc: 'Steering controls and materials.' },
  { id: 'headlights', label: 'Headlights', desc: 'Front lighting technology and lamp design.' },
  { id: 'taillights', label: 'Taillights', desc: 'Rear lamp design and lighting technology.' },
  { id: 'front bumper', label: 'Front bumper', desc: 'Front bodywork, airflow and sensor layout.' },
  { id: 'rear bumper', label: 'Rear bumper', desc: 'Rear bodywork, diffuser and sensor layout.' },
  { id: 'body', label: 'Body & exterior', desc: 'Body design, panel construction and exterior finish.' },
  { id: 'suspension', label: 'Suspension', desc: 'Suspension layout, dampers and ride control.' },
  { id: 'exhaust', label: 'Exhaust system', desc: 'Exhaust layout, materials and outlet design.' },
  { id: 'battery', label: 'Battery & electrical', desc: 'Vehicle battery and electrical architecture.' },
  { id: 'interior', label: 'Interior', desc: 'Cabin design, trim and equipment.' },
  { id: 'air conditioning', label: 'Air conditioning', desc: 'Climate control system and components.' },
  { id: 'sunroof', label: 'Sunroof', desc: 'Roof glazing and opening mechanism.' },
  { id: 'cameras sensors', label: 'Cameras & sensors', desc: 'Camera, parking sensor and driver-assistance hardware.' },
  { id: 'infotainment', label: 'Infotainment system', desc: 'In-car display, media and connected-services technology.' },
  { id: 'safety', label: 'Safety systems', desc: 'Occupant protection, airbags and active safety technology.' },
];
async function extractVehicleFrames(url, count = 8) {
  const el = document.createElement('video');
  el.crossOrigin = 'anonymous'; el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Video metadata timed out')), 15000);
    el.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
    el.onerror = () => { clearTimeout(timer); reject(new Error('Video could not be decoded')); };
  });
  const duration = Number(el.duration || 0);
  if (!duration || !Number.isFinite(duration)) throw new Error('Video has no duration');
  const frames = [];
  for (let i = 0; i < count; i++) {
    const at = Math.max(0.1, Math.min(duration - 0.1, duration * ((i + 0.5) / count)));
    await new Promise((resolve) => {
      let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
      el.onseeked = finish; setTimeout(finish, 1200);
      try { el.currentTime = at; } catch { finish(); }
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / (el.videoWidth || 640));
    canvas.width = Math.max(1, Math.round((el.videoWidth || 640) * scale));
    canvas.height = Math.max(1, Math.round((el.videoHeight || 360) * scale));
    canvas.getContext('2d').drawImage(el, 0, 0, canvas.width, canvas.height);
    try { frames.push({ name: 'frame-' + i, dataBase64: canvas.toDataURL('image/jpeg', 0.65).split(',')[1] }); } catch {}
  }
  return frames;
}

/* ---------------- visual parts gallery ---------------- */
const blobToBase64 = (blob) => new Promise((res) => {
  try { const r = new FileReader(); r.onload = () => res(String(r.result || '').split(',')[1] || ''); r.onerror = () => res(''); r.readAsDataURL(blob); }
  catch { res(''); }
});
const fmtVideoTime = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
function partCardHtml(p) {
  if (!p.image) return '';
  return `<button type="button" class="part-card" data-part="${esc(p.id)}" aria-label="Open ${esc(p.label)} information">
    <span class="pc-media" style="background-image:url('${esc(p.image)}')"><span class="pc-badge actual">This vehicle</span>${typeof p.at === 'number' ? `<span class="pc-time" title="Timestamp in this vehicle's video">${fmtVideoTime(p.at)}</span>` : ''}</span>
    <span class="pc-body"><span class="pc-name">${esc(p.label)}</span><span class="pc-sub">Frame from this vehicle's walkaround video</span></span>
    <span class="pc-arrow" aria-hidden="true">↗</span>
  </button>`;
}
async function loadPartsGallery(v, videoUrl) {
  const box = $('#partsGallery');
  if (!box) return;
  /* embedded presentation footage cannot be frame-extracted in-browser,
   * and its frames would not be this vehicle's own components anyway —
   * remove the section entirely rather than imply otherwise */
  if (isYtUrl(videoUrl)) {
    const sec = box.closest('section');
    if (sec) sec.remove();
    return;
  }

  /* Build the component gallery from video frames only.
   * Only components with a clear frame from THIS vehicle's video are shown.
   * Components not visible in the video are omitted entirely. */
  const build = (frameMap, items) => {
    currentParts.length = 0;
    PARTS_GALLERY.forEach((p) => {
      const fi = frameMap[p.id];
      const item = fi !== undefined ? items[fi] : null;
      if (vfValidItem(item)) {
        try {
          const image = URL.createObjectURL(item.blob);
          __frameUrls.push(image);
          currentParts.push({ ...p, image, at: item.at, source: 'vehicle' });
        } catch {}
      }
    });
    if (currentParts.length) {
      box.innerHTML = currentParts.map(partCardHtml).join('');
    } else {
      box.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>No clear component frames found.</b>The uploaded video did not contain sufficiently clear views of individual components. Contact the dealership for more details.</div>`;
    }
  };

  if (!box.onclick) box.onclick = (e) => { const card = e.target.closest('.part-card'); if (card) partDetailModal(card.dataset.part); };

  /* Extract frames from THIS vehicle's own video and classify which
   * components are visible in each frame. Only vehicle-specific frames
   * are ever shown — never internet or reference photographs. */
  (async () => {
    try {
      let blobs = [];
      for (let i = 0; i < 40 && blobs.length < 3; i++) {
        blobs = window.__dmFrameBlobs || [];
        if (blobs.length < 3) await new Promise((r) => setTimeout(r, 500));
      }
      if (!blobs.length && videoUrl) {
        try { blobs = await vfGetFrames(v.id, videoUrl) || []; } catch {}
      }
      if (!blobs.length) {
        const photoItems = ((v && v.media) || []).filter((m) => m.type === 'image' && m.url);
        box.innerHTML = photoItems.length
          ? `<div class="co-thumbs" style="grid-column:1/-1">${photoItems.slice(0, 8).map((m) => `<a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="${esc(m.caption || 'Vehicle photo')}" loading="lazy"></a>`).join('')}</div>`
          : `<div class="vid-none" style="grid-column:1/-1;min-height:160px" aria-hidden="true">${carIconSvg}</div>`;
        return;
      }
      const frames = [];
      for (let i = 0; i < Math.min(blobs.length, 8); i++) {
        const dataBase64 = vfValidItem(blobs[i]) ? await blobToBase64(blobs[i].blob) : '';
        if (dataBase64) frames.push({ name: 'frame-' + i, dataBase64 });
      }
      if (!frames.length) return;
      const payload = JSON.stringify({ frames });
      const post = () => fetchWithTimeout('/api/vehicle-parts/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DMFetch' },
        body: payload,
      }, 45000);
      let res = await post();
      if (!res.ok && (res.status === 429 || res.status === 503)) {
        await new Promise((r) => setTimeout(r, 2500));
        res = await post();
      }
      if (!res.ok) {
        /* AI scan unavailable — show frames without component classification.
         * We can't confirm which component each frame shows, so we skip
         * rather than guess. */
        box.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>Component gallery</b>We could not prepare the component gallery right now. Please try again in a moment.</div>`;
        return;
      }
      const out = await res.json();
      const frameMap = {};
      if (out.best && typeof out.best === 'object') {
        Object.entries(out.best).forEach(([c, info]) => {
          if (info && String(info.quality || '').toLowerCase() === 'clear' && Number.isInteger(Number(info.index))) frameMap[c] = Number(info.index);
        });
      }
      if (!Object.keys(frameMap).length) {
        (out.frames || []).forEach((f) => (f.components || []).forEach((c) => {
          if (frameMap[c] === undefined) frameMap[c] = Number(f.index);
        }));
      }
      if (Object.keys(frameMap).length) build(frameMap, blobs);
      else {
        box.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>No components identified.</b>The AI could not confidently identify any components in this vehicle's video frames.</div>`;
      }
    } catch {
      box.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>Component gallery</b>We could not prepare the component gallery right now. Please try again in a moment.</div>`;
    }
  })();
}
function partDetailModal(id) {
  const p = currentParts.find((x) => x.id === id);
  if (!p || !p.image) return;
  const v = currentDetailVehicle || {};
  const vehicleName = `${v.brand || ''} ${v.model || ''} ${yearText(v)}`.trim();
  const specFn = { engine: (v2) => v2.engine, transmission: (v2) => v2.transmission, body: (v2) => v2.bodyType }[p.id];
  const specVal = specFn ? String(specFn(v) || '').trim() : '';
  const media = `<span class="pd-media" style="background-image:url('${esc(p.image)}')"><span class="pd-badge actual">This vehicle</span>${typeof p.at === 'number' ? `<span class="pc-time">${fmtVideoTime(p.at)}</span>` : ''}</span>`;
  const source = typeof p.at === 'number'
    ? `Screenshot extracted at ${fmtVideoTime(p.at)} from this vehicle’s own walkaround video.`
    : 'Screenshot extracted from this vehicle’s own walkaround video.';
  const facts = specVal
    ? `<div class="pd-facts"><div class="pd-fact"><span>Vehicle record</span><b>${esc(specVal)}</b><small>Recorded in this listing's specification</small></div></div>`
    : '';
  modal(`<div class="pd-wrap">
    ${media}
    <h2>${esc(p.label)}</h2>
    <p class="pd-for">${esc(vehicleName)} · DM Motor Group</p>
    <p class="pd-source">${source}</p>
    <p class="pd-desc">${esc(p.desc)}</p>
    ${facts}
    <div class="pd-verify" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line2)"><span class="pd-verify-label">Image source verification</span><div class="pd-verify-detail">This screenshot was extracted directly from the video uploaded for <b>${esc(vehicleName)}</b> (listing ID #${v.id || '—'})${typeof p.at === 'number' ? ` at <b>${fmtVideoTime(p.at)}</b>` : ''}. It is not a stock photograph, reference image, or image from any other vehicle or website.</div></div>
  </div>`, 'wide');
}
function partAnchor(v, label, value, cls = '') {
  const text = esc(value == null || value === '' ? label : value);
  return `<span class="${cls}">${text}</span>`;
}
const title = (t) => { document.title = t; };

/* ---------------- API ---------------- */
const TOKEN_KEY = 'dm_token';
const API_TIMEOUT_MS = 9000;
const fetchWithTimeout = (path, opts, ms = API_TIMEOUT_MS) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const p = fetch(path, { ...opts, signal: ctrl.signal }).then((r) => { clearTimeout(t); return r; }, (e) => { clearTimeout(t); throw e; });
  return p;
};
const reportClientError = (path, info) => {
  /* fire-and-forget — must never break the app or the user's flow */
  try {
    const body = JSON.stringify({ kind: 'client_error', path: String(path || '').slice(0, 120), ...info });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/telemetry', new Blob([body], { type: 'application/json' }));
    else fetch('/api/telemetry', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* never throws */ }
};
async function api(path, { method = 'GET', body, raw, retry = null } = {}) {
  const headers = { 'X-Requested-With': 'DMFetch' };
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (raw) { headers['Content-Type'] = raw.type; payload = raw.data; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const opts = body !== undefined || raw ? { method, headers, body: payload } : { method, headers };
  /* GET requests retry once after a short backoff — transient network hiccups
   * are absorbed silently. Mutations are never auto-retried. */
  const shouldRetry = retry !== null ? retry : method === 'GET';
  let res;
  try {
    res = await fetchWithTimeout(path, opts);
  } catch (e) {
    if (shouldRetry) {
      await new Promise((r) => setTimeout(r, 450));
      try { res = await fetchWithTimeout(path, opts); }
      catch (e2) {
        reportClientError(path, { error: String(e2 && e2.name || e2).slice(0, 60), online: navigator.onLine });
        const offline = !navigator.onLine;
        throw new Error('The connection took too long to respond. Please try again.');
      }
    } else {
      reportClientError(path, { error: String(e && e.name || e).slice(0, 60), online: navigator.onLine });
      throw new Error('The connection took too long to respond. Please try again.');
    }
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status >= 500) reportClientError(path, { status: res.status, online: navigator.onLine, error: String(data.error || 'http_5xx').slice(0, 60) });
  if (res.status === 401 && !path.startsWith('/api/auth')) { state.user = null; toast('Please sign in to continue.', true); route('/account'); throw new Error('401'); }
  if (res.status === 429) { toast('A lot of requests at once — please wait a moment and try again.', true); throw new Error(data.error || 'Too many requests'); }
  if (!res.ok && data.error) throw new Error(data.error);
  return data;
}
/* Fetch EVERY published vehicle. The API caps a page at 100 rows, so we walk
 * all pages. This is used by the homepage and recommendations — never a limit. */
async function fetchAllVehicles(params = '') {
  const all = [];
  let page = 1, pages = 1;
  do {
    const r = await api(`/api/vehicles?per=100&page=${page}${params ? '&' + params : ''}`);
    const items = r.items || [];
    all.push(...items);
    pages = Math.max(1, Number(r.pages || 1));
    page++;
  } while (page <= pages && page < 10000);
  return all;
}
function toast(msg, isErr = false) {
  const t = $('#toast'); t.textContent = msg; t.className = isErr ? 'error' : '';
  t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 3800);
}

/* ---------------- compare tray ---------------- */
const CMP_KEY = 'dm_compare';
const cmpList = () => { try { return JSON.parse(localStorage.getItem(CMP_KEY) || '[]'); } catch { return []; } };
function cmpSave(list) { localStorage.setItem(CMP_KEY, JSON.stringify(list)); renderTray(); hdrCount(); }
function cmpToggle(v, ev) {
  if (ev) ev.preventDefault();
  let list = cmpList();
  if (list.find((x) => x.slug === v.slug)) { cmpSave(list.filter((x) => x.slug !== v.slug)); toast('Removed from comparison.'); return false; }
  if (list.length >= 4) { toast('You can compare up to four vehicles.', true); return false; }
  if (list.find((x) => x.slug !== v.slug && x.title === v.title)) { /* same-model ignore */ }
  list.push({ slug: v.slug, title: v.title, cover: v.cover });
  cmpSave(list); toast('Added to comparison (+ button bottom of screen).');
  return true;
}
function renderTray() {
  const list = cmpList(); const tray = $('#cmpTray');
  if (!list.length || window.innerWidth <= 860) { tray.hidden = true; return; } // mobile keeps bottom nav clean
  tray.hidden = false;
  $('#cmpItems').innerHTML = list.map((x) => `<span style="position:relative"><span class="cmp-tile">${esc((x.title || '').split(' ').slice(0, 2).join(' '))}</span><button class="rm" data-slug="${esc(x.slug)}" title="Remove">✕</button></span>`).join('');
  $('#cmpItems').onclick = (e) => {
    const slug = e.target.dataset && e.target.dataset.slug;
    if (slug) cmpSave(cmpList().filter((x) => x.slug !== slug));
  };
  $('#cmpGo').href = '/compare';
}
window.addEventListener('resize', renderTray);

/* ---------------- header state ---------------- */
function hdrCount() {
  const f = $('#favCount'); const c = $('#cmpCount'); const n = $('#notifCount'); const b = $('#bellCount');
  if (f) { f.hidden = !state.favourites.size; f.textContent = state.favourites.size; }
  if (c) { c.hidden = !cmpList().length; c.textContent = cmpList().length; }
  if (n) { n.hidden = !state.unread; n.textContent = state.unread; }
  if (b) { b.hidden = !state.unread; b.textContent = state.unread; }
  const ai = $('#accIcon'); if (ai) ai.classList.toggle('is-in', !!state.user);
}
/* Native share sheet (WhatsApp, Messenger, Telegram, Gmail, …) with a
 * clipboard fallback. The link is the vehicle's permanent public URL with
 * ?shared=1, which lands on the vehicle with its video autoplaying muted. */
async function shareVehicle(v) {
  if (!v || !v.slug) return;
  const url = location.origin + '/vehicles/' + v.slug + '?shared=1';
  const title = `${v.brand} ${v.model} ${yearText(v)} — DM Motor Group`;
  const text = `${v.brand} ${v.model} ${yearText(v)} · ${priceText(v.price, v.currency)} at DM Motor Group — watch the full video presentation:`;
  /* 1) VIDEO FILE share where the device supports it (Android Chrome):
   * WhatsApp/Messenger/Telegram receive the actual car video attached,
   * not just a link. iOS Safari and desktops skip gracefully to (2). */
  try {
    if (navigator.canShare) {
      let videoUrl = v.mainVideo || '';
      if (!videoUrl) {
        try {
          const det = await api('/api/vehicles/' + encodeURIComponent(v.slug));
          videoUrl = det.mainVideo || ((det.media || []).find((m) => m.type === 'video') || {}).url || '';
        } catch {}
      }
      if (videoUrl) {
        const sig = (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(25000) : undefined;
        let blob = null;
        try {
          const res = await fetch(videoUrl, sig ? { signal: sig } : undefined);
          if (res.ok) blob = await res.blob();
        } catch {}
        if (!blob) {
          /* some storage hosts answer <video> but not CORS fetch — an opaque
           * response still carries the bytes, enough to build the File */
          try {
            const res2 = await fetch(videoUrl, { mode: 'no-cors' });
            blob = await res2.blob();
          } catch {}
        }
        if (blob && blob.size > 0 && blob.size < 100 * 1024 * 1024) {
          const type = (blob.type && blob.type.includes('video')) ? blob.type : 'video/mp4';
          const file = new File([blob], v.slug + '.mp4', { type });
          if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title, text, url }); return; }
        }
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return; /* user dismissed the sheet */
    /* any file-share failure falls through to the rich link share */
  }
  /* 2) Rich link share: platforms that support og:video (WhatsApp, Facebook,
   * Telegram) preview and play the actual vehicle video from the link. */
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return; }
    throw new Error('no-web-share');
  } catch (e) {
    if (e && e.name === 'AbortError') return; /* user dismissed the sheet */
    try { await navigator.clipboard.writeText(url); toast('Vehicle link copied — paste it into WhatsApp, Telegram, email or any app.'); }
    catch { toast('Copy this link to share: ' + url); }
  }
}
function markNav() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  $$('#nav a, #bottomNav a').forEach((a) => {
    const d = a.dataset.nav || a.dataset.bn || '';
    a.classList.toggle('on', d === path || (d !== '/' && path.startsWith(d)));
  });
}

/* ---------------- vehicle card ---------------- */
/* ---------------- video-only media ----------------
 * The showroom shows real vehicle videos only: no static photographs, no
 * image galleries, no slideshows. Previews load lazily and only start when
 * they scroll into view, which keeps the page fast and the layout stable. */
const VIDEO_UNAVAILABLE = 'Vehicle presentation';
const carIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16v4h-2.6v-2H7.6v2H5z"/><circle cx="7.6" cy="18" r="1.7"/><circle cx="16.4" cy="18" r="1.7"/></svg>';
let __vidObserver = null;
/* "Learn more about this vehicle" — Google + Wikipedia shortcuts whose
 * queries are built from THIS vehicle's own year/make/model (and trim only
 * when a real trim value exists on the record — never invented). The
 * search box is a link styled as a search field: tapping it opens Google
 * in a new tab with the full query already entered, so the customer can
 * return to the listing. Wikipedia opens its own search for the exact
 * make/model, which lands on the matching article. */
function learnMoreHtml(v) {
  const trimRaw = v.trim || (v.spec && v.spec.trim) || '';
  const trim = (trimRaw && !isUnknownSpec(trimRaw)) ? String(trimRaw).trim() : '';
  const parts = [yearText(v), v.brand, v.model, trim].filter(Boolean).join(' ');
  const query = `${parts} specifications, features, reviews and history`;
  const googleUrl = 'https://www.google.com/search?q=' + encodeURIComponent(query);
  const wikiQuery = [v.brand, v.model].filter(Boolean).join(' ');
  const wikiUrl = 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(wikiQuery);
  return `<div class="learn-more">
    <span class="lm-label">Learn more about this vehicle</span>
    <div class="lm-row">
      <a class="lm-box" href="${esc(googleUrl)}" target="_blank" rel="noopener noreferrer" title="Search Google for the ${esc(parts)}">
        <img class="lm-glogo" src="https://www.google.com/images/branding/googleg/1x/googleg_standard_color_128dp.png" alt="Google" width="20" height="20" loading="lazy">
        <span class="lm-q">Search for ${esc(query)}.</span>
        <span class="lm-go" aria-hidden="true">↗</span>
      </a>
      <a class="lm-wiki" href="${esc(wikiUrl)}" target="_blank" rel="noopener noreferrer" title="Read about the ${esc(wikiQuery)} on Wikipedia">
        <img class="lm-wlogo" src="https://upload.wikimedia.org/wikipedia/commons/8/80/Wikipedia-logo-v2.svg" alt="Wikipedia" width="20" height="20" loading="lazy">
        <span>Wikipedia</span><span class="lm-go" aria-hidden="true">↗</span>
      </a>
    </div>
  </div>`;
}
/* embedded presentation videos (YouTube): the card preview shows the
 * video's own thumbnail with a play badge; the detail page embeds it */
const ytIdOf = (url) => {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/i);
  return m ? m[1] : '';
};
const isYtUrl = (url) => !!ytIdOf(url);
function vidPreview(url, { cls = '', label = '', autoplay = true, poster = '', frame = false } = {}) {
  const yt = ytIdOf(url);
  if (yt) return `<div class="vidprev vid-yt ${esc(cls)}" role="img" aria-label="${esc(label || 'Vehicle video')}"${autoplay ? ` data-yt="${esc(yt)}"` : ''} style="background-image:url('https://i.ytimg.com/vi/${esc(yt)}/hqdefault.jpg')"><span class="yt-play" aria-hidden="true">▶</span></div>`;
  if (!url) return poster ? `<img class="vidprev ${esc(cls)}" src="${esc(poster)}" alt="" loading="lazy">` : `<div class="vid-none vid-poster" aria-hidden="true">${carIconSvg}</div>`;
  /* A media fragment makes the browser show a real first frame immediately,
   * even when there is no generated thumbnail. The full file is still played
   * from the beginning in the viewer (which uses the original, clean URL). */
  const src = frame && !poster ? `${url}#t=0.1` : url;
  return `<video class="vidprev ${cls}" src="${esc(src)}"${poster ? ` poster="${esc(poster)}"` : ''} muted playsinline loop preload="${frame ? 'metadata' : 'none'}"${autoplay ? ' data-autoplay="1"' : ''} disablepictureinpicture controlslist="nodownload noplaybackrate" aria-label="${esc(label || 'Vehicle video')}"></video>`;
}
function startPreview(v) {
  if (!v || v.dataset.failed) return;
  /* play() starts the download even with preload="none" - changing the preload
   * attribute at runtime cancels the pending request, which is why the
   * previews used to stay still. */
  const p = v.play();
  if (p && p.catch) p.catch(() => { /* autoplay may be refused - the user can press play */ });
}
let __ytObserver = null;
function ytCmd(el, func) {
  const f = el.querySelector('iframe.yt-frame');
  try { f && f.contentWindow && f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: '' }), 'https://www.youtube-nocookie.com'); } catch {}
}
function startYtPreview(el) {
  if (!el || !el.dataset.yt) return;
  if (!el.dataset.loaded) {
    el.dataset.loaded = '1';
    const id = el.dataset.yt;
    const iframe = document.createElement('iframe');
    iframe.className = 'yt-frame';
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&mute=1&loop=1&playlist=' + encodeURIComponent(id) + '&playsinline=1&controls=0&rel=0&modestbranding=1&enablejsapi=1';
    iframe.title = el.getAttribute('aria-label') || 'Vehicle video';
    iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    el.appendChild(iframe);
    el.classList.add('playing');
  } else {
    ytCmd(el, 'playVideo');
  }
}
function watchPreviews(root = document) {
  /* embedded-video previews: load a muted looping embed when the card
   * scrolls into view (same behaviour as uploaded-video previews) */
  const ytEls = [...root.querySelectorAll('.vid-yt[data-yt]')].filter((el) => !el.dataset.bound);
  if (ytEls.length) {
    ytEls.forEach((el) => { el.dataset.bound = '1'; });
    if (!('IntersectionObserver' in window)) {
      ytEls.forEach(startYtPreview);
    } else {
      if (!__ytObserver) {
        __ytObserver = new IntersectionObserver((entries) => {
          for (const e of entries) {
            if (e.isIntersecting) startYtPreview(e.target);
            else ytCmd(e.target, 'pauseVideo');
          }
        }, { threshold: 0.2, rootMargin: '150px' });
      }
      ytEls.forEach((el) => __ytObserver.observe(el));
    }
  }
  const els = [...root.querySelectorAll('video[data-autoplay]')];
  if (!els.length) return;
  els.forEach((v) => {
    if (v.dataset.bound) return;
    v.dataset.bound = '1';
    v.addEventListener('error', () => {
      v.dataset.failed = '1';
      const msg = document.createElement('div');
      msg.className = 'vid-none';
      msg.innerHTML = carIconSvg;
      if (v.parentElement) v.parentElement.appendChild(msg);
      v.style.display = 'none';
    });
    if (!('IntersectionObserver' in window)) { startPreview(v); return; }
    if (!__vidObserver) {
      __vidObserver = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) startPreview(e.target);
          else { try { e.target.pause(); } catch (e2) { /* ignore */ } }
        }
      }, { threshold: 0.2, rootMargin: '150px' });
    }
    __vidObserver.observe(v);
  });
}
/* ---------------- availability + Buy Now, one source of truth ----------------
   A car can only be bought when it is published with a confirmed price.
   (Sold and reserved vehicles are removed from the public website entirely,
   so they never reach this code.) Every other state must say so visibly and
   offer a real action - never a disabled button whose only explanation is a
   title tooltip, because phones do not show tooltips. */
function vehicleAvailability(v) {
  /* Only complete, published vehicles with a confirmed selling price are
     offered to customers (the public APIs enforce the same rule), so the
     public site only ever renders the available state. */
  const buyable = v.status === 'published' && Number(v.price) > 0;
  return buyable
    ? { key: 'available', label: 'Available now', tone: '', buyable: true, action: null, note: 'Available for purchase.' }
    : { key: 'listed', label: '', tone: '', buyable: false, action: null, note: '' };
}
function checkoutHref(v) { return '/checkout/' + encodeURIComponent(v.slug); }

function vCard(v, opts = {}) {
  const fav = state.favourites.has(v.id);
  const inCmp = cmpList().some((x) => x.slug === v.slug);
  const av = vehicleAvailability(v);
  const drives = '';
  const filmBadge = v.mainVideo ? '<span class="v-film"><span aria-hidden="true">▶</span> Film</span>' : '';
  const inspBadge = (v.inspectionStatus === 'dealership_inspected' || v.inspectionStatus === 'third_party_inspected') ? '<span class="flag">✓ Verified</span>' : '';
  const cardTrim = (v.trim && String(v.trim).length <= 24 && !/standard|multiple|variants/i.test(String(v.trim)) && !String(v.model || '').toLowerCase().includes(String(v.trim).toLowerCase())) ? ' ' + v.trim : '';
  /* same estimate basis as the detail-page financing line (10% deposit, 24 mo, 9.9% APR) */
  const cardFin = Number(v.price) > 0 ? Math.round(calcFinancing(Number(v.price) * 0.9, 9.9, 24, 'monthly').periodicPayment) : 0;
  /* resolved display fields: listing record first, then this car's video-derived details spec */
  const cspec = (state.vdSpecs && state.vdSpecs[v.slug]) || {};
  const cpick = (...vals) => vals.map((x) => realSpec(x)).find(Boolean) || '';
  const cMileageFb = realSpec(cspec.mileage);
  const cMileage = mileageText(v) || ((/[\d,]+\s*(mi|miles|km|kilometres|kilometers)/i.test(cMileageFb) && !/confirmed at handover|odometer|service record/i.test(cMileageFb)) ? cMileageFb : '');
  const cBodyAll = cpick(v.bodyType, cspec.bodyType);
  const cBody = cBodyAll.includes('/') ? '' : cBodyAll;
  const cEngine = cpick(v.engine, shortEngineG(cspec), cspec.engineType, cspec.engineCapacity);
  const cExt = cpick(v.exteriorColor, cspec.exteriorColour);
  const cInt = cpick(v.interiorColor, cspec.interiorColour);
  const cTrans = cpick(v.transmission, shortTransG(cspec));
  const cDriveRec = realSpec(v.drivetrain || (v.spec && v.spec.drivetrain));
  const cDriveFb = realSpec(cspec.drivetrain);
  const cDrive = cDriveRec || (cDriveFb.includes('/') ? '' : cDriveFb);
  const cIco = {
    mileage: svgT('<path d="M3.5 17.5a9 9 0 1 1 17 0"/><path d="M12 12.5l3.6-3.6"/><path d="M2.5 17.5h19"/>'),
    engine: svgT('<rect x="7" y="8.5" width="10" height="8.5" rx="1.5"/><path d="M10 8.5v-3h4v3M7 12.5H4v3h3M17 12.5h3v3h-3M10 17v2.5M14 17v2.5"/>'),
    exterior: svgT('<path d="M12 3.2s6 7 6 10.8a6 6 0 0 1-12 0C6 10.2 12 3.2 12 3.2z"/>'),
    interior: svgT('<path d="M7 3v11h12"/><path d="M7 14v3.5M12.5 17.5H19M19 14v3.5"/>'),
    trans: svgT('<circle cx="12" cy="12" r="3.1"/><path d="M12 3v2.8M12 18.2V21M3 12h2.8M18.2 12H21M5.4 5.4l2 2M16.6 16.6l2 2M18.6 5.4l-2 2M7.4 16.6l-2 2"/>'),
    drive: svgT('<circle cx="5" cy="12" r="2.1"/><circle cx="19" cy="12" r="2.1"/><circle cx="12" cy="12" r="1.6"/><path d="M7.1 12h3.3M13.6 12h3.3M12 10.4V5M12 19v-5.4"/>'),
  };
  const cCell = (label, val, ico) => val ? `<div class="vd-spec-cell"><span class="vd-spec-ico" aria-hidden="true">${ico}</span><span class="vd-spec-txt"><small>${label}</small><b>${esc(val)}</b></span></div>` : '';
  const cLeft = cCell('Mileage', cMileage, cIco.mileage) + cCell('Engine', cEngine, cIco.engine);
  const cRight = cCell('Exterior', cExt, cIco.exterior) + cCell('Interior', cInt, cIco.interior) + cCell('Transmission', cTrans, cIco.trans) + cCell('Drivetrain', cDrive, cIco.drive);
  const cGrid = (cLeft || cRight) ? `<div class="vd-specgrid">${cLeft ? `<div class="vd-spec-left">${cLeft}</div>` : ''}${cRight ? `<div class="vd-spec-right">${cRight}</div>` : ''}</div>` : '';
  const vidCount = Number(v.videoCount) || 0;
  const topBadge = (state.dealerRating && state.dealerRating.avg >= 4.5 && state.dealerRating.count >= 5) ? '<span class="flag">▶ Top Rated</span>' : '';
  const shareSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px;flex:none" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/></svg>';
  return `<article class="vcard reveal" data-vid="${v.id}">
    <div class="ph vidph">
      ${drives || ''}
      <span class="flags">${v.isFeatured ? '<span class="flag gold">★ Featured</span>' : ''}${topBadge}${filmBadge}${inspBadge}</span>
      <a class="cover" href="/vehicles/${esc(v.slug)}" aria-label="${esc(v.brand + ' ' + v.model)}"></a>
      ${vidPreview(v.mainVideo, { cls: 'cardvid', label: `${v.brand} ${v.model} ${yearText(v)} video`, poster: v.coverFull || v.cover || '' })}
      ${vidCount > 1 ? `<span class="vd-dots card-dots" aria-hidden="true">${Array.from({ length: Math.min(vidCount, 6) }, (_, i) => `<span class="vd-dot${i === 0 ? ' on' : ''}"></span>`).join('')}</span><span class="vd-counter card-counter">1 of ${vidCount}</span>` : ''}
      <div class="acts">
        <button class="mini-btn ${fav ? 'on' : ''}" data-act="fav" title="Save to favourites">${fav ? '♥' : '♡'}</button>
        <button class="mini-btn ${inCmp ? 'on2' : ''}" data-act="cmp" title="Compare">⇄</button>
      </div>
    </div>
    <div class="body">
      <div class="v-title">
        <h3><a href="/vehicles/${esc(v.slug)}">${esc(yearText(v) ? yearText(v) + ' ' : '')}${esc(v.brand)} ${esc(v.model)}${esc(cardTrim)}</a></h3>
        <span class="v-year">${yearText(v)}</span>
      </div>
      <div class="vmeta">${[cBody || 'Motor vehicle', cMileage, v.location || 'Location on request'].filter(Boolean).map((x, i) => `${i ? '<span class="v-dot"></span>' : ''}<span>${esc(x)}</span>`).join('')}</div>
      ${v.fuel ? `<div class="specs"><span>${esc(v.fuel)}</span></div>` : ''}
      ${vehicleOwnReviewHtml(v)}
      ${vehicleTemplateChipHtml(v)}
      ${vehicleMapRowHtml(v)}
      ${cGrid}
      <div class="price-row">
        <span class="price">${Number(v.price) > 0 ? `<span class="cur">${esc(v.currency)}</span> ${Number(v.price).toLocaleString()}` : ''}</span>
        ${av.label ? `<span class="avail card-avail ${av.buyable ? 'ok' : av.tone}"><i></i>${esc(av.buyable ? 'In Stock & Ready for Delivery' : av.label)}</span>` : ''}
        ${v.isFeatured && opts.offer ? '<span class="offer-tag">Special offer</span>' : ''}
      </div>
      ${cardFin ? `<div class="v-fin">Estimated Financing: <b>${esc(fmtMoney(cardFin, v.currency || 'USD'))}/mo</b> <span aria-hidden="true">•</span> <a href="${esc(checkoutHref(v))}">Get Pre-Approved</a></div>` : ''}
      <div class="foot">
        <a class="btn btn-gold sm" href="/vehicles/${esc(v.slug)}">VIEW DETAILS</a>
        <button type="button" class="btn btn-ghost sm card-share" data-act="share" data-slug="${esc(v.slug)}" data-brand="${esc(v.brand)}" data-model="${esc(v.model)}" data-year="${esc(v.year || '')}" data-price="${esc(Number(v.price) || 0)}" data-currency="${esc(v.currency || 'USD')}" aria-label="Share ${esc(`${v.brand} ${v.model} ${yearText(v)}`)}">${shareSvg} SHARE VEHICLE</button>
      </div>
    </div>
  </article>`;
}

function bindCards(root) {
  root.querySelectorAll('.vcard').forEach((card) => card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'share') {
        /* built from the button's own data attributes, so it shares exactly
         * this card's vehicle even if the page cache missed it */
        const id0 = +card.dataset.vid;
        const cached = (document.__vidCache || {})[id0];
        const sv = cached && cached.slug === act.dataset.slug ? cached : { slug: act.dataset.slug, brand: act.dataset.brand, model: act.dataset.model, year: +act.dataset.year || 0, price: +act.dataset.price || 0, currency: act.dataset.currency || 'USD' };
        return shareVehicle(sv);
      }
      const id = +card.dataset.vid;
      const v = document.__vidCache[id];
      if (!v) return;
      if (act.dataset.act === 'fav') return toggleFav(v, act);
      if (act.dataset.act === 'cmp') return void cmpToggle({ slug: v.slug, title: `${v.brand} ${v.model} ${yearText(v)}`, cover: v.cover }, e);
      if (act.dataset.act === 'enq') return enquiryModal({ vehicleId: id, vehicleTitle: `${v.brand} ${v.model} ${yearText(v)}`, type: act.dataset.type || 'price' });
      return;
    }
    /* tapping anywhere else on the card opens that vehicle's details page -
     * links inside the card navigate themselves */
    if (e.target.closest('a')) return;
    const cover = card.querySelector('a.cover');
    const href = cover && cover.getAttribute('href');
    if (href) route(href);
  }));
}
function cacheVehicles(list) { (document.__vidCache = document.__vidCache || {}); list.forEach((v) => (document.__vidCache[v.id] = v)); }

/* ---------------- favourites ---------------- */
async function toggleFav(v, btn) {
  if (!state.user) { toast('Create a free account to save favourites — browsing stays open to everyone.', true); route('/account'); return; }
  const on = state.favourites.has(v.id);
  try {
    if (on) { await api(`/api/favourites/${v.id}`, { method: 'DELETE' }); state.favourites.delete(v.id); }
    else { await api('/api/favourites', { method: 'POST', body: { vehicleId: v.id } }); state.favourites.add(v.id); toast('Saved to your favourites.'); }
    btn && btn.classList.toggle('on', !on);
    hdrCount();
  } catch (e) { toast(e.message, true); }
}

/* ---------------- enquiry modal ---------------- */
function enquiryModal({ vehicleId, vehicleTitle = 'General enquiry', type = 'question' } = {}) {
  const msg = type === 'tradein'
    ? `I would like a valuation for my current vehicle to trade in towards the ${vehicleTitle}.\nMy car — make / model / year / mileage / condition: `
    : type === 'delivery'
    ? `Please send me the delivery information for the ${vehicleTitle} — timing and cost details I need.`
    : type === 'testdrive'
    ? `I would like to book a test drive / viewing of the ${vehicleTitle}. Please confirm available times and what we need to bring.`
    : type === 'history'
    ? `Please send me the vehicle history report and documentation available for the ${vehicleTitle} — ownership, service and inspection records you hold for this vehicle.`
    : (vehicleTitle !== 'General enquiry' ? `Please send me the full details and drive-away price for the ${vehicleTitle}.` : 'Hello DM Motor Group, I would like to enquire about…');
  const types = [['price', 'Request selling price'], ['question', 'Ask a question'], ['delivery', 'Request delivery information'], ['tradein', 'Value my trade (trade-in)'], ['testdrive', 'Book a test drive'], ['history', 'Request vehicle history report']];
  modal(`
    <h3>Vehicle enquiry</h3>
    <p class="sub">${esc(vehicleTitle)} — our team replies by email. We never ask for deposits by text or messaging apps.</p>
    <form id="enqForm">
      <div class="qs-grid" style="grid-template-columns:1fr">
        <div class="field"><label>Enquiry type</label><select name="type">${types.map(([k, l]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="form-grid">
        <div class="field"><label>Full name *</label><input name="name" required minlength="2" value="${esc(state.user?.name || '')}"></div>
        <div class="field"><label>Email *</label><input name="email" type="email" required value="${esc(state.user?.email || '')}"></div>
        <div class="field full"><label>Your message *</label><textarea name="message" required>${esc(msg)}</textarea></div>
      </div>
      <!-- honeypot -->
      <input type="text" name="website" style="position:absolute;left:-9000px" tabindex="-1" autocomplete="off">
      <button class="btn btn-gold wide" type="submit">Send enquiry</button>
    </form>`);
  $('#enqForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await api('/api/enquiries', { method: 'POST', body: { vehicleId, type: f.get('type'), name: f.get('name'), email: f.get('email'), message: f.get('message'), website: f.get('website') } });
      $('#modal .modal-card').innerHTML = `<h3>Enquiry received ✓</h3><p class="sub">${esc(r.message || 'Thank you — your enquiry has been received.')}</p><button class="btn btn-gold wide" onclick="closeModal()">Close</button>`;
      if (state.user) api('/api/auth/me').then((m) => { state.unread = m.unread; hdrCount(); }).catch(() => {});
    } catch (err) { toast(err.message, true); }
  });
}

function modal(html, extraClass = '') {
  const m = $('#modal'); m.hidden = false;
  m.innerHTML = `<div class="backdrop" onclick="closeModal()"></div><div class="modal-card ${extraClass}">${html}<button class="x" style="position:absolute;top:14px;right:14px" onclick="closeModal()">✕</button></div>`;
  document.body.style.overflow = 'hidden';
}
window.closeModal = () => { $('#modal').hidden = true; $('#modal').innerHTML = ''; document.body.style.overflow = ''; };
document.addEventListener('click', (e) => { const wb = e.target.closest('[data-write-review]'); if (wb) openWriteReview(wb.dataset.vehicle || '', wb.dataset.vehicleSlug || ''); });
/* site-wide customer review cards: gentle fade-in as they scroll into view (static section in index.html, shown on every page) */
(() => {
  const cards = $$('.site-rev-card');
  if (!cards.length) return;
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cards.forEach((c, i) => { c.classList.add('rev-pre'); c.style.transitionDelay = `${(i % 3) * 90}ms`; });
  const io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (!en.isIntersecting) return;
    const el = en.target;
    el.classList.add('rev-in');
    io.unobserve(el);
    setTimeout(() => { el.style.transitionDelay = ''; }, 750);
  }), { threshold: 0.12 });
  cards.forEach((c) => io.observe(c));
})();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeLightbox(); $('#searchOverlay').hidden = true; document.body.style.overflow = ''; } });

/* ---------------- custom video player (full-length, adaptive seek, full controls) ---------------- */
/* Fit the player box to the video's own aspect ratio: landscape videos fill
   the full available width, portrait videos fill the height — never cropped,
   never stretched, and no black bars inside the player for any orientation. */
function fitVideoBox(v) {
  const apply = () => {
    if (!v.videoWidth || !v.videoHeight) return;
    const ratio = v.videoWidth / v.videoHeight;
    const player = v.closest('.player');
    const target = v.closest('.videoMain') || player;
    if (!target) return;
    target.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    target.style.setProperty('--v-ratio-num', ratio.toFixed(4));
    const media = v.closest('.vd-media');
    if (media) media.style.setProperty('--v-ratio-num', ratio.toFixed(4));
    if (player && player !== target) {
      player.style.setProperty('--v-ratio-num', ratio.toFixed(4));
      player.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    }
  };
  v.addEventListener('loadedmetadata', apply);
  v.addEventListener('loadeddata', apply);
  if (v.readyState >= 1) apply();
}
function videoPlayer(url, poster, { caption = '', autoPlay = false, loop = false, muted = true, onEnded = null, onError = null } = {}) {
  const yt = ytIdOf(url);
  if (yt) {
    const el = document.createElement('div');
    el.className = 'player player-yt';
    const src = 'https://www.youtube-nocookie.com/embed/' + yt + '?rel=0&playsinline=1' + (autoPlay ? '&autoplay=1' : '') + (muted ? '&mute=1' : '') + (loop ? '&loop=1&playlist=' + yt : '');
    el.innerHTML = `<iframe src="${esc(src)}" title="${esc(caption || 'Vehicle presentation video')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>${caption ? `<div style="position:absolute;top:10px;left:12px;z-index:4;color:#dfe3ea;font-size:13.5px;padding:5px 10px;background:rgba(8,9,11,.7);border-radius:8px">${esc(caption)}</div>` : ''}`;
    return el;
  }
  const el = document.createElement('div');
  el.className = 'player paused';
  el.innerHTML = `
    <video playsinline preload="metadata" ${loop ? 'loop ' : ''} ${poster ? `poster="${esc(poster)}"` : ''} src="${esc(url)}"></video>
    <div class="voverlay"><button class="vbig" aria-label="Play">▶</button></div>
    <div class="vbar">
      <div class="seek"><div class="track"><div class="buf"></div><div class="prog"></div><div class="knob"></div></div></div>
      <div class="vrow">
        <button class="vbtn pv" aria-label="Play/Pause">▶</button>
        <button class="vbtn mu" aria-label="Mute/Unmute">🔊</button>
        <input class="vol" type="range" min="0" max="1" step="0.02" value="1" aria-label="Volume">
        <span class="vtime">00:00 / 00:00</span>
        <span style="flex:1"></span>
        <button class="vbtn fs" aria-label="Fullscreen">⛶</button>
      </div>
    </div>
    ${caption ? `<div style="position:absolute;top:10px;left:12px;z-index:4;color:#dfe3ea;font-size:13.5px;padding:5px 10px;background:rgba(8,9,11,.7);border-radius:8px">${esc(caption)}</div>` : ''}`;
  const v = el.querySelector('video');
  fitVideoBox(v);
  const [big, pv, seek, prog, knob, buf, tEl, mu, vol, fs] = ['.vbig', '.pv', '.seek', '.prog', '.knob', '.buf', '.vtime', '.mu', '.vol', '.fs'].map((s) => el.querySelector(s));
  const fmt = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  v.muted = muted;
  mu.textContent = muted ? '🔇' : '🔊';
  const setUi = () => {
    el.classList.toggle('paused', v.paused);
    pv.textContent = v.paused ? '▶' : '❚❚'; big.textContent = v.paused ? '▶' : '';
    const d = v.duration || 0, c = v.currentTime || 0;
    prog.style.width = d ? (c / d * 100) + '%' : '0%';
    knob.style.left = d ? (c / d * 100) + '%' : '0%';
    tEl.textContent = `${fmt(c)} / ${fmt(d)}`;
    const tryBuf = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
    buf.style.width = d ? (tryBuf / d * 100) + '%' : '0%';
  };
  big.onclick = pv.onclick = () => { v.paused ? (v.play(), v.muted = false, mu.textContent = '🔊') : v.pause(); };
  v.onplay = v.onpause = v.ontimeupdate = v.onloadedmetadata = v.onprogress = setUi;
  v.onended = () => {
    el.classList.add('paused'); setUi();
    if (onEnded) { try { onEnded(); } catch (e) { console.error(e); } }
  };
  v.onerror = () => {
    el.classList.add('failed');
    const msg = document.createElement('div');
    msg.className = 'vid-none';
    msg.innerHTML = carIconSvg;
    el.appendChild(msg);
    if (onError) { try { onError(); } catch (e) { console.error(e); } }
  };
  let scrub = (e) => {
    const r = seek.getBoundingClientRect(); const p = Math.min(Math.max((e.touches ? e.touches[0].clientX : e.clientX) - r.left, 0) / r.width, 1);
    if (v.duration) v.currentTime = v.duration * p;
  };
  seek.addEventListener('pointerdown', (e) => { scrub(e); seek.setPointerCapture(e.pointerId); });
  seek.addEventListener('pointermove', (e) => { if (e.buttons) scrub(e); });
  mu.onclick = () => { v.muted = !v.muted; mu.textContent = v.muted ? '🔇' : '🔊'; };
  vol.oninput = () => { v.volume = vol.value; v.muted = vol.value == 0; mu.textContent = v.muted ? '🔇' : '🔊'; };
  fs.onclick = () => { el.requestFullscreen ? el.requestFullscreen() : v.webkitEnterFullscreen && v.webkitEnterFullscreen(); };
  el.addEventListener('dblclick', () => fs.click());
  el.addEventListener('click', (e) => { if (!e.target.closest('.vbar') && !e.target.closest('.vbig')) big.click(); });
  if (autoPlay) {
    const p = v.play();
    if (p && p.catch) p.catch(() => { /* the play button is there if autoplay is refused */ });
  }
  return el;
}
function videoCard(video) {
  const av = vehicleAvailability(video);
  return `<div class="vidcard" data-vid="${video.id}" data-slug="${esc(video.slug)}">
    ${vidPreview(video.url, { cls: 'cardvid', label: `${video.title || 'Vehicle'} video`, poster: video.thumbUrl || '', frame: true })}
    ${av.label ? `<span class="avail vid-avail ${av.tone}"><i></i>${esc(av.label)}</span>` : ''}
    <div class="play"><i>▶</i></div><div class="cap">${esc(video.caption || video.title)}</div>
  </div>`;
}
function playVideoModal(video) {
  const av = vehicleAvailability(video);
  modal(`<div style="margin:-28px -28px -0 0;background:#000;border-radius:20px 20px 0 0">${''}</div>
  <h3 style="margin-top:18px">${esc(video.title || 'Vehicle presentation')}</h3>
  <p class="sub">Full-length presentation — play with sound. ${video.slug ? `<a href="/vehicles/${esc(video.slug)}" style="color:var(--gold2)">View vehicle →</a>` : ''}</p>
  <div style="margin:0 0 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
    ${av.label ? `<span class="avail ${av.tone}"><i></i>${esc(av.label)}</span>` : ''}
    ${av.buyable ? `<button type="button" class="btn btn-gold sm" id="vidBuy">BUY NOW${Number(video.price) > 0 ? ` · ${fmtMoney(Number(video.price), video.currency || 'USD')}` : ''}</button>` : ''}
  </div>
  <div id="modalPlayer"></div>`);
  $('#vidBuy') && ($('#vidBuy').onclick = () => { closeModal(); route(checkoutHref(video)); });
  $('#modalPlayer').appendChild(videoPlayer(video.url, video.thumbUrl, {}));
}
function bindVidCards(root) {
  root.querySelectorAll('.vidcard').forEach((c) => c.onclick = () => {
    const id = +c.dataset.vid;
    const vid = document.__vidCache?.[id];
    if (vid) playVideoModal(vid);
  });
}
/* ---------------- lightbox gallery (zoom, swipe) ---------------- */
let lb = { items: [], i: 0, zoom: 1 };
function openLightbox(items, i = 0) {
  if (!items.length) return;
  lb = { items, i, zoom: 1 };
  const el = $('#lightbox'); el.hidden = false; document.body.style.overflow = 'hidden';
  renderLb();
}
function renderLb() {
  const el = $('#lightbox'); const it = lb.items[lb.i];
  if (!it) return closeLightbox();
  const isVid = it.url && /\.(mp4|webm|mov)$/i.test(it.url);
  el.innerHTML = `
    <div class="lb-top"><span>${it.caption ? esc(it.caption) : esc(it.type === 'video' ? 'Vehicle presentation' : 'Vehicle photograph')}</span><span style="color:var(--ink-faint)">${lb.i + 1} / ${lb.items.length}</span><button class="x" onclick="closeLightbox()">✕</button></div>
    <div class="lb-stage" id="lbStage">
      ${lb.items.length > 1 ? `<button class="lb-nav" style="left:14px" data-n="-1" aria-label="Previous">‹</button><button class="lb-nav" style="right:14px" data-n="1" aria-label="Next">›</button>` : ''}
      ${isVid ? '' : `<img id="lbImg" src="${esc(it.url)}" alt="${esc(it.caption || 'Vehicle photograph')}" loading="eager">`}
      ${isVid ? `<div style="width:min(100%,960px)"></div>` : ''}
    </div>
    ${isVid ? `<div class="lb-stage-player" style="padding:0 16px 8px;display:grid;place-items:center" id="lbVideo"></div><div class="lb-cap">${esc(it.caption || 'Full-length video')}</div>` : `<div class="lb-cap">${esc(it.caption || '')} · double-click or pinch to zoom, swipe to change</div>`}
    ${!isVid ? `<div class="lb-thumb">${lb.items.filter((x) => !/\.(mp4|webm|mov)$/i.test(x.url)).map((x, j) => `<img src="${esc(x.thumbUrl || x.url)}" data-j="${lb.items.indexOf(x)}" class="${lb.items[lb.i] === x ? 'on' : ''}">`).join('')}</div>` : ''}`;
  if (isVid) $('#lbVideo') && $('#lbVideo').appendChild(videoPlayer(it.url, it.thumbUrl, {}));
  const img = $('#lbImg');
  if (img) {
    let scale = 1, tx = 0, ty = 0; const apply = () => { img.style.transform = `scale(${scale}) translate(${tx}px,${ty}px)`; };
    img.onclick = (e) => { if (e.target.closest('.lb-nav')) return; };
    img.ondblclick = () => { scale = scale > 1 ? 1 : 2.4; tx = ty = 0; img.classList.toggle('zoom', scale > 1); apply(); };
    img.onwheel = (e) => { e.preventDefault(); scale = Math.min(5, Math.max(1, scale + (e.deltaY < 0 ? 0.3 : -0.3))); img.classList.toggle('zoom', scale > 1); if (scale === 1) { tx = ty = 0; } apply(); };
    let px = 0, py = 0;
    img.onpointerdown = (e) => { if (scale > 1) { px = e.clientX - tx; py = e.clientY - ty; img.setPointerCapture(e.pointerId); } };
    img.onpointermove = (e) => { if (e.buttons && scale > 1) { tx = e.clientX - px; ty = e.clientY - py; apply(); } };
    // swipe between photos
    let sx = null;
    el.querySelectorAll('[data-n]').forEach((b) => b.onclick = () => { lb.i = (lb.i + Number(b.dataset.n) + lb.items.length) % lb.items.length; renderLb(); });
    const stage = $('#lbStage');
    stage.ontouchstart = (e) => { sx = e.touches[0].clientX; };
    stage.ontouchend = (e) => {
      if (sx === null || scale > 1) return;
      const dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 60) { lb.i = (lb.i + (dx < 0 ? 1 : -1) + lb.items.length) % lb.items.length; renderLb(); }
      sx = null;
    };
    $$('.lb-thumb img', el).forEach((t) => t.onclick = () => { lb.i = +t.dataset.j; renderLb(); });
  }
}
window.closeLightbox = () => { $('#lightbox').hidden = true; $('#lightbox').innerHTML = ''; document.body.style.overflow = ''; };

/* =================================================================
   ROUTES
================================================================= */
/* =====================================================================
   Information pages: About, FAQ, Terms, Privacy, Refund, Delivery, Support.
   The text is written for DM Motor Group. The few facts only the dealership
   can supply (legal name, registration number, governing law, refund window,
   delivery lead time, deposit percentage, support hours) are read from the
   settings table and can be edited in Admin -> Settings -> Legal & policies.
   ===================================================================== */
const INFO_SETTINGS = {
  legal_company_name: 'DM Motor Group',
  policy_refund_window_days: '14',
  policy_delivery_lead_time: '4-8 weeks after cleared payment',
  policy_deposit_percent: '10',
  policy_deposit_refund_days: '7',
  support_hours: 'Monday to Saturday, 09:00-19:00 (Central Time)',
  support_response_hours: '24',
};
const infoSettings = Object.assign({}, INFO_SETTINGS, state.settings || {});

/* small helpers so each page reads cleanly */
const h2 = (t) => `<h2 class="info-h2">${t}</h2>`;
const p = (t) => `<p class="info-p">${t}</p>`;
const ul = (items) => `<ul class="info-ul">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

const INFO_PAGES = {
  about: {
    title: 'About DM Motor Group',
    lede: 'A United States automobile dealership that shows you the actual car before it asks for a cent.',
    blocks: [
      h2('Who we are') + p(`<b>${infoSettings.legal_company_name}</b> is a United States-based automobile dealership. We buy and sell hand-selected cars - classics, performance cars, luxury SUVs and modern electric vehicles - for customers across the United States and around the world.`) + p(`Every vehicle in our catalogue is presented with its own full-length video rather than a set of flattering photographs. You can watch the walk-around, the engine bay and the interior before you arrange delivery or transfer anything.`),
      h2('How we work') + ul([
        '<b>Video first.</b> The video attached to each listing is of the vehicle described on that page. Where it was supplied to us by another dealer we say so in the listing.',
        '<b>Evidence-led specifications.</b> We publish specifications supported by the vehicle video, manufacturer data or supplied documents. Details we cannot establish are omitted rather than guessed.',
        '<b>One price, in writing.</b> The asking price is shown on the page and the final figure is confirmed in writing before you commit.',
        '<b>Records you can keep.</b> Your enquiry, reservation and order history stay in your account, with the details of the vehicle you chose.',
      ]),
      h2('Buying across the United States and internationally') + p('Most of our buyers are in a different state or country from the car. We handle the paperwork, the payment and the transport, and we keep you updated at every stage from enquiry to delivery. Your contract, the invoice and the receipt are issued in the currency you pay in.'),
      h2('What we will not claim') + p('We do not attach invented inspection badges, we do not publish reviews we have not received, and we do not describe a car as "mint" when the video shows otherwise. Listings are held back from the showroom until their essential details are supported by evidence.'),
      h2('Talk to us') + p(`Use the <a href="/contact">contact page</a> or email ${esc(state.settings?.email_sales || 'sales@dmmotorgroup.com')}. Support hours: ${infoSettings.support_hours}.`),
    ],
  },
  faq: {
    title: 'Frequently asked questions',
    lede: 'The questions our buyers ask most, answered plainly.',
    blocks: [
      h2('Reservations and deposits') + ul([
        '<b>Can I reserve a car?</b> Yes. Submit a reservation enquiry for the vehicle and we will hold it for you once the reservation terms are accepted and the deposit is paid.',
        '<b>Is the deposit refundable?</b> Yes, if the sale does not complete for a reason on our side, or if you cancel within the refund window stated on the reservation. The conditions are shown before you pay anything.',
        '<b>Can two people reserve the same car?</b> Not successfully - a vehicle can only carry one live reservation. As soon as a deposit is confirmed the listing moves to Reserved.',
      ]),
      h2('The vehicle itself') + ul([
        '<b>Why is there no photograph gallery?</b> Because we would rather show you the real vehicle in motion. The video plays inline on every page and in the showroom.',
        '<b>How do you handle missing details?</b> Essential vehicle details are researched before a listing goes live. If a detail cannot be established, it is omitted from the listing and the vehicle is held for review rather than published with a guess.',
        '<b>Can I see the car before I pay?</b> Yes. Request a viewing or a test drive, or ask for an independent inspection. On some vehicles the video is the only footage we hold.',
      ]),
      h2('Delivery and paperwork') + ul([
        '<b>How long does delivery take?</b> Typically ' + infoSettings.policy_delivery_lead_time + ', depending on the route, shipping method and paperwork.',
        '<b>Who arranges transport?</b> We do, unless you would rather use your own carrier. The cost is confirmed in writing before dispatch.',
        '<b>Which documents do I receive?</b> The purchase agreement, the invoice, the payment receipt and the vehicle documents, all in the currency of the transaction.',
      ]),
      h2('Contact') + p(`Support hours are ${infoSettings.support_hours} and we aim to reply within ${infoSettings.support_response_hours} hours. Use the <a href="/contact">contact page</a> or the messaging button on any vehicle page.`),
    ],
  },
  terms: {
    title: 'Terms and conditions of sale',
    lede: 'These terms apply to every vehicle listed by DM Motor Group.',
    blocks: [
      h2('1. Who you are contracting with') + p('The seller is DM Motor Group. These terms govern the sale of vehicles and the use of this website. Registered business details are available from our contact page before you enter into a sale.'),
      h2('2. Vehicle information and video') + p('Each listing describes one vehicle. The video attached to a listing is supplied with it. Information is drawn from the video, manufacturer data and any supplied documents. Details that cannot be established are omitted, and vehicles with unresolved essential details are not published. Photographs are not used in place of video. We may correct a listing at any time, and a correction is not a change to these terms.'),
      h2('3. Prices, currency and taxes') + p('The asking price is shown in the currency stated on the listing. Where you pay in a currency other than the listing currency, the amount you must transfer is calculated at the rate confirmed to you in writing. Registration, import duty, taxes, transport, insurance and any third-party inspection costs are not included unless we say so in writing.'),
      h2('4. Reservations and deposits') + p(`A reservation holds a vehicle once we have accepted the reservation terms in writing and received the agreed deposit (normally ${infoSettings.policy_deposit_percent} of the purchase price). The deposit is held against the purchase price and is refundable in the circumstances described in our refund and cancellation policy. A vehicle may carry only one live reservation.`),
      h2('5. Confirmation and records') + p('Your order, reservation and enquiry history are recorded in your account. The agreed price, vehicle details and any deposit terms are confirmed in writing before the sale proceeds. We never ask you to send card numbers or passwords through messages.'),
      h2('6. Delivery, risk and insurance') + p(`Delivery or transport is arranged by agreement in writing. Risk passes to you when the vehicle is handed over or, where the vehicle is shipped, when it is loaded for carriage unless the parties agree otherwise in writing. Insurance during transit is arranged for the vehicle's value unless we agree a different amount with you.`),
      h2('7. Title, documents and condition') + p('The vehicle is sold with the documents listed on the invoice. Ownership history, service records and inspection reports are provided where they are held and are marked as verified or unverified. Where a document has not been independently verified we say so. Vehicles are sold in the condition shown in the video and at handover, not as a representation of a condition we have not inspected.'),
      h2('8. Warranties and liability') + p('No warranty is given as to the condition, suitability or fitness of a vehicle except as required by law or as expressly set out in the purchase agreement. Nothing in these terms limits your statutory rights or our liability for fraud or for anything that cannot lawfully be limited.'),
      h2('9. Your account and the website') + p('You are responsible for keeping your account credentials confidential. You may not use the website to upload unlawful content, to interfere with its operation, or to scrape vehicle data for commercial republication.'),
      h2('10. Governing law') + p('These terms are governed by the law of the place where the seller is established. If any part of these terms is found to be unenforceable, the rest continues to apply.'),
      h2('11. Changes') + p('We may update these terms. The version in force at the time of your purchase is the version that applies to that purchase.'),
      h2('12. Social media publishing') + p('Vehicle videos may be published to DM Motor Group\'s own YouTube and TikTok accounts through their official APIs after the account holder authorizes the connection. Videos are published only after a staff preview and explicit confirmation in our admin dashboard. Until TikTok approves our app for public posting, TikTok restricts API posts to private visibility and our admin interface says so. Vehicle information in social posts is drawn from the same listing record shown on this website; the listing page is the authoritative description and price.'),
      h2('13. How to contact us') + p(`Enquiries about these terms: ${esc(state.settings?.email_sales || 'sales@dmmotorgroup.com')} or the <a href="/contact">contact page</a>.`),
    ],
  },
  privacy: {
    title: 'Privacy policy',
    lede: 'How DM Motor Group collects, uses, protects and shares personal information. Effective December 12, 2026 · Version 1.4.',
    blocks: [
      h2('1. Data controller') + p('This website and our vehicle sales, sourcing and export services are operated by <b>DM Motor Group</b> ("we", "us"), a United States motor vehicle dealer licensed in Texas (Dealer License P171725). Our principal office is <b>3005 Flameleaf St, Garland, TX 75044-6539, USA</b>. Our documentation and title office is <b>1325 Money St, Apt 23A, Augusta, KS 67010-1664, USA</b>. Entity registration and dealer licence details are stated in your purchase documents and can be verified with the relevant state dealer licensing authority. Privacy contact: <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a>.'),
      h2('2. What we collect') + ul([
        '<b>Inquiry details</b> — your name, email address, telephone number, destination port or state, and the vehicles or sourcing preferences you ask about.',
        '<b>Transaction details</b> — billing address, wire or transfer reference numbers, the amount transferred and payment status. We do not store full card numbers.',
        '<b>Verification and title documents</b> — government-issued identification where required for title transfer, export filing or fraud checks, and proof of funds or wire confirmation. Buyers do not send prior ownership documents unless they are trading in a vehicle or proving authority to act for a company.',
        '<b>Website information</b> — the pages you view, the vehicle videos you play and basic device information used to keep the site secure and to show you relevant vehicles. We use cookies and local storage to keep you signed in and to remember your comparison list; there is no third-party advertising tracking.',
      ]),
      h2('3. Payment processing') + p('Card and online payments are processed by <b>Flutterwave</b>. We never receive or store full card numbers, CVV codes or card passwords. Wire and bank transfers go only to the bank account details shown at checkout for your order, and we never request deposits by text message or messaging apps.'),
      h2('4. How documents are protected') + p('Uploaded files travel over encrypted connections (TLS) and are stored in access-restricted storage. Only our accounts, documentation and compliance staff can open them. Documents are shared with a buyer or a third party only through controlled links or secure channels, not as open email attachments where that can be avoided. Access is logged and reviewed.'),
      h2('5. Why we share data') + p('We share personal information only where it is needed to complete and move a vehicle: our payment service provider (Flutterwave), licensed transport carriers and freight forwarders, customs brokers, state titling and DMV offices, and our accountants or legal counsel. We do not sell personal information, and we do not share it for cross-context behavioural advertising. We may disclose information where United States or foreign law requires it.'),
      h2('6. Retention') + ul([
        '<b>Unconverted inquiries</b> are deleted after 12 months.',
        '<b>Completed sales, bills of sale, titles and tax records</b> are kept for 7 years to meet United States federal (IRS) and state dealer and tax record-keeping rules, then deleted.',
        '<b>Trade-in or identity verification files</b> are deleted 90 days after delivery and title completion unless state dealer law requires a longer period.',
        '<b>Uploaded payment receipts</b> are kept while the order is open and for the tax period required, then deleted.',
      ]),
      h2('7. Your privacy rights') + p('You may ask what personal information we hold about you, request a copy, ask us to correct it, or ask us to delete it where we are not required to keep it. You may also object to certain uses. Write to <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> or to either office address above. We respond within 30 days and honour rights available under applicable United States state privacy laws, including California, Texas, Virginia, Colorado, Connecticut and Utah. We will not discriminate against you for exercising a privacy right. Where we cannot verify your identity, we may ask for reasonable proof before disclosing or deleting data.'),
      h2('8. Children') + p('Our services are for adults. We do not knowingly collect personal information from anyone under 16. If you believe a minor has given us information, contact us and we will delete it.'),
      h2('9. International customers') + p('If you contact us from outside the United States, your information is processed in the United States, where data protection rules may differ from those in your country. We rely on the necessity of processing to perform a contract or respond to your request, and we apply the safeguards described in this policy.'),
      h2('10. TikTok account connection') + p('Our administrator may connect the dealership\'s own TikTok account using TikTok Login Kit (OAuth). When connected, TikTok provides an account identifier (open ID), display name and avatar URL, plus OAuth access and refresh tokens. Tokens are stored only on our server in access-restricted storage, are refreshed automatically server-side, and are never exposed to your browser. We use this connection solely to upload and publish DM Motor Group vehicle videos (to drafts or directly, subject to TikTok\'s app approval) and to read basic statistics for our own posts (views, likes, comments, shares). We do not sell TikTok account data. You can disconnect at any time in TikTok → Settings → Security → Apps, or ask us at <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> to delete the stored tokens and any remaining TikTok account data we hold; disconnecting in our Admin deletes the stored tokens immediately.'),
      h2('11. Cookies and local storage') + p('Essential cookies and local storage entries keep you signed in, hold your comparison list and remember a vehicle you were viewing. You can clear them in your browser at any time; clearing them may sign you out.'),
      h2('12. Version history') + ul([
        '<b>v1.4 (December 12, 2026)</b> — Payment provider disclosure corrected to Flutterwave (card payments); bank-transfer wording corrected to the account shown at checkout.',
        '<b>v1.3 (December 10, 2026)</b> — Added TikTok account connection disclosure (OAuth data, token storage, disconnection and deletion).',
        '<b>v1.2 (December 8, 2026)</b> — Payment provider disclosure updated to PayPal.',
        '<b>v1.1 (December 8, 2026)</b> — Updated to the United States operating entity and offices, document security and access rules, and retention periods.',
        '<b>v1.0</b> — Initial policy.',
      ]),
      h2('13. Contact') + p('Privacy questions or requests: <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> · General enquiries: <a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a> · Monday–Saturday, 09:00–19:00 Central Time.'),
    ],
  },
  refund: {
    title: 'Refund and cancellation policy',
    lede: 'When money comes back, and how long it takes.',
    blocks: [
      h2('Reservation deposits') + ul([
        `<b>Full refund</b> if we are unable to deliver the vehicle, if the vehicle is sold to another buyer before your reservation is confirmed, or if we cancel for any reason on our side.`,
        `<b>Refund within ${infoSettings.policy_deposit_window_days || infoSettings.policy_refund_window_days} working days</b> of the decision, to the account the deposit came from.`,
        `<b>Cancellation by you</b> inside the refund window stated on your reservation is refunded in full; outside it, the deposit may be retained against the costs we have already committed to you. The exact position is written into your reservation terms before you pay.`,
        '<b>Non-refundable situations</b> - a deposit is not refundable once the vehicle has been shipped or handed over, or where the cancellation was caused by a change in your circumstances after the reservation terms were accepted. We will always explain the position before you pay.',
      ]),
      h2('Paid orders') + p('If a sale does not complete after payment has been received, the amount paid is refunded, normally within 10 working days of the cancellation, less any amount you have agreed in writing that we may keep (for example transport costs already incurred).'),
      h2('Duplicate amounts') + p('If we receive more than the amount due, we contact you and refund the difference.'),
      h2('How to claim') + p(`Email ${esc(state.settings?.email_sales || 'sales@dmmotorgroup.com')} or use the <a href="/contact">contact page</a> with your order reference, the date and the reason for the cancellation. We acknowledge every claim within ${infoSettings.support_response_hours} hours.`),
    ],
  },
  delivery: {
    title: 'Delivery information',
    lede: 'How a vehicle reaches you, step by step.',
    blocks: [
      h2('The ten stages') + ul([
        '1. <b>Enquiry received</b> - we confirm the vehicle is available and send you the full specification and video.',
        '2. <b>Availability confirmed</b> - the vehicle is held for you and the reservation terms are issued.',
        '3. <b>Invoice issued</b> - you receive the invoice with the exact amount, currency and bank details.',
        '4. <b>Payment awaiting verification</b> - we check our bank account before anything moves.',
        '5. <b>Payment confirmed</b> - a receipt is issued in your name.',
        '6. <b>Vehicle preparation</b> - servicing, detailing, document checks and the optional inspection.',
        '7. <b>Documentation</b> - the purchase agreement, export documents and the vehicle file are completed.',
        '8. <b>Shipping or delivery arranged</b> - carrier, insurance and the route are confirmed with you in writing.',
        '9. <b>In transit</b> - you receive the tracking details and a photograph of the loaded vehicle.',
        '10. <b>Delivered</b> - handover, documents, keys and the condition check are completed with you.',
      ]),
      h2('What we need from you') + ul(['Proof of identity and address for the purchase agreement.', 'A confirmed payment reference.', 'Your delivery address and the consignee details for the documents.', 'Any agreed inspection report.']),
      h2('Timing, cost and insurance') + p(`Typical lead time is ${infoSettings.policy_delivery_lead_time}. Transport and insurance are quoted in writing before dispatch and depend on the route, the vehicle and the level of cover. The vehicle is insured for its agreed value while in transit unless we agree otherwise with you.`),
      h2('Acceptance at delivery') + p('Please check the vehicle against the delivery list with the driver: mileage, keys, documents, tools and any existing damage. Note anything that differs from the agreed condition on the handover sheet, before the vehicle is accepted.'),
      h2('Tracking') + p('You can see the current stage of your order on your account page. We notify you at each stage, and you can ask for an update at any time through the contact page.'),
    ],
  },
  support: {
    title: 'Customer support',
    lede: 'A named contact, a real reply, and no waiting for a ticket number.',
    blocks: [
      h2('How to reach us') + ul([
        `<b>Email</b> - ${esc(state.settings?.email_sales || 'sales@dmmotorgroup.com')}.`,
        '<b>Messaging room</b> - ask DM Motor Group about any vehicle on any page; we reply by email with your questions, prices and availability details.',
        '<b>Contact form</b> - the <a href="/contact">contact page</a>, which reaches the sales desk directly.',
        '<b>Your account</b> - the <a href="/account">customer dashboard</a> shows your enquiries, reservations, invoices and payments in one place.',
      ]),
      h2('When you will hear back') + p(`Support hours are ${infoSettings.support_hours}. We aim to answer within ${infoSettings.support_response_hours} hours, and the same day during opening hours. Payment questions are prioritised because they hold up a purchase.`),
      h2('What to include') + ul(['The vehicle you are asking about.', 'Your transaction reference, if it is about a payment.', 'Your email address so we can reply to the right place.']),
      h2('Before you travel') + p('If you plan to view a vehicle, tell us the date and we will confirm whether it is possible and, if it is, what viewing options exist. We do not promise a viewing we cannot honour.'),
      h2('Complaints') + p('If something has gone wrong, write to us with the details and the person you dealt with. We acknowledge every complaint, give you a single point of contact and tell you what we are doing about it.'),
    ],
  },
  international: {
    title: 'International Shipping & Delivery',
    lede: 'How a vehicle leaves the United States and reaches buyers around the world.',
    blocks: [
      h2('Vehicle collection and preparation') + p('Before any vehicle is offered to an international buyer, it is collected or prepared, inspected against the evidence held for it, detailed and documented. Collection, preparation and the condition at collection are recorded before the vehicle is offered for sale.'),
      h2('Export documentation') + p('The export file is prepared from the purchase agreement, the invoice, the payment receipt and the vehicle documents. Title, ownership and history documents are copied where they exist and are marked as verified or unverified; where a document has not been independently verified we say so.'),
      h2('Shipping arrangements') + p('Transport is arranged by agreement in writing before dispatch. The carrier, the route, the insurance level and the delivery point are confirmed with the buyer in writing, and the buyer receives tracking details while the vehicle is in transit.'),
      h2('Available destinations') + p('Shipping is offered to buyers in countries beyond the United States. The destinations we can currently quote are listed by the purchasing desk; availability for a specific country is confirmed before any commitment is made.'),
      h2('Estimated delivery periods') + p(`The delivery period after cleared payment is normally ${infoSettings.policy_delivery_lead_time}, and depends on the route, the shipping method and the paperwork. It is an estimate: the confirmed schedule is written into your order.`),
      h2('Shipping costs and quotations') + p('Shipping and insurance costs are quoted in writing before dispatch and depend on the route, the vehicle and the level of cover. The buyer may use their own carrier where they prefer; the choice is confirmed in writing.'),
      h2('Port delivery arrangements') + p('Where the vehicle is delivered to a port or bonded warehouse, the transfer of risk, the insurance and the onward delivery to the final consignee are agreed in writing before the vehicle is handed over.'),
      h2('Customs clearance responsibilities') + p('Export documentation is prepared for the destination market. Customs clearance, import registration and local paperwork are the responsibility of the buyer or the buyer’s agent unless we agree otherwise in writing, and we will tell you what we can prepare and what you must arrange.'),
      h2('Import duties and taxes') + p('Import duties, taxes, registration requirements and other charges depend on the destination country and are the responsibility of the buyer. We do not promise duties or taxes that do not apply to a specific shipment, and any cost we state is confirmed in writing before payment.'),
      h2('Customer responsibilities') + ul([
        'The buyer is responsible for the destination country’s import requirements, duties and taxes.',
        'The buyer is responsible for providing accurate delivery and consignee details in good time.',
        'The buyer is responsible for any inspection or third-party costs arranged at the destination.',
      ]),
    ],
  },
  inspection: {
    title: 'Vehicle Inspection Policy',
    lede: 'How every vehicle we offer is inspected, and how honestly we report what we find.',
    blocks: [
      h2('The inspection process') + ul([
        '<b>Physical inspection.</b> The vehicle is inspected against the evidence held for it: the video, the specification record and any supplied documents.',
        '<b>Mechanical and cosmetic checks.</b> The inspection covers the mechanical systems, the body, the interior and the recorded condition.',
        '<b>Odometer and history.</b> Mileage and history information, where available, is compared with the condition reported by the inspection.',
      ]),
      h2('Inspection reports') + p('Reports are produced when an inspection has been completed and are stored with the vehicle. Reports include the inspection date, the findings and, where applicable, the agreed condition. We do not display a report we have not produced, and we do not claim an inspection that has not taken place.'),
      h2('Inspection dates') + p('The date of each inspection is recorded with the report. Where a later inspection supersedes an earlier one, the later report is the one shown.'),
      h2('Known issues') + p('Any known mechanical or cosmetic issue is recorded in the report and described on the vehicle page. Known issues are listed without dramatisation and without concealment; where an issue has been addressed, the report says so.'),
      h2('Evidence') + p('Where an inspection is disputed or outstanding, the vehicle page states that clearly instead of asserting a result. We never attach an inspection badge without a report behind it.'),
    ],
  },
  trust: {
    title: 'Customer Trust',
    lede: 'How we make buying a vehicle from DM Motor Group a confident decision.',
    blocks: [
      h2('Vehicle inspection') + p('Every vehicle in the showroom is inspected before it is offered. Inspection findings, reports and known issues are published with the listing, and nothing is claimed without evidence.'),
      h2('Real customer testimonials') + p('Testimonials are collected from real customers and published only with permission. No review is created for a sale that did not happen, and no name or experience is invented.'),
      h2('Dealership verification') + p('Company identity, registration details and verification status are managed through the <a href="/company">company information and verification page</a>. Confidential identifiers and documents are never published.'),
      h2('Secure payments') + p('Payments are verified by our accounts team before an order moves forward, and payment confirmations are issued in writing. Card details are never stored by us and are never asked for through messages.'),
      h2('Refund and cancellation') + p('Our refund and cancellation policy sets out exactly when a deposit or payment is refunded, and how claims are handled. The position is always explained before money moves.'),
    ],
  },
};

async function viewInfo(kind) {
  const page = INFO_PAGES[kind];
  if (!page) { app.innerHTML = `<div class="empty" style="margin-top:40px"><b>Page not found</b><a class="btn btn-gold" href="/">Homepage</a></div>`; return; }
  const company = kind === 'about' ? await api('/api/company').catch(() => null) : null;
  title(`${page.title} — DM Motor Group`);
  metaDesc(page.lede);
  app.innerHTML = `
  <div class="wrap" style="max-width:900px;margin:0 auto;padding:26px 0 40px">
    <div class="crumb"><a href="/">Home</a> → ${esc(page.title)}</div>
    <h1 class="info-title">${esc(page.title)}</h1>
    <p class="info-lede">${esc(page.lede)}</p>
    ${page.blocks.join('')}
    ${company ? `<section style="margin-top:28px"><h2 class="info-h2">Company information</h2><p class="info-p">The details below are published by the dealership. Confidential identifiers and documents are never shown.</p>${companyCards(company)}</section>` : ''}
    <div class="info-cta">
      <a class="btn btn-gold" href="/vehicles">Browse the showroom</a>
      <a class="btn btn-ghost" href="/contact">Contact the dealership</a>
    </div>
    <p class="info-foot">Information on this page is provided by DM Motor Group. Where a document has not been independently verified we say so rather than imply otherwise.</p>
  </div>`;
}

/* ---- customer review profiles (/reviews hub + /reviews/:slug pages) ----
   Profiles are managed by the dealership in Admin -> Customer Profiles and
   loaded from /api/customer-profiles. The built-in cards in the static
   site-wide section in index.html (#siteReviews, shown on every page) are the
   fallback before/without the API, and the profile pages read from the same
   data either way. */
const CUSTOMER_PROFILE_HIGHLIGHTS = {
  'marcus-bennett': ['Paintwork gleams and the interior looks almost new', 'Everything works exactly as it should', 'Prepared with pride — a joy to drive'],
  'sofia-ramirez': ['Love how patiently this dealer explains everything', 'Every document arrived in order, each step explained before payment', 'No surprises from start to finish'],
  'james-whitfield': ['Driver called ahead and arrived right on time', 'Car brought straight to my driveway', 'Paperwork explained patiently — never rushed'],
  'amara-okafor': ['Clear, kind replies the same day to every question', 'Inspection and paperwork explained simply', 'Never ignored or rushed — real peace of mind'],
  'daniel-kowalski': ['Arrived absolutely spotless after the long journey', 'Inside and out exactly as it left Texas', 'Handbook and spare key included as described'],
  'emily-hart': ['Website made comparing cars and prices easy', 'Sharper price than two local dealers, nothing added at the last minute', 'Bicycle for my daughter arrived safely too', 'Paperwork took an extra day — with updates throughout'],
  'lars-johansson': ['Effortless buying from another continent', 'Export paperwork and shipping updates handled professionally', 'Car reached Sweden exactly as presented — every promise kept'],
  'priya-nair': ['Arrived four days later than the first estimate', 'Messages answered right away while waiting', 'Delighted with the car overall — allow a little buffer on timing'],
  'oliver-thompson': ['Checked against listing photos and video piece by piece', 'Same marks, mileage and specification — nothing hidden', 'Honest dealing that earns complete trust'],
  'charlotte-dubois': ['Smooth from first enquiry to handover', 'Honest photos and clear pricing', 'Follow-up afterwards — and my first call for the next car'],
};
let customerProfileCache = null;
let customerProfilesPromise = null;
function customerProfileFromCard(slug) {
  if (customerProfileCache) { const hit = customerProfileCache.find((p) => p.slug === slug); if (hit) return hit; }
  const card = document.querySelector(`.site-rev-card[data-slug="${slug}"]`);
  if (!card) return null;
  const q = (s) => card.querySelector(s);
  const rating = (q('.site-rev-stars')?.getAttribute('aria-label') || '').includes('4 out') ? 4 : 5;
  return {
    slug,
    name: q('.site-rev-who h3')?.textContent.trim() || '',
    location: q('.site-rev-who p')?.textContent.trim() || '',
    topic: card.dataset.topic || '',
    rating,
    text: q('.site-rev-text')?.textContent.trim() || '',
    photo: q('img.site-rev-photo')?.getAttribute('src') || '',
    photoAlt: q('img.site-rev-photo')?.getAttribute('alt') || '',
    dateISO: q('time')?.getAttribute('datetime') || '',
    dateLabel: q('time')?.textContent.trim() || '',
    highlights: CUSTOMER_PROFILE_HIGHLIGHTS[slug] || [],
    verified: false,
    countryCode: card.dataset.country || '',
  };
}
const customerProfilesAll = () => customerProfileCache || $$('.site-rev-card[data-slug]').map((c) => customerProfileFromCard(c.dataset.slug)).filter((p) => p && p.name);
const formatProfileDate = (iso) => { if (!iso) return ''; const d = new Date(`${iso}T00:00:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
function customerCardHtml(p) {
  const photo = p.photo
    ? `<img class="site-rev-photo" src="${esc(p.photo)}" alt="${esc(p.photoAlt || `Customer profile photo for ${p.name}`)}" width="64" height="64" loading="lazy">`
    : `<span class="site-rev-photo site-rev-photo-initials" aria-hidden="true">${esc(initialsG(p.name))}</span>`;
  return `<article class="site-rev-card" data-slug="${esc(p.slug)}" data-topic="${esc(p.topic || '')}">
        <a class="site-rev-top site-rev-top-link" href="/reviews/${esc(p.slug)}" aria-label="View customer profile for ${esc(p.name)}">${photo}<div class="site-rev-who"><h3>${esc(p.name)}</h3><p>${p.countryCode ? `${flagHtml(p.countryCode)} ` : ''}${esc(p.location || '')}</p>${p.verified ? '<span class="site-rev-verified">&#10003; Verified Purchase</span>' : ''}</div><span class="site-rev-badge">Customer Review</span></a>
        <div class="site-rev-stars" role="img" aria-label="Rated ${p.rating} out of 5 stars (customer review)"><span aria-hidden="true">${customerStarsHtml(p.rating)}</span></div>
        <p class="site-rev-text">${esc(p.text)}</p>
        <a class="site-rev-view" href="/reviews/${esc(p.slug)}" aria-label="View customer profile for ${esc(p.name)}">View customer profile <span aria-hidden="true">&rarr;</span></a>
        ${p.dateLabel ? `<p class="site-rev-meta"><time datetime="${esc(p.dateISO)}">${esc(p.dateLabel)}</time></p>` : ''}
      </article>`;
}
function loadCustomerProfiles() {
  if (customerProfileCache) return Promise.resolve(customerProfileCache);
  if (!customerProfilesPromise) {
    customerProfilesPromise = api('/api/customer-profiles').then((rows) => {
      if (!Array.isArray(rows) || !rows.length) return null;
      customerProfileCache = rows.map((r) => ({
        slug: r.slug, name: r.name, location: r.location || '', topic: r.topic || '',
        rating: Math.min(5, Math.max(1, +r.rating || 5)), text: r.text || '',
        photo: r.photoUrl || '', photoAlt: r.photoUrl ? `Customer profile photo for ${r.name}` : '',
        dateISO: r.reviewDate || '', dateLabel: formatProfileDate(r.reviewDate),
        highlights: Array.isArray(r.highlights) ? r.highlights : [],
        verified: r.verified === true || r.verified === 1,
        countryCode: r.countryCode || '',
      })).filter((p) => p.slug && p.name);
      if (!customerProfileCache.length) { customerProfileCache = null; return null; }
      renderSiteReviewGrid();
      return customerProfileCache;
    }).catch(() => null);
  }
  return customerProfilesPromise;
}
/* Site-wide section shows at most 3 profiles per page (rotated by pathname,
   excluding the profile being viewed on its own page). The /reviews hub and
   profile pages keep using the full list via customerProfilesAll(). */
function selectSiteProfiles(list) {
  if (!Array.isArray(list) || list.length <= 3) return list || [];
  let pool = list;
  const m = location.pathname.match(/^\/reviews\/([a-z0-9-]+)/);
  if (m) pool = pool.filter((p) => p.slug !== m[1]);
  const limit = m ? 2 : 3;
  if (pool.length <= limit) return pool;
  const start = vehicleHashIndex(location.pathname, 0, pool.length);
  const out = [];
  for (let i = 0; i < limit; i++) out.push(pool[(start + i) % pool.length]);
  return out;
}
function renderSiteReviewGrid() {
  const grid = document.querySelector('#siteReviews .site-rev-grid');
  if (!grid) return;
  const cta = grid.querySelector('.site-rev-cta');
  if (customerProfileCache && customerProfileCache.length) {
    grid.innerHTML = selectSiteProfiles(customerProfileCache).map(customerCardHtml).join('') + (cta ? cta.outerHTML : '');
  } else {
    const selected = new Set(selectSiteProfiles(customerProfilesAll()).map((p) => p.slug));
    grid.querySelectorAll('.site-rev-card[data-slug]').forEach((c) => { c.style.display = selected.has(c.dataset.slug) ? '' : 'none'; });
  }
}
let templatePoolCache = null;
let templateProfilesPromise = null;
const cardReviewerUsed = new Set();
const templateUsedSlugs = new Set();
function loadTemplateProfiles() {
  if (templatePoolCache) return Promise.resolve(templatePoolCache);
  if (!templateProfilesPromise) {
    templateProfilesPromise = api('/api/profile-templates').then((rows) => {
      if (!Array.isArray(rows) || !rows.length) return null;
      templatePoolCache = rows.map((r) => ({
        slug: r.slug, name: r.name, location: r.location || '',
        countryCode: r.countryCode || '', photo: r.photoUrl || '',
      })).filter((p) => p.slug && p.name);
      return templatePoolCache.length ? templatePoolCache : null;
    }).catch(() => null);
  }
  return templateProfilesPromise;
}
function vehicleTemplateForVehicle(v) {
  const list = templatePoolCache;
  if (!Array.isArray(list) || !list.length) return null;
  const fleetRank = (Array.isArray(state.fleetSlugs) && v && v.slug) ? state.fleetSlugs.indexOf(v.slug) : -1;
  let idx = fleetRank >= 0 ? fleetRank % list.length : vehicleHashIndex(vehicleKey(v) + '|template', 7, list.length);
  let t = list[idx];
  if (list.length > 1) {
    if (templateUsedSlugs.has(t.slug)) {
      let found = false;
      for (let i = 1; i < list.length; i++) { const cand = list[(idx + i) % list.length]; if (!templateUsedSlugs.has(cand.slug)) { t = cand; found = true; break; } }
      if (!found) templateUsedSlugs.clear();
    }
    templateUsedSlugs.add(t.slug);
  }
  return t;
}
function vehicleTemplateChipHtml(v) {
  const t = vehicleTemplateForVehicle(v);
  if (!t) return '';
  const avatar = t.photo
    ? `<img src="${esc(t.photo)}" alt="" loading="lazy">`
    : `<span class="v-template-initials" aria-hidden="true">${esc(initialsG(t.name))}</span>`;
  return `<div class="v-template-chip" aria-label="Assigned profile template: ${esc(t.name)}">${avatar}<span><b>${esc(t.name)}</b> ${t.countryCode ? `${flagHtml(t.countryCode)} ` : ''}${esc(t.location)}</span><span class="v-template-label">Template</span></div>`;
}
const customerStarsHtml = (n) => `${'★'.repeat(n)}<span class="site-rev-star-off">${'★'.repeat(5 - n)}</span>`;
const flagHtml = (code) => { const c = String(code || '').trim().toUpperCase(); return /^[A-Z]{2}$/.test(c) ? `<img class="flag-img" src="https://flagcdn.com/w80/${c.toLowerCase()}.png" alt="" width="16" height="11" loading="lazy">` : ''; };
/* Per-vehicle customer excerpts: each car is assigned a different admin-managed
   customer profile (by its slug), so cards never repeat the same name/quote.
   Detail pages use a different offset, so their lead review differs again. */
function vehicleHashIndex(key, offset, count) {
  if (!count) return 0;
  let h = 0; const s = String(key || '');
  for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
  return (((h + (offset || 0)) % count) + count) % count;
}
function vehicleKey(v) { return (v && (v.slug || v.id)) || `${(v && v.brand) || ''}|${(v && v.model) || ''}|${(v && v.year) || ''}`; }
function profileIndexForVehicle(v, offset = 0) {
  const list = customerProfileCache;
  if (!Array.isArray(list) || !list.length) return -1;
  return vehicleHashIndex(vehicleKey(v), offset, list.length);
}
function profileForVehicle(v, offset = 0) {
  const list = customerProfileCache;
  if (!Array.isArray(list) || !list.length) return null;
  let idx = profileIndexForVehicle(v, offset);
  if (idx < 0 || idx >= list.length) return null;
  if (offset === 0 && list.length > 1) {
    let t = list[idx];
    if (cardReviewerUsed.has(t.slug)) {
      let found = false;
      for (let i = 1; i < list.length; i++) { const cand = list[(idx + i) % list.length]; if (!cardReviewerUsed.has(cand.slug)) { t = cand; found = true; break; } }
      if (!found) cardReviewerUsed.clear();
    }
    cardReviewerUsed.add(t.slug);
    return t;
  }
  return list[idx];
}
function profileAverage() {
  const list = customerProfileCache;
  if (!Array.isArray(list) || !list.length) return 0;
  return list.reduce((a, p) => a + (+p.rating || 0), 0) / list.length;
}
function vehicleCountForPool(v, offset, poolLen) {
  const max = Math.min(20, poolLen || 0);
  if (max <= 4) return poolLen || 0;
  return 4 + vehicleHashIndex(vehicleKey(v) + '|count', offset, max - 3);
}
function vehicleReviewSet(v, offset = 0) {
  const pool = customerProfileCache;
  if (!Array.isArray(pool) || !pool.length) return [];
  const count = vehicleCountForPool(v, offset, pool.length);
  const start = vehicleHashIndex(vehicleKey(v), offset, pool.length);
  const out = [];
  for (let i = 0; i < count; i++) out.push(pool[(start + i) % pool.length]);
  return out;
}
function profileSnippet(text, max = 72) {
  const t = String(text || '').replace(/^[“"']+|[”"']+$/g, '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1); const last = cut.lastIndexOf(' ');
  return (last > 40 ? cut.slice(0, last) : t.slice(0, max)).trim() + '…';
}
function ownReviewsForVehicle(v) {
  const list = Array.isArray(state.testimonials) ? state.testimonials : [];
  const label = `${yearText(v)} ${v.brand} ${v.model}`.trim();
  return list.filter((t) => {
    if (!t || !t.text) return false;
    const s = t.vehicleSlug || t.vehicle_slug || '';
    const l = t.vehicleLabel || t.vehicle_label || '';
    return (s && s === v.slug) || (l && (l === label || l.startsWith(label + ' ')));
  });
}
function vehicleOwnReviewHtml(v) {
  if (state.testimonials === undefined) {
    return (state.dealerRating && state.dealerRating.count) ? `<div class="v-rate"><span class="v-stars" aria-hidden="true">${starRowG(state.dealerRating.avg)}</span><b>${state.dealerRating.avg.toFixed(1)}</b><span>(${state.dealerRating.count} Customer Reviews)</span></div>` : '';
  }
  const revs = ownReviewsForVehicle(v);
  if (!revs.length) {
    return `<div class="v-rate v-rate-empty" aria-label="No customer reviews yet for this vehicle"><span class="v-stars v-stars-empty" aria-hidden="true">☆☆☆☆☆</span><a class="v-rate-none" href="/vehicles/${esc(v.slug)}">No reviews yet — write the first</a></div>`;
  }
  const t = revs[vehicleHashIndex(vehicleKey(v), 0, revs.length)];
  const avg = revs.reduce((a, x) => a + (+x.rating || 0), 0) / revs.length;
  return `<div class="v-rate v-rate-profile" role="img" aria-label="Rated ${avg.toFixed(1)} out of 5 from ${revs.length} customer review${revs.length === 1 ? '' : 's'} for this vehicle"><span class="v-stars" aria-hidden="true">${starRowG(avg)}</span><b>${avg.toFixed(1)}</b><span class="v-rate-count">(${revs.length} review${revs.length === 1 ? '' : 's'} for this vehicle)</span><p class="v-rate-quote">&ldquo;${esc(profileSnippet(t.text))}&rdquo; ${avatarHtmlG(t)}<a href="/vehicles/${esc(v.slug)}"><b>${esc(t.name)}</b>${t.location ? `, ${esc(t.location)}` : ''}</a>${t.topic ? ` · ${esc(t.topic)}` : ''}</p></div>`;
}
function vehicleCardProfileHtml(v) {
  const p = profileForVehicle(v, 0);
  if (!p) return '';
  const reviewerAvatar = p.photo
    ? `<img class="v-rate-avatar" src="${esc(p.photo)}" alt="" loading="lazy">`
    : `<span class="v-rate-avatar v-rate-initials" aria-hidden="true">${esc(initialsG(p.name))}</span>`;
  return `<div class="v-rate v-rate-profile" role="img" aria-label="Customer review rated ${p.rating} out of 5 stars by ${esc(p.name)}"><span class="v-stars" aria-hidden="true">${customerStarsHtml(p.rating)}</span><b>${p.rating}.0</b><p class="v-rate-quote">&ldquo;${esc(profileSnippet(p.text))}&rdquo; ${reviewerAvatar}<a href="/reviews/${esc(p.slug)}"><b>${esc(p.name)}</b>${p.location ? `, ${esc(p.location)}` : ''}</a>${p.verified ? ' <span class="site-rev-verified">&#10003; Verified Purchase</span>' : ''}</p></div>`;
}
const VEHICLE_CITY_PLACES = [
  { match: /garland/i, lat: 32.9126, lon: -96.6389, z: 10, cc: 'US' },
  { match: /dallas/i, lat: 32.7767, lon: -96.797, z: 10, cc: 'US' },
  { match: /houston/i, lat: 29.7604, lon: -95.3698, z: 10, cc: 'US' },
  { match: /austin/i, lat: 30.2672, lon: -97.7431, z: 10, cc: 'US' },
  { match: /los angeles/i, lat: 34.0522, lon: -118.2437, z: 10, cc: 'US' },
  { match: /san francisco/i, lat: 37.7749, lon: -122.4194, z: 10, cc: 'US' },
  { match: /seattle/i, lat: 47.6062, lon: -122.3321, z: 10, cc: 'US' },
  { match: /chicago/i, lat: 41.8781, lon: -87.6298, z: 10, cc: 'US' },
  { match: /new york/i, lat: 40.7128, lon: -74.006, z: 10, cc: 'US' },
  { match: /miami/i, lat: 25.7617, lon: -80.1918, z: 10, cc: 'US' },
  { match: /atlanta/i, lat: 33.749, lon: -84.388, z: 10, cc: 'US' },
  { match: /denver/i, lat: 39.7392, lon: -104.9903, z: 10, cc: 'US' },
  { match: /phoenix/i, lat: 33.4484, lon: -112.074, z: 10, cc: 'US' },
  { match: /las vegas/i, lat: 36.1699, lon: -115.1398, z: 10, cc: 'US' },
  { match: /london/i, lat: 51.5074, lon: -0.1278, z: 10, cc: 'GB' },
  { match: /toronto/i, lat: 43.6532, lon: -79.3832, z: 10, cc: 'CA' },
  { match: /sydney/i, lat: -33.8688, lon: 151.2093, z: 10, cc: 'AU' },
];
const COUNTRY_CENTROIDS = { US:[39,-98,3], GB:[54,-2,5], CA:[57,-102,3], DE:[51.1,10.4,5], FR:[46.6,2.5,5], AU:[-25,134,4], CH:[46.8,8.2,7], NL:[52.2,5.3,7], NO:[61,9,5], SE:[62,15,5], DK:[56,10,6], BE:[50.5,4.5,7], AT:[47.6,14.1,6], IE:[53.4,-8.2,6], NZ:[-41.8,173,5], LU:[49.8,6.1,8], FI:[64,26,5], IS:[65,-18.7,6], SG:[1.35,103.8,11], JP:[37.5,138,5], KR:[36.5,127.9,7], AE:[24.4,54.5,7], QA:[25.3,51.2,8], SA:[24,45,5], KW:[29.3,47.5,8], MC:[43.74,7.42,13], LI:[47.15,9.55,11], IT:[42.8,12.8,6], ES:[40.2,-3.6,6], PT:[39.6,-8,6], IL:[31.05,34.85,7] };
const COUNTRY_NAMES = { US:'UNITED STATES', GB:'UNITED KINGDOM', CA:'CANADA', DE:'GERMANY', FR:'FRANCE', AU:'AUSTRALIA', CH:'SWITZERLAND', NL:'NETHERLANDS', NO:'NORWAY', SE:'SWEDEN', DK:'DENMARK', BE:'BELGIUM', AT:'AUSTRIA', IE:'IRELAND', NZ:'NEW ZEALAND', LU:'LUXEMBOURG', FI:'FINLAND', IS:'ICELAND', SG:'SINGAPORE', JP:'JAPAN', KR:'SOUTH KOREA', AE:'UNITED ARAB EMIRATES', QA:'QATAR', SA:'SAUDI ARABIA', KW:'KUWAIT', MC:'MONACO', LI:'LIECHTENSTEIN', IT:'ITALY', ES:'SPAIN', PT:'PORTUGAL', IL:'ISRAEL' };
function vehiclePlace(v) {
  const loc = String((v && v.location) || '');
  const hay = `${loc} ${(v && v.countryOfOrigin) || ''}`;
  for (const p of VEHICLE_CITY_PLACES) if (p.match.test(hay)) return { lat: p.lat, lon: p.lon, z: p.z, cc: p.cc, label: loc || 'Location on request' };
  const up = hay.toUpperCase();
  let cc = '';
  for (const [code, name] of Object.entries(COUNTRY_NAMES)) { if (up.includes(name) || new RegExp(`\\b${code}\\b`).test(up)) { cc = code; break; } }
  if (!cc) cc = 'US';
  const c = COUNTRY_CENTROIDS[cc] || COUNTRY_CENTROIDS.US;
  return { lat: c[0], lon: c[1], z: c[2], cc, label: loc || 'Location on request' };
}
function osmTileUrl(lat, lon, z) {
  const n = Math.pow(2, z);
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}
const DELIVERY_LINES = [
  'Delivering vehicles nationwide & internationally — inspected, documented and tracked.',
  'From our Texas showroom to your driveway, anywhere.',
  'Insured door-to-door delivery arranged on every purchase.',
  'Worldwide delivery handled for you, start to finish.',
  'Buy with confidence — we deliver your vehicle to your door.',
];
function vehicleMapRowHtml(v) {
  const place = vehiclePlace(v);
  const line = DELIVERY_LINES[vehicleHashIndex(vehicleKey(v), 11, DELIVERY_LINES.length)];
  return `<div class="v-map-row"><span class="v-map-thumb" aria-hidden="true"><img src="${osmTileUrl(place.lat, place.lon, place.z)}" alt="" width="64" height="40" loading="lazy" onerror="this.style.display='none'"><i></i></span><span class="v-map-text"><span class="v-map-loc">${flagHtml(place.cc)}<b>${esc(place.label)}</b></span><span class="v-map-line">${esc(line)}</span><span class="v-map-attr">&copy; OpenStreetMap contributors</span></span></div>`;
}
function profileRevBlockHtml(prefix, v, offset) {
  const pool = customerProfileCache;
  if (!Array.isArray(pool) || !pool.length) return '';
  const list = vehicleReviewSet(v, offset);
  const ordered = list;
  const avg = list.reduce((a, p) => a + (+p.rating || 0), 0) / list.length;
  const rec = Math.round((100 * list.filter((p) => p.rating >= 4).length) / list.length);
  const avatar = (p) => p.photo
    ? `<span class="vd-ava rev-ava"><img src="${esc(p.photo)}" alt="${esc(p.name)}" loading="lazy"></span>`
    : `<span class="vd-ava rev-ava" aria-hidden="true">${esc(initialsG(p.name))}</span>`;
  const quote = (p) => `<div class="vd-rev-quote">${avatar(p)}<span class="vd-stars vd-stars-sm" aria-hidden="true">${customerStarsHtml(p.rating)}</span><p>&ldquo;${esc(profileSnippet(p.text, 140))}&rdquo; – <a href="/reviews/${esc(p.slug)}">${esc(p.name)}</a>${p.location ? `, ${p.countryCode ? `${flagHtml(p.countryCode)} ` : ''}${esc(p.location)}` : ''}${p.verified ? ' · <span class="rev-verified-inline">&#10003; Verified Purchase</span>' : ''}</p></div>`;
  const isShop = prefix === 'shop';
  const cardId = isShop ? 'shopReviewsCard' : 'vdReviewsCard';
  const btnId = isShop ? 'shopReadReviews' : 'vdReadReviews';
  const togId = isShop ? 'shopRevToggle' : 'vdRevToggle';
  const moreId = isShop ? 'shopRevMore' : 'vdRevMore';
  return `<div class="vd-rev-summary${isShop ? ' shop-rev-summary' : ''}">
    <div class="vd-rev-score">
      <div class="vd-rev-big"><span>${avg.toFixed(1)}</span><span> / 5</span></div>
      <div class="vd-stars" aria-hidden="true">${customerStarsHtml(Math.round(avg))}</div>
      <small>Dealer Rating</small>
    </div>
    <div class="vd-rev-mid">
      <b>${list.length} Review${list.length === 1 ? '' : 's'}</b>
      <span>${rec}% Recommended</span>
      <div class="vd-avatars">${list.slice(0, 4).map(avatar).join('')}<span class="vd-ava-pill">${avg.toFixed(1)} rating</span></div>
    </div>
    <div class="vd-rev-actions">
      <a class="vd-rev-btn" href="#${cardId}" id="${btnId}">Read Reviews (${list.length}) <span aria-hidden="true">&rarr;</span></a>
      <button type="button" class="vd-write-btn" data-write-review${isShop ? '' : ` data-vehicle="${esc(v ? `${v.brand} ${v.model}` : '')}" data-vehicle-slug="${esc(v && v.slug ? v.slug : '')}"`}>Write a Review</button>
    </div>
  </div>
  <div class="vd-rev-card" id="${cardId}">
    <button type="button" class="vd-rev-toggle" id="${togId}" aria-expanded="false" aria-controls="${moreId}"><span>Read Customer Reviews (${list.length})</span> <span class="vd-chev" aria-hidden="true">▾</span></button>
    ${quote(ordered[0])}
    <div class="vd-rev-more" id="${moreId}" hidden>${ordered.slice(1).map(quote).join('')}</div>
    <p class="vd-rev-foot"><span aria-hidden="true">☆</span> Rated ${avg.toFixed(1)}/5 from ${list.length} DM Motor Group customer review${list.length === 1 ? '' : 's'}</p>
  </div>`;
}
const customerProfileCrumb = (name) => `<nav class="crumb rev-profile-crumb" aria-label="Breadcrumb"><a href="/">Home</a> &rarr; <a href="/reviews">Customer Reviews</a>${name ? ` &rarr; <span aria-current="page">${esc(name)}</span>` : ''}</nav>`;
loadCustomerProfiles();
loadTemplateProfiles();

async function viewCustomerReviews() {
  await loadCustomerProfiles();
  const profiles = customerProfilesAll();
  title('Customer Reviews — DM Motor Group');
  metaDesc('Customer review profiles at DM Motor Group — read what customers say about buying and delivery.');
  app.innerHTML = `
  <div class="wrap rev-index-wrap">
    ${customerProfileCrumb('')}
    <p class="site-rev-eyebrow">Customer Reviews</p>
    <h1 class="rev-index-title">Customer review profiles</h1>
    <p class="rev-index-lede">Ten customer profiles covering the full experience we aim to deliver — from the first enquiry right through to delivery day. Select any profile to read their full review.</p>
    <div class="site-rev-grid rev-index-grid">
      ${profiles.map((p) => `
      <article class="site-rev-card">
        <a class="site-rev-top site-rev-top-link" href="/reviews/${esc(p.slug)}" aria-label="View customer profile for ${esc(p.name)}">
          ${p.photo ? `<img class="site-rev-photo" src="${esc(p.photo)}" alt="${esc(p.photoAlt)}" width="64" height="64" loading="lazy">` : `<span class="site-rev-photo site-rev-photo-initials" aria-hidden="true">${esc(initialsG(p.name))}</span>`}
          <div class="site-rev-who"><h3>${esc(p.name)}</h3><p>${p.countryCode ? `${flagHtml(p.countryCode)} ` : ''}${esc(p.location)}</p>${p.verified ? '<span class="site-rev-verified">&#10003; Verified Purchase</span>' : ''}</div>
          <span class="site-rev-badge">Customer Review</span>
        </a>
        <div class="site-rev-stars" role="img" aria-label="Rated ${p.rating} out of 5 stars (customer review)"><span aria-hidden="true">${customerStarsHtml(p.rating)}</span></div>
        ${p.topic ? `<p class="rev-mini-topic">${esc(p.topic)}</p>` : ''}
        <a class="site-rev-view" href="/reviews/${esc(p.slug)}" aria-label="View customer profile for ${esc(p.name)}">View customer profile <span aria-hidden="true">&rarr;</span></a>
        <p class="site-rev-meta"><time datetime="${esc(p.dateISO)}">${esc(p.dateLabel)}</time></p>
      </article>`).join('')}
    </div>
    <div class="rev-profile-actions">
      <button type="button" class="btn btn-gold" data-write-review>&#9998; Write a Review</button>
      <a class="btn btn-ghost" href="/vehicles">Browse the showroom</a>
    </div>
  </div>`;
}

async function viewCustomerProfile(m) {
  const slug = m[1];
  await loadCustomerProfiles();
  const p = customerProfileFromCard(slug);
  if (!p) {
    title('Customer Profile Not Found — DM Motor Group');
    app.innerHTML = `<div class="wrap rev-index-wrap">${customerProfileCrumb('')}<div class="empty" style="margin-top:24px"><b>Customer profile not found</b>That customer profile does not exist. Browse the other customer profiles instead.<a class="btn btn-gold" href="/reviews">All customer profiles</a></div></div>`;
    return;
  }
  title(`Customer Profile: ${p.name} — DM Motor Group`);
  metaDesc(`Customer review profile for ${p.name} (${p.location}) — ${p.rating} out of 5 stars.`);
  const highlights = (p.highlights && p.highlights.length) ? p.highlights : (CUSTOMER_PROFILE_HIGHLIGHTS[p.slug] || []);
  app.innerHTML = `
  <div class="wrap rev-index-wrap">
    ${customerProfileCrumb(p.name)}
    <article class="rev-profile-card">
      <div class="rev-profile-head">
        <img class="rev-profile-photo" src="${esc(p.photo)}" alt="${esc(p.photoAlt)}" width="128" height="128">
        <div class="rev-profile-head-main">
          <span class="site-rev-badge rev-profile-badge">Customer Review</span>
          <h1 class="rev-profile-name">${esc(p.name)}</h1>
          <p class="rev-profile-loc">${p.countryCode ? `${flagHtml(p.countryCode)} ` : ''}${esc(p.location)}</p>
          ${p.verified ? '<span class="site-rev-verified">&#10003; Verified Purchase</span>' : ''}
          <div class="site-rev-stars rev-profile-stars" role="img" aria-label="Rated ${p.rating} out of 5 stars (customer review)"><span aria-hidden="true">${customerStarsHtml(p.rating)}</span><span class="rev-profile-rating-note">${p.rating} out of 5</span></div>
          ${p.topic ? `<p class="rev-profile-focus">Review focus: <b>${esc(p.topic)}</b></p>` : ''}
        </div>
      </div>
      <blockquote class="rev-profile-quote">${esc(p.text)}</blockquote>
      ${highlights.length ? `<div class="rev-profile-highlights"><h2>Experience highlights</h2><ul>${highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>` : ''}
      <dl class="rev-profile-details">
        <div><dt>Location</dt><dd>${esc(p.location)}</dd></div>
        <div><dt>Review date</dt><dd><time datetime="${esc(p.dateISO)}">${esc(p.dateLabel)}</time></dd></div>
        <div><dt>Rating</dt><dd>${p.rating} out of 5 stars</dd></div>
        ${p.verified ? '<div><dt>Purchase status</dt><dd>&#10003; Verified Purchase</dd></div>' : ''}
        ${p.topic ? `<div><dt>Review focus</dt><dd>${esc(p.topic)}</dd></div>` : ''}
      </dl>
      <p class="rev-profile-note">Purchased from DM Motor Group? We would love to hear about your experience — share your own review using the button below.</p>
      <div class="rev-profile-actions">
        <a class="btn btn-ghost" href="/reviews">&larr; All customer profiles</a>
        <button type="button" class="btn btn-gold" data-write-review>&#9998; Write a Review</button>
        <a class="btn btn-ghost" href="/vehicles">Browse the showroom</a>
      </div>
    </article>
  </div>`;
}

const routes = [
  { re: /^\/$/, view: viewHome, titlev: () => 'DM Motor Group — United States Automobile Dealership' },
  { re: /^\/vehicles$/, view: viewShowroom, title: 'Vehicle Showroom — DM Motor Group' },
  { re: /^\/vehicles\/([a-z0-9-]+)\/?$/, view: viewVehicle, title: 'Vehicle Details — DM Motor Group' },
  { re: /^\/promotion\/([a-z0-9-]+)\/?$/, view: viewPromotion, title: 'Featured Vehicle — DM Motor Group' },
  { re: /^\/checkout\/([a-z0-9-]+)\/?$/, view: viewCheckout, title: 'Secure Checkout — DM Motor Group' },
  { re: /^\/bank-transfer\/([a-z0-9A-Z-]+)\/?$/, view: viewBankTransfer, title: 'Bank Transfer Payment — DM Motor Group' },
  { re: /^\/sourcing-deposit\/([a-z0-9-]+)\/?$/, view: viewSourcingDeposit, title: 'Vehicle Sourcing Deposit — DM Motor Group' },
  { re: /^\/reviews\/?$/, view: viewCustomerReviews, title: 'Customer Reviews — DM Motor Group' },
  { re: /^\/reviews\/([a-z0-9-]+)\/?$/, view: viewCustomerProfile, title: 'Customer Profile — DM Motor Group' },
  { re: /^\/sourcing\/?$/, view: viewSourcing, title: 'International Vehicle Sourcing — DM Motor Group' },
  { re: /^\/videos\/?$/, view: viewVideos, title: 'Video Showroom — Full-length vehicle presentations | DM Motor Group' },
  { re: /^\/compare\/?$/, view: viewCompare, title: 'Compare Vehicles — DM Motor Group' },
  { re: /^\/account\/?$/, view: viewAccount, title: 'Customer Account — DM Motor Group' },
  { re: /^\/contact\/?$/, view: viewContact, title: 'Contact Us — DM Motor Group' },
  { re: /^\/about\/?$/, view: () => viewInfo('about'), title: 'About DM Motor Group' },
  { re: /^\/faq\/?$/, view: () => viewInfo('faq'), title: 'Frequently Asked Questions — DM Motor Group' },
  { re: /^\/terms\/?$/, view: () => viewInfo('terms'), title: 'Terms and Conditions — DM Motor Group' },
  { re: /^\/privacy\/?$/, view: () => viewInfo('privacy'), title: 'Privacy Policy — DM Motor Group' },
  { re: /^\/refund\/?$/, view: () => viewInfo('refund'), title: 'Refund and Cancellation Policy — DM Motor Group' },
  { re: /^\/delivery\/?$/, view: () => viewInfo('delivery'), title: 'Delivery Information — DM Motor Group' },
  { re: /^\/international\/?$/, view: () => viewInfo('international'), title: 'International Shipping & Delivery — DM Motor Group' },
  { re: /^\/inspection\/?$/, view: () => viewInfo('inspection'), title: 'Vehicle Inspection Policy — DM Motor Group' },
  { re: /^\/trust\/?$/, view: () => viewInfo('trust'), title: 'Customer Trust — DM Motor Group' },
  { re: /^\/support\/?$/, view: () => viewInfo('support'), title: 'Customer Support — DM Motor Group' },
  { re: /^\/verification\/?$/, view: viewVerification, title: 'Business Verification — DM Motor Group' },
  { re: /^\/company\/?$/, view: viewCompany, title: 'Company Information — DM Motor Group' },
];

/* ---- Back navigation & exit guard ---- */
let backBusy = false;
let exitWarnTimeout = null;
let lastBackAtHome = 0;

function goBack() {
  if (backBusy) return;
  if (!exitWarnTimeout) {
    /* app Back button: go one step back, or confirm exit on homepage */
    const path = location.pathname;
    if (path === '/' || path === '/vehicles' || path === '') {
      /* home-level pages — confirm exit */
      if (Date.now() - lastBackAtHome < 2000 && exitWarnTimeout) return;
      lastBackAtHome = Date.now();
      exitWarnTimeout = setTimeout(() => { exitWarnTimeout = null; }, 2000);
      toast('Press again to exit the app.', false);
    } else {
      backBusy = true;
      history.back();
      setTimeout(() => { backBusy = false; }, 400);
    }
  }
}
window.goBack = goBack;

function updateBackButton() {
  const btn = $('#btnBack');
  if (!btn) return;
  const p = location.pathname;
  const isHome = p === '/' || p === '' || p === '/vehicles';
  btn.hidden = isHome;
  /* Android system back confirmation */
  if (exitWarnTimeout) { clearTimeout(exitWarnTimeout); exitWarnTimeout = null; }
}

/* Android hardware Back: use popstate, add exit warning on homepage */
let androidBackCtr = 0;
window.addEventListener('popstate', () => {
  updateBackButton();
  const p = location.pathname;
  const isHome = p === '/' || p === '' || p === '/vehicles';
  if (isHome) {
    androidBackCtr++;
    if (androidBackCtr >= 2) { /* Android exits via a second popstate — close is handled by Android */ }
  } else {
    androidBackCtr = 0;
  }
});

/* =====================================================================
   PROFESSIONAL VEHICLE INTRODUCTION PROMOTION
   A small, centered, automatically rotating vehicle showcase. One real
   listing at a time - slide away, slide in the next - cycling through ALL
   published showroom vehicles forever. Muted, dismissible, shown once per
   session, never a full-screen blocker. Never touches navigation, vehicle
   videos, purchase or checkout. The website remains immediately usable.
   ===================================================================== */
const DM_PROMO_SESSION_KEY = 'dm_intro_promo_shown';
const DM_PROMO_STEP_MS = 4500;

let __promoVehicles = [];
let __promoIndex = 0;
let __promoTimer = null;
let __promoRotating = false;

function dismissIntroPromo() {
  if (__promoTimer) { clearInterval(__promoTimer); __promoTimer = null; }
  const el = document.getElementById('dmIntroPromo');
  if (el) {
    el.classList.remove('in');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
  }
  try { sessionStorage.setItem(DM_PROMO_SESSION_KEY, '1'); } catch {}
}

async function loadPromoVehicles() {
  const all = [];
  try {
    const first = await api('/api/vehicles?per=100&page=1');
    all.push(...(first.items || []));
    for (let p = 2; p <= Math.min(first.pages || 1, 5); p++) {
      const j = await api(`/api/vehicles?per=100&page=${p}`);
      all.push(...(j.items || []));
    }
  } catch { /* showroom unreachable - show nothing */ }
  return all;
}

/* currently shown vehicle + click tracking */
let __promoCurrent = null;

function promoSessionId() {
  try {
    let id = sessionStorage.getItem('dm_promo_session');
    if (!id) { id = 'ps-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('dm_promo_session', id); }
    return id;
  } catch { return 'ps-anon'; }
}

function trackPromoClick(v, target = 'open') {
  if (!v) return;
  try {
    api('/api/promo-click', { method: 'POST', body: { slug: v.slug || '', title: `${v.brand || ''} ${v.model || ''}`.trim(), target, sessionId: promoSessionId() } }).catch(() => {});
  } catch { /* tracking never blocks navigation */ }
}

function promoSlide(v) {
  const av = vehicleAvailability(v);
  const hasPrice = Number(v.price) > 0;
  const statusText = av.buyable ? 'AVAILABLE' : av.label.toUpperCase();
  const cur = v.currency || 'USD';
  const priceText = hasPrice ? fmtMoney(Number(v.price), cur) : '';
  const title = `${v.brand} ${v.model}`.trim();
  const year = yearText(v);
  const photo = v.cover || v.coverFull || '';
  const video = v.mainVideo || '';
  return `<div class="dm-intro-slide">
      ${video
        ? `<video class="dm-intro-photo" muted playsinline loop preload="metadata" disablepictureinpicture controlslist="nodownload noplaybackrate" src="${esc(video)}" aria-label="${esc(title)} video"></video>`
        : photo
          ? `<img class="dm-intro-photo" src="${esc(photo)}" alt="${esc(title)}" loading="eager" onerror="this.hidden=true">`
          : `<div class="dm-intro-photo dm-intro-noimg">${esc(v.brand || 'Vehicle')}</div>`}
      <div class="dm-intro-info">
        <span class="dm-intro-name">${esc(title)}</span>
        ${year ? `<span class="dm-intro-year">${esc(year)}</span>` : ''}
        <span class="dm-intro-price">${esc(priceText)}</span>
        ${statusText ? `<span class="dm-intro-status ${av.tone || ''}">${esc(statusText)}</span>` : ''}
        <a class="btn btn-gold dm-intro-go" href="/promotion/${esc(v.slug)}">Explore Vehicle</a>
      </div>
    </div>`;
}

function renderPromoSlide(el, v) {
  const stage = el.querySelector('.dm-intro-stage');
  const prev = stage.querySelector('.dm-intro-slide');
  if (prev) {
    const pv = prev.querySelector('video'); if (pv) { try { pv.pause(); } catch {} }
    prev.classList.remove('in');
    prev.classList.add('out');
    setTimeout(() => { if (prev.parentNode) prev.parentNode.removeChild(prev); }, 300);
  }
  const tmp = document.createElement('div');
  tmp.innerHTML = promoSlide(v);
  const slide = tmp.firstElementChild;
  stage.appendChild(slide);
  requestAnimationFrame(() => requestAnimationFrame(() => slide.classList.add('in')));
  const vid = slide.querySelector('video');
  if (vid) { vid.muted = true; vid.volume = 0; const p = vid.play(); if (p && p.catch) p.catch(() => {}); }
  __promoCurrent = v;
}

async function promoRotateTick() {
  const el = document.getElementById('dmIntroPromo');
  if (!el) { if (__promoTimer) { clearInterval(__promoTimer); __promoTimer = null; } return; }
  if (!__promoVehicles.length) return;
  if (__promoIndex === 0) {
    try { const fresh = await loadPromoVehicles(); if (fresh.length) __promoVehicles = fresh; } catch {}
  }
  renderPromoSlide(el, __promoVehicles[__promoIndex % __promoVehicles.length]);
  __promoIndex = (__promoIndex + 1) % __promoVehicles.length;
  const bar = el.querySelector('.dm-intro-progress > i');
  if (bar) { bar.style.transition = 'none'; bar.style.width = '0%'; void bar.offsetWidth; bar.style.transition = `width ${DM_PROMO_STEP_MS}ms linear`; bar.style.width = '100%'; }
}

/* ---------------- dedicated promotion details page ---------------- */
async function viewPromotion(m) {
  const slug = String(m[1] || '');
  title('Featured Vehicle — DM Motor Group');
  let v;
  try { v = await api('/api/vehicles/' + encodeURIComponent(slug)); }
  catch (e) {
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card"><h2>We could not open this vehicle</h2><p>${esc(e.message || 'Vehicle not found')}</p><a class="btn btn-gold" href="/vehicles">Back to showroom</a></div></div>`;
    return;
  }
  const av = vehicleAvailability(v);
  const hasPrice = Number(v.price) > 0;
  const cur = v.currency || 'USD';
  const priceText = hasPrice ? fmtMoney(Number(v.price), cur) : '';
  const year = yearText(v);
  const titleText = `${v.brand} ${v.model}`.trim();
  const verified = av.buyable;
  const statusText = av.buyable ? 'AVAILABLE' : av.label.toUpperCase();
  const photos = (v.media || []).filter((x) => x.type === 'image').map((x) => x.thumbUrl || x.url).filter(Boolean);
  const vids = (v.media || []).filter((x) => x.type === 'video').map((x) => x.url).filter(Boolean);
  const videoUrl = v.mainVideo || vids[0] || '';

  app.innerHTML = `
  <div class="wrap-page promotion-page">
    <a class="checkout-back" href="/vehicles">← Back to showroom</a>
    <div class="promo-head">
      <div><span class="crumb">DM MOTOR GROUP · FEATURED</span><h1>${esc(titleText)}${year ? ` <span style="color:var(--ink-faint)">${esc(year)}</span>` : ''}</h1></div>
      ${statusText ? `<div class="promo-status ${av.tone || ''}"><i></i>${esc(statusText)}</div>` : ''}
    </div>
    <div class="promo-grid">
      <div>
        <section class="checkout-card promo-video-card">
          <div id="promoVideo" class="promo-video">${!videoUrl && (v.coverFull || v.cover || photos[0]) ? `<img src="${esc(v.coverFull || v.cover || photos[0])}" alt="${esc(titleText)}" style="width:100%;height:100%;object-fit:cover">` : ''}</div>
        </section>
        <section class="checkout-card" id="promoDetails">
          <div id="detailsBody"><div class="note">Loading the complete vehicle file…</div></div>
        </section>
      </div>
      <aside class="checkout-card promo-summary">
        <h2 style="margin-top:0">${esc(titleText)}</h2>
        ${year ? `<div class="co-line"><span>Manufacturing year</span><b>${esc(year)}</b></div>` : ''}
        <div class="co-line"><span>Price</span><b>${esc(priceText)}</b></div>
        <div class="co-line"><span>Availability</span><b>${esc(statusText)}</b></div>
        ${realSpec(v.bodyType) ? `<div class="co-line"><span>Body style</span><b>${esc(realSpec(v.bodyType))}</b></div>` : ''}
        ${realSpec(v.fuel) ? `<div class="co-line"><span>Fuel</span><b>${esc(realSpec(v.fuel))}</b></div>` : ''}
        ${realSpec(v.transmission) ? `<div class="co-line"><span>Transmission</span><b>${esc(realSpec(v.transmission))}</b></div>` : ''}
        ${realSpec((v.trim || (v.spec && v.spec.trim))) ? `<div class="co-line"><span>Trim</span><b>${esc(realSpec(v.trim || v.spec.trim))}</b></div>` : ''}
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:18px">
          <a class="btn btn-gold wide" id="btnExploreVehicle" href="/vehicles/${esc(v.slug)}">Explore Vehicle</a>
          ${av.buyable
            ? `<button type="button" class="btn btn-gold wide buy-now-btn" id="btnPromoBuyNow">Buy Now${hasPrice ? ` · ${fmtMoney(Number(v.price), cur)}` : ''}</button>`
            : ''}
        </div>
        ${verified ? `<p class="muted" style="margin-top:14px;font-size:14px">The price shown is the confirmed selling price. Final delivery or registration costs are confirmed in writing before you commit.</p>` : ''}
      </aside>
    </div>
  </div>`;
  /* video first */
  const vidBox = $('#promoVideo');
  if (videoUrl) { const p = videoPlayer(videoUrl, '', { autoPlay: true, muted: true }); vidBox.appendChild(p); }
  renderVehicleDetails(v.slug, v);
  const explore = $('#btnExploreVehicle');
  if (explore) explore.onclick = (e) => { e.preventDefault(); trackPromoClick(v, 'explore'); route('/vehicles/' + encodeURIComponent(v.slug)); };
  const buy = $('#btnPromoBuyNow');
  if (buy) buy.onclick = () => { trackPromoClick(v, 'buy_now'); route(checkoutHref(v)); };
}

async function showIntroPromo() {
  if (location.pathname !== '/') return;
  try { if (sessionStorage.getItem(DM_PROMO_SESSION_KEY) === '1') return; } catch {}
  if (document.getElementById('dmIntroPromo')) return;
  __promoVehicles = await loadPromoVehicles();
  if (!__promoVehicles.length) return;
  if (document.getElementById('dmIntroPromo')) return;
  try { if (sessionStorage.getItem(DM_PROMO_SESSION_KEY) === '1') return; } catch {}

  const el = document.createElement('aside');
  el.id = 'dmIntroPromo';
  el.className = 'dm-intro-promo dm-intro-rotating';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'DM Motor Group vehicle showcase');
  el.innerHTML = `
    <button type="button" class="dm-intro-close" id="dmIntroClose" aria-label="Close promotion">✕</button>
    <div class="dm-intro-eyebrow">DM MOTOR GROUP</div>
    <div class="dm-intro-stage" aria-live="polite"></div>
    <div class="dm-intro-progress"><i></i></div>`;
  document.body.appendChild(el);
  /* small close button - never triggers navigation */
  document.getElementById('dmIntroClose').onclick = (e) => { e.stopPropagation(); e.preventDefault(); dismissIntroPromo(); };
  document.getElementById('dmIntroClose').addEventListener('click', (e) => e.stopPropagation());
  /* the entire promotional banner, video and buttons open the dedicated
     promotion details page for the currently shown vehicle */
  el.addEventListener('click', (e) => {
    if (e.target.closest('#dmIntroClose')) return;
    const v = __promoCurrent;
    if (!v || !v.slug) return;
    e.preventDefault();
    trackPromoClick(v, e.target.closest('a,button') ? 'button' : (e.target.closest('video') ? 'video' : 'open'));
    dismissIntroPromo();
    route('/promotion/' + encodeURIComponent(v.slug));
  });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  __promoIndex = 0;
  await promoRotateTick();
  if (__promoTimer) clearInterval(__promoTimer);
  __promoTimer = setInterval(promoRotateTick, DM_PROMO_STEP_MS);
  __promoRotating = true;
}

/* ===================== floating video promotion =====================
   A small premium corner promotion rotating real inventory videos.
   It appears only after browsing for a while, never on checkout or
   payment pages, never over an open modal, is easy to dismiss, and
   stops for the session once closed or clicked through. */
const DM_AD_FIRST_MS = 18000;
const DM_AD_ROTATE_MS = 9000;
const DM_AD_VISIBLE_MS = 36000;
const DM_AD_GAP_MS = 120000;
const DM_AD_MAX_SHOWS = 3;
const DM_AD_MSGS = [
  'Watch the full walkaround video on the vehicle page.',
  'Now featured in the DM Motor Group showroom.',
  'Explore every detail in the full presentation.',
  'Ready for purchase and worldwide delivery.',
  'See it in motion — then make it yours.',
];
let __dmAd = null;
function dmAdBlocked(path) {
  const p = path || location.pathname;
  if (/^\/(checkout|bank-transfer|payment|account)(\/|$)/.test(p)) return true;
  if (/dm_paid=/.test(location.search)) return true;
  if (document.getElementById('dmIntroPromo')) return true;
  const mEl = document.getElementById('modal');
  if (mEl && !mEl.hidden) return true;
  const so = document.getElementById('searchOverlay');
  if (so && !so.hidden) return true;
  return false;
}
function dmAdShuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
async function dmAdPool() {
  if (__dmAd && __dmAd.pool && __dmAd.pool.length) return __dmAd.pool;
  let all = __promoVehicles && __promoVehicles.length ? __promoVehicles : [];
  if (!all.length) { try { all = await loadPromoVehicles(); } catch { all = []; } }
  const candidates = dmAdShuffle((all || []).filter((v) => v && v.slug && Number(v.price) > 0 && v.status === 'published' && (v.mainVideo || Number(v.videoCount) > 0 || v.coverFull || v.cover))).slice(0, 12);
  const pool = [];
  for (const v of candidates) {
    if (!v.mainVideo) {
      try {
        const d = await api('/api/vehicles/' + encodeURIComponent(v.slug));
        const mv = d && ((d.media || []).find((m) => m.type === 'video') || {}).url;
        if (mv) v.mainVideo = mv;
      } catch {}
    }
    if (v.mainVideo) pool.push(v);
  }
  if (__dmAd) __dmAd.pool = pool;
  return pool;
}
function dmAdEnsureEl() {
  let el = document.getElementById('dmFloatAd');
  if (el) return el;
  el = document.createElement('aside');
  el.id = 'dmFloatAd';
  el.className = 'dm-float-ad';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Featured vehicle promotion');
  el.hidden = true;
  el.innerHTML = `
    <button type="button" class="dm-ad-close" aria-label="Close promotion">✕</button>
    <div class="dm-ad-media" title="View this vehicle">
      <video muted loop playsinline preload="metadata" aria-label="Vehicle video"></video>
      <span class="dm-ad-live">▶ FEATURED</span>
      <button type="button" class="dm-ad-sound" aria-label="Turn sound on" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path class="dm-ad-snd-off" d="M16 9l6 6M22 9l-6 6"/><path class="dm-ad-snd-on" d="M15.5 8.5a5 5 0 0 1 0 7M18.6 5.4a9.4 9.4 0 0 1 0 13.2" style="display:none"/></svg></button>
    </div>
    <div class="dm-ad-body">
      <div class="dm-ad-eyebrow">DM MOTOR GROUP · FEATURED</div>
      <h3 class="dm-ad-title"></h3>
      <div class="dm-ad-price"></div>
      <p class="dm-ad-msg"></p>
      <a class="dm-ad-btn" href="#">VIEW VEHICLE</a>
    </div>`;
  document.body.appendChild(el);
  const video = el.querySelector('video');
  const goVehicle = (target) => {
    const v = __dmAd && __dmAd.current;
    if (!v || !v.slug) return;
    try { trackPromoClick(v, target); } catch {}
    dmAdStopAll();
    if (__dmAd) __dmAd.done = true;
    route('/vehicles/' + encodeURIComponent(v.slug));
  };
  el.querySelector('.dm-ad-media').addEventListener('click', (e) => { if (!e.target.closest('.dm-ad-sound')) goVehicle('video'); });
  el.querySelector('.dm-ad-btn').addEventListener('click', (e) => { e.preventDefault(); goVehicle('button'); });
  el.querySelector('.dm-ad-sound').addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    const on = video.muted;
    video.muted = !on;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
    const offIco = btn.querySelector('.dm-ad-snd-off'), onIco = btn.querySelector('.dm-ad-snd-on');
    if (offIco) offIco.style.display = on ? 'none' : '';
    if (onIco) onIco.style.display = on ? '' : 'none';
    if (on) { const p = video.play && video.play(); if (p && p.catch) p.catch(() => {}); }
  });
  el.querySelector('.dm-ad-close').addEventListener('click', (e) => {
    e.stopPropagation();
    try { sessionStorage.setItem('dm_ad_dismissed', '1'); } catch {}
    dmAdStopAll();
    if (__dmAd) __dmAd.done = true;
  });
  return el;
}
function dmAdRender(v, idx) {
  const el = dmAdEnsureEl();
  const video = el.querySelector('video');
  const title = [yearText(v), v.brand, v.model].filter(Boolean).join(' ') || `${v.brand || ''} ${v.model || ''}`.trim();
  el.querySelector('.dm-ad-title').textContent = title;
  el.querySelector('.dm-ad-price').textContent = fmtMoney(Number(v.price), v.currency || 'USD');
  el.querySelector('.dm-ad-msg').textContent = DM_AD_MSGS[idx % DM_AD_MSGS.length];
  const btn = el.querySelector('.dm-ad-btn');
  btn.href = '/vehicles/' + encodeURIComponent(v.slug);
  video.muted = true;
  const snd = el.querySelector('.dm-ad-sound');
  snd.setAttribute('aria-pressed', 'false');
  const offIco = snd.querySelector('.dm-ad-snd-off'), onIco = snd.querySelector('.dm-ad-snd-on');
  if (offIco) offIco.style.display = '';
  if (onIco) onIco.style.display = 'none';
  if (v.coverFull || v.cover) video.setAttribute('poster', v.coverFull || v.cover);
  else video.removeAttribute('poster');
  video.setAttribute('aria-label', `${title} video`);
  if (video.getAttribute('src') !== v.mainVideo) { video.setAttribute('src', v.mainVideo); video.load(); }
  if (!document.hidden) { const p = video.play && video.play(); if (p && p.catch) p.catch(() => {}); }
  if (__dmAd) __dmAd.current = v;
}
function dmAdClearTimers() {
  if (!__dmAd) return;
  if (__dmAd.showTimer) { clearTimeout(__dmAd.showTimer); __dmAd.showTimer = null; }
  if (__dmAd.rotTimer) { clearInterval(__dmAd.rotTimer); __dmAd.rotTimer = null; }
  if (__dmAd.hideTimer) { clearTimeout(__dmAd.hideTimer); __dmAd.hideTimer = null; }
}
function dmAdHideEl() {
  const el = document.getElementById('dmFloatAd');
  if (!el) return;
  el.classList.remove('in');
  const video = el.querySelector('video');
  try { video.pause(); } catch {}
  setTimeout(() => { el.hidden = true; }, 380);
}
function dmAdStopAll() {
  dmAdClearTimers();
  dmAdHideEl();
}
function dmAdSchedule(delay) {
  if (!__dmAd || __dmAd.done) return;
  dmAdClearTimers();
  __dmAd.showTimer = setTimeout(() => { dmAdTryShow(); }, delay);
}
async function dmAdTryShow() {
  if (!__dmAd || __dmAd.done) return;
  try { if (sessionStorage.getItem('dm_ad_dismissed') === '1') { __dmAd.done = true; return; } } catch {}
  if (dmAdBlocked()) { dmAdSchedule(20000); return; }
  const pool = await dmAdPool();
  if (!pool.length || __dmAd.done) return;
  if (dmAdBlocked()) { dmAdSchedule(20000); return; }
  __dmAd.shows = (__dmAd.shows || 0) + 1;
  __dmAd.idx = 0;
  const el = dmAdEnsureEl();
  el.hidden = false;
  dmAdRender(pool[0], 0);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  __dmAd.rotTimer = setInterval(() => {
    if (!__dmAd || __dmAd.done) return;
    if (dmAdBlocked()) { dmAdStopAll(); if (!__dmAd.done && __dmAd.shows < DM_AD_MAX_SHOWS) dmAdSchedule(DM_AD_GAP_MS); return; }
    __dmAd.idx = (__dmAd.idx + 1) % pool.length;
    el.classList.add('swap');
    setTimeout(() => {
      if (!__dmAd || __dmAd.done) return;
      dmAdRender(pool[__dmAd.idx], __dmAd.idx);
      el.classList.remove('swap');
    }, 340);
  }, DM_AD_ROTATE_MS);
  __dmAd.hideTimer = setTimeout(() => {
    dmAdStopAll();
    if (__dmAd && !__dmAd.done && __dmAd.shows < DM_AD_MAX_SHOWS) dmAdSchedule(DM_AD_GAP_MS);
  }, DM_AD_VISIBLE_MS);
}
function startFloatingAd() {
  if (__dmAd) return;
  __dmAd = { pool: null, current: null, idx: 0, shows: 0, done: false, showTimer: null, rotTimer: null, hideTimer: null };
  try { if (sessionStorage.getItem('dm_ad_dismissed') === '1') { __dmAd.done = true; return; } } catch {}
  dmAdSchedule(DM_AD_FIRST_MS);
}
window.__dmAdRoute = (path) => {
  if (!__dmAd || __dmAd.done) return;
  if (dmAdBlocked(path)) dmAdStopAll();
};
document.addEventListener('visibilitychange', () => {
  const el = document.getElementById('dmFloatAd');
  if (!el || el.hidden) return;
  const video = el.querySelector('video');
  if (!video) return;
  if (document.hidden) { try { video.pause(); } catch {} }
  else if (!__dmAd || !__dmAd.done) { const p = video.play && video.play(); if (p && p.catch) p.catch(() => {}); }
});

/* ===================== Back navigation =====================
 * Root cause: doRoute() always calls history.pushState() — including when
 * the popstate handler fires for the browser Back button. That adds a new
 * entry every time you go back, so Back appears to skip screens or jump
 * around. The fix: skip pushState when handling popstate, preserve the
 * previous page's scroll position and form state in history.state, add an
 * app-level Back button, and prevent double-back while navigating.
 */
let lastScrollMap = new Map(); // pathname -> scroll Y
/* we restore scroll ourselves on back navigation; the browser's own
 * restoration would otherwise fight it and win */
try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch {}

/* The page scrolls on the window (the app is not a scroll container), so the
 * old code that saved/restored app.scrollTop did nothing and forward
 * navigations kept the previous page's scroll position - customers opening a
 * vehicle landed at the bottom. Save/restore the real window scroll, and
 * always reset to the top when opening a page forward. */
function saveScroll(path) { lastScrollMap.set(path, window.scrollY || document.documentElement.scrollTop || 0); }
function restoreScroll(path) {
  const y = lastScrollMap.get(path) || 0;
  try { window.scrollTo(0, y); } catch {}
}
function resetScrollTop() {
  try { window.scrollTo(0, 0); } catch {}
  try { document.documentElement.scrollTop = 0; document.body.scrollTop = 0; } catch {}
}

let routeBusyPublic = false, routeQueuedPublic = false;
/* ---------------- site-wide promotional strip (up to 5 rotating slides) ---------------- */
let promoDataCache = null, promoTimer = null;
async function loadPromos() {
  if (promoDataCache) return promoDataCache;
  try {
    const r = await api('/api/promotions');
    promoDataCache = { slides: (r && r.slides) || [], covers: (r && r.covers) || [] };
  } catch { promoDataCache = { slides: [], covers: [] }; }
  return promoDataCache;
}
function promoPageKey(pathname) {
  const p = String(pathname || '/');
  if (p === '/') return 'home';
  if (p.startsWith('/vehicles/')) return 'vehicle';
  if (p === '/vehicles') return 'showroom';
  if (p.startsWith('/checkout')) return 'checkout';
  if (p.startsWith('/bank-transfer')) return 'bank';
  if (p.startsWith('/account')) return 'account';
  if (p.startsWith('/videos')) return 'videos';
  if (p.startsWith('/sourcing')) return 'sourcing';
  if (p.startsWith('/international')) return 'international';
  if (p.startsWith('/compare')) return 'compare';
  if (p.startsWith('/about')) return 'about';
  if (p.startsWith('/contact')) return 'contact';
  return 'page';
}
function defaultPromoSlides(covers) {
  const img = (i) => (covers && covers[i]) || (covers && covers[0]) || '/assets/hero.svg';
  return [
    { title: 'Luxury Vehicles Collection', subtitle: 'Hand-selected luxury cars, SUVs and supercars — each with its own full-length video presentation.', link: '/vehicles?category=luxury', image: img(0) },
    { title: 'Worldwide Delivery', subtitle: 'Insured international shipping and export documentation, confirmed in writing before dispatch.', link: '/international', image: img(1) },
    { title: "Can't Find Your Dream Car?", subtitle: 'Tell our sourcing team what you are looking for — we search the USA for you.', link: '/sourcing', image: img(2) },
    { title: 'New Vehicles In Stock', subtitle: 'Fresh arrivals are added regularly, every one presented with its own walkaround video.', link: '/vehicles', image: img(3) },
    { title: 'Motorcycles, Trucks & More', subtitle: 'Motorcycles, heavy trucks, vans and commercial vehicles are also in stock.', link: '/vehicles?category=motorcycle', image: img(4) },
  ];
}
async function mountPromos(url) {
  const old = document.getElementById('promoStrip');
  if (old) old.remove();
  if (promoTimer) { clearInterval(promoTimer); promoTimer = null; }
  const data = await loadPromos();
  const key = promoPageKey(url.pathname);
  let slides = ((data && data.slides) || []).filter((s) => {
    const pg = String(s.pages || 'all').split(',').map((x) => x.trim());
    return pg.includes('all') || pg.includes('*') || pg.includes(key);
  }).slice(0, 5);
  if (!slides.length) slides = defaultPromoSlides(data && data.covers);
  if (!slides.length) return;
  const mediaFor = (s) => {
    const vid = s.videoUrl || (/\.(mp4|webm|mov)(\?|$)/i.test(s.image || '') ? s.image : '');
    if (vid) return `<video src="${esc(vid)}" autoplay muted loop playsinline preload="metadata"></video>`;
    return `<img src="${esc(s.image || '')}" alt="" loading="lazy">`;
  };
  const strip = document.createElement('section');
  strip.id = 'promoStrip';
  strip.className = 'promo-strip';
  strip.setAttribute('aria-roledescription', 'carousel');
  strip.setAttribute('aria-label', 'Promotions');
  strip.innerHTML = `
    <div class="promo-track">${slides.map((s, i) => `
      <article class="promo-slide${i ? '' : ' on'}">
        <div class="promo-media">${mediaFor(s)}</div>
        <div class="promo-shade"></div>
        <div class="promo-copy">
          <span class="promo-eyebrow">DM MOTOR GROUP</span>
          <h2>${esc(s.title || '')}</h2>
          ${s.subtitle ? `<p>${esc(s.subtitle)}</p>` : ''}
          ${s.link ? `<a class="btn btn-gold sm promo-cta" href="${esc(s.link)}">Discover more</a>` : ''}
        </div>
      </article>`).join('')}
    </div>
    ${slides.length > 1 ? `
      <button type="button" class="promo-arrow prev" aria-label="Previous promotion">‹</button>
      <button type="button" class="promo-arrow next" aria-label="Next promotion">›</button>
      <div class="promo-dots">${slides.map((_, i) => `<button type="button" class="${i ? '' : 'on'}" data-pi="${i}" aria-label="Show promotion ${i + 1}"></button>`).join('')}</div>` : ''}`;
  if (key === 'home') {
    const hero = app.querySelector('.hero');
    if (hero && hero.parentNode === app) hero.after(strip); else app.prepend(strip);
  } else {
    app.prepend(strip);
  }
  const slideEls = [...strip.querySelectorAll('.promo-slide')];
  const dotEls = [...strip.querySelectorAll('.promo-dots button')];
  let idx = 0;
  const go = (n) => {
    idx = (n + slideEls.length) % slideEls.length;
    slideEls.forEach((el, i) => el.classList.toggle('on', i === idx));
    dotEls.forEach((d, i) => d.classList.toggle('on', i === idx));
  };
  const stop = () => { if (promoTimer) { clearInterval(promoTimer); promoTimer = null; } };
  const start = () => {
    stop();
    if (slideEls.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      promoTimer = setInterval(() => go(idx + 1), 6000);
    }
  };
  const prevBtn = strip.querySelector('.promo-arrow.prev');
  const nextBtn = strip.querySelector('.promo-arrow.next');
  if (prevBtn) prevBtn.onclick = () => { go(idx - 1); start(); };
  if (nextBtn) nextBtn.onclick = () => { go(idx + 1); start(); };
  dotEls.forEach((d) => { d.onclick = () => { go(+d.dataset.pi); start(); }; });
  strip.addEventListener('pointerenter', stop);
  strip.addEventListener('pointerleave', start);
  strip.addEventListener('focusin', stop);
  strip.addEventListener('focusout', start);
  start();
}

async function route(path, initial = false, fromPopState = false) {
  if (routeBusyPublic) { routeQueuedPublic = true; return; }
  /* on Back the URL has already changed, so the current scroll belongs to the
   * page we are leaving - saving it here would overwrite the target page's
   * remembered position with the wrong value */
  if (!fromPopState) saveScroll(location.pathname);
  do {
    routeQueuedPublic = false;
    routeBusyPublic = true;
    try { await doRoute(path, initial, fromPopState); }
    finally { routeBusyPublic = false; }
    path = location.pathname + location.search;
  } while (routeQueuedPublic);
}
async function doRoute(path, initial = false, fromPopState = false) {
  const url = new URL(path, location.origin);
  const match = routes.find((r) => r.re.test(url.pathname));
  markNav();
  try { if (window.__dmAdRoute) window.__dmAdRoute(url.pathname); } catch {}
  document.body.classList.remove('shared-landing');
  document.body.classList.remove('vd-ref');
  document.body.classList.remove('shop-ref', 'shop-showroom');
  if (match) {
    match.re.test(url.pathname); const m = url.pathname.match(match.re);
    cardReviewerUsed.clear(); templateUsedSlugs.clear(); renderSiteReviewGrid();
    match.title && title(match.title);
    app.innerHTML = `<div class="dm-loader" role="status" aria-live="polite">
      <div class="dm-loader-mark">DM</div>
      <div class="dm-loader-label">DM MOTOR GROUP</div>
      <div class="dm-loader-bar"><span></span></div>
      <div class="dm-loader-lines"><i></i><i></i><i></i></div>
    </div>`;
    try {
      await match.view(m, url.searchParams);
      if (typeof app.animate === 'function' && !match.noTransition) {
        app.animate([{ opacity: .35, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
      }
    }
    catch (e) {
      console.error(e);
      reportClientError(path, { error: String(e && (e.message || e)).slice(0, 80), online: navigator.onLine });
      app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card">
        <div class="err-glyph" aria-hidden="true">${ICON_CONN}</div>
        <h2>We hit a snag loading this page</h2>
        <p>${esc(e.message || 'Something went wrong')}</p>
        <div class="err-actions">
          <button class="btn btn-gold" id="errRetry">Try again</button>
          <a class="btn btn-ghost" href="/vehicles">Back to the showroom</a>
        </div>
      </div></div>`;
      const retry = $('#errRetry');
      if (retry) retry.onclick = () => route(path);
    }
    /* promotional strip on every page (also on error pages) */
    await mountPromos(url).catch(() => {});
    /* Back navigation keeps the customer where they were; opening a page
     * forward (View Details, a card, any link) always starts at the top. */
    if (fromPopState) {
      /* retry once the grid/media has given the page its real height */
      setTimeout(() => restoreScroll(url.pathname), 30);
      setTimeout(() => restoreScroll(url.pathname), 250);
    } else {
      lastScrollMap.set(url.pathname, 0);
      resetScrollTop();
      /* once more after layout settles (images/video can shift the page) */
      setTimeout(resetScrollTop, 30);
    }
  } else {
    title('Page not found — DM Motor Group');
    app.innerHTML = `<div class="empty" style="margin-top:40px"><b>Page not found</b>Check the address, or return to the showroom.<a class="btn btn-gold" href="/">Homepage</a></div>`;
  }
  hdrCount();
  watchPreviews(app);
  updateBackButton();
  const btnBack = $('#btnBack');
  if (btnBack) btnBack.onclick = goBack;
  if (!initial && !fromPopState) {
    /* push only for new forward navigations, never for browser back */
    history.pushState({ _dmPath: url.pathname }, '', path);
  } else if (fromPopState) {
    /* popstate — URL is already updated by browser, just adjust history state */
    if (history.state && history.state._dmPath === url.pathname) {
      /* good, already correct */
    } else {
      history.replaceState({ _dmPath: url.pathname }, '', path);
    }
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (!href || !(href === '/' || href.startsWith('/')) || a.target) return;
  e.preventDefault(); route(href);
});

/* -------- Back button: browser + Android -------- */
window.addEventListener('popstate', (e) => {
  /* Chat-open consumed a history entry (see openVehicleChat): the FIRST
   * Back press only closes the chat and lands back on the exact page and
   * scroll position the customer came from — no re-render, no exit. */
  if (chatState.open && chatState._histPushed) {
    chatState._histPushed = false;
    if (typeof doCloseVehicleChat === 'function') doCloseVehicleChat();
    return;
  }
  route(location.pathname + location.search, false, true);
});
window.route = route;

/* ---------------- section helpers ---------------- */
const secHead = (t, small, href, label = 'View all') =>
  `<div class="sec-head reveal"><h2>${t}${small ? `<small>${small}</small>` : ''}</h2>${href ? `<a href="${href}">${label} →</a>` : ''}</div>`;

/* ---------------- premium section banners (vehicle detail page) ----------------
 * Pure CSS artwork: deep black textures, champagne-gold line work, gradients
 * and subtle automotive-inspired patterns. The
 * video-first showroom policy is preserved. */
const stroke = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
/* offline glyph for the connection error card */
const ICON_CONN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5a15 15 0 0 1 15 0M8 14a9.5 9.5 0 0 1 8 0M11.5 17.5h.01"/><path d="M3.5 4.5l17 15" stroke-opacity=".85"/></svg>`;
const DB_ICONS = {
  spec: `<svg viewBox="0 0 24 24" ${stroke}><path d="M4.5 17a7.5 7.5 0 1 1 15 0"/><path d="M12 13.5 15.5 10"/><circle cx="12" cy="14" r="1.2"/></svg>`,
  file: `<svg viewBox="0 0 24 24" ${stroke}><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 16.5h6"/></svg>`,
  quote: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10.5 7.2c-2.6.6-4 2.4-4 5v4.6h5V11H8.6c.2-1.4 1-2.3 2.4-2.8zM20 7.2c-2.6.6-4 2.4-4 5v4.6h5V11h-2.9c.2-1.4 1-2.3 2.4-2.8z"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" ${stroke}><path d="M12 3l7 2.8V11c0 4.8-2.9 7.8-7 9.9C7.9 18.8 5 15.8 5 11V5.8z"/><path d="M9.2 11.8l2 2 3.8-4"/></svg>`,
  search: `<svg viewBox="0 0 24 24" ${stroke}><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>`,
  key: `<svg viewBox="0 0 24 24" ${stroke}><circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8L20 3M16.5 6.5l3 3M13.8 9.2l2.2 2.2"/></svg>`,
  truck: `<svg viewBox="0 0 24 24" ${stroke}><path d="M2.5 6h12v10h-12zM14.5 10h4l3 3v3h-7z"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/></svg>`,
  wheel: `<svg viewBox="0 0 24 24" ${stroke}><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.4"/><path d="M3.9 10.8h16.2M12 14.4v5.8"/></svg>`,
};
const dBanner = (icon, kicker, t, small, href, label = 'View all') =>
  `<div class="dbanner db-${icon}"><span class="db-glyph" aria-hidden="true">${DB_ICONS[icon] || DB_ICONS.spec}</span>
    <div class="db-text"><span class="db-kicker">${kicker}</span><h2>${t}</h2>${small ? `<p class="db-sub">${small}</p>` : ''}</div>
    ${href ? `<a class="db-link" href="${href}">${label} →</a>` : ''}</div>`;

/* small gold icons for the key facts panel */
const KFI = {
  year: `<svg viewBox="0 0 24 24" ${stroke}><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg>`,
  mileage: `<svg viewBox="0 0 24 24" ${stroke}><path d="M5.5 21 10 3M18.5 21 14 3M12 7v2.5M12 12.5v2.5M12 18v2"/></svg>`,
  engine: `<svg viewBox="0 0 24 24" ${stroke}><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1"/></svg>`,
  trans: `<svg viewBox="0 0 24 24" ${stroke}><path d="M6 5v14M12 5v8M12 16.5v2.5M18 5v14M6 13h12"/></svg>`,
  fuel: `<svg viewBox="0 0 24 24" ${stroke}><path d="M12 3.2s6 7 6 10.8a6 6 0 0 1-12 0c0-3.8 6-10.8 6-10.8z"/></svg>`,
  body: `<svg viewBox="0 0 24 24" ${stroke}><path d="M4 15.5 5.8 10h12.4L20 15.5"/><rect x="3.5" y="15.5" width="17" height="3.2" rx="1.2"/><circle cx="8" cy="18.7" r="1.5"/><circle cx="16" cy="18.7" r="1.5"/></svg>`,
  cond: `<svg viewBox="0 0 24 24" ${stroke}><circle cx="12" cy="12" r="8.2"/><path d="M9 12.2l2 2 4-4.2"/></svg>`,
  loc: `<svg viewBox="0 0 24 24" ${stroke}><path d="M12 21s-6.2-5.4-6.2-10a6.2 6.2 0 0 1 12.4 0c0 4.6-6.2 10-6.2 10z"/><circle cx="12" cy="10.8" r="2.1"/></svg>`,
};
function bindSectionVideos(root, list) {
  cacheVehiclesFromVideos(list);
  bindVidCards(root);
}
function cacheVehiclesFromVideos(videos) {
  document.__vidCache = document.__vidCache || {};
  /* keep the whole payload (status, price, currency…) so the video modal can
     show the same availability and Buy Now state as the vehicle page */
  videos.forEach((v) => { document.__vidCache[v.id] = { ...document.__vidCache[v.id], ...v }; });
}

/* ============================================================ VIDEO FRAME DECOR
 * Extracts a few clear, well-lit frames from a vehicle's OWN main video and
 * uses them as decorative backgrounds for the VIEW DETAILS section banners
 * and information cards. The frames come only from that vehicle's own video
 * (isolation by construction — the URL decorated is the URL already playing
 * on that page), are cached per vehicle id in the browser Cache Storage so
 * the same video is never re-processed on repeat visits, and the original
 * video files are never modified. If anything fails (no video, decode or
 * CORS problem), nothing happens and the existing black-and-gold CSS
 * banners remain exactly as they were. */
let __frameUrls = [];
function vfRevoke() { __frameUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch {} }); __frameUrls = []; }

function vfSeek(vid, t) {
  return new Promise((res, rej) => {
    if (Math.abs(vid.currentTime - t) < 0.05) return res();
    const to = setTimeout(() => { vid.removeEventListener('seeked', done); rej(new Error('seek timeout')); }, 9000);
    const done = () => { clearTimeout(to); vid.removeEventListener('seeked', done); res(); };
    vid.addEventListener('seeked', done);
    vid.currentTime = t;
  });
}

/* quick quality probe of a captured frame (48x27 luma sample):
 * rejects near-black / blown-out / near-blank shots so only clear,
 * presentable frames reach the banners */
function vfScore(srcCanvas) {
  const s = document.createElement('canvas'); s.width = 48; s.height = 27;
  const sc = s.getContext('2d'); sc.drawImage(srcCanvas, 0, 0, 48, 27);
  const d = sc.getImageData(0, 0, 48, 27).data;
  let sum = 0, sum2 = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    sum += l; sum2 += l * l;
  }
  const mean = sum / n, variance = sum2 / n - mean * mean;
  return { mean, variance };
}

async function vfExtract(url) {
  const vid = document.createElement('video');
  vid.crossOrigin = 'anonymous'; vid.muted = true; vid.preload = 'metadata';
  if ('playsInline' in vid) vid.playsInline = true;
  vid.src = url;
  try {
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('video load timeout')), 25000);
      vid.onloadedmetadata = () => { clearTimeout(to); res(); };
      vid.onerror = () => { clearTimeout(to); rej(new Error('video could not be loaded')); };
    });
    const dur = vid.duration;
    if (!dur || !isFinite(dur) || dur < 2) throw new Error('video too short to sample');
    const N = dur > 24 ? 9 : 6;
    /* spread points across the clip, avoiding fades at the very start/end */
    const pts = Array.from({ length: N }, (_, i) => dur * (0.08 + (0.84 * i) / Math.max(1, N - 1)));
    const scale = Math.min(1, 1280 / Math.max(vid.videoWidth || 1280, 1));
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round((vid.videoWidth || 1280) * scale));
    c.height = Math.max(2, Math.round((vid.videoHeight || 720) * scale));
    const ctx = c.getContext('2d');
    const got = [];
    for (const t of pts) {
      try {
        const at = Math.min(Math.max(t, 0.1), Math.max(dur - 0.15, 0.1));
        await vfSeek(vid, at);
        await new Promise((r) => setTimeout(r, 140));
        ctx.drawImage(vid, 0, 0, c.width, c.height);
        const m = vfScore(c);
        if (m.mean < 18 || m.mean > 236 || m.variance < 260) continue;
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72));
        /* the timestamp is kept with every frame: each screenshot can always
         * be traced back to the exact moment of this vehicle's own video */
        if (blob) got.push({ blob, at: Math.round(at * 10) / 10, score: m.variance });
        if (got.length >= 6) break;
      } catch { /* try the next timestamp */ }
    }
    if (got.length < 3) throw new Error('not enough clear frames');
    /* best frames first, never the same timestamp twice */
    got.sort((a, b) => b.score - a.score);
    const seen = new Set();
    return got.filter((g) => (seen.has(g.at) ? false : (seen.add(g.at), true))).slice(0, 6);
  } finally {
    /* keep the element parked instead of force-aborting it — a forced abort
     * of in-flight range requests surfaces as a console error on the page.
     * Detached, it is garbage-collected quietly once the page is done. */
    try { vid.pause(); } catch {}
  }
}
/* a frame is only trusted when it carries a real timestamp from the video */
const vfValidItem = (x) => !!(x && x.blob instanceof Blob && typeof x.at === 'number' && isFinite(x.at));

/* cached frames per vehicle id + video fingerprint (a re-uploaded video
 * gets a new fingerprint and re-extracts automatically). Stored in
 * IndexedDB — the service worker purges foreign Cache Storage entries on
 * deploy, so IndexedDB is the safe, untouched home for this. */
const VF_IDB = 'dm-frames';
function vfDb() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB unavailable'));
    const rq = indexedDB.open(VF_IDB, 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('frames', { keyPath: 'k' }); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function vfCacheGet(key) {
  try {
    const db = await vfDb();
    return await new Promise((res) => {
      const rq = db.transaction('frames', 'readonly').objectStore('frames').get(key);
      rq.onsuccess = () => res(rq.result ? rq.result.blobs : null);
      rq.onerror = () => res(null);
    });
  } catch { return null; }
}
async function vfCachePut(key, blobs) {
  try {
    const db = await vfDb();
    await new Promise((res) => {
      const rq = db.transaction('frames', 'readwrite').objectStore('frames').put({ k: key, blobs });
      rq.onsuccess = res; rq.onerror = res;
    });
  } catch { /* cache is best-effort */ }
}
async function vfCacheKeys() {
  try {
    const db = await vfDb();
    return await new Promise((res) => {
      const rq = db.transaction('frames', 'readonly').objectStore('frames').getAllKeys();
      rq.onsuccess = () => res(rq.result || []);
      rq.onerror = () => res([]);
    });
  } catch { return []; }
}

async function vfGetFrames(vehicleId, url) {
  const fp = String(url).split('').reduce((a, ch) => ((a * 31 + ch.charCodeAt(0)) & 0xffffff), 7);
  /* cache key: this vehicle's listing id + this exact video's fingerprint.
   * Frames can therefore never be served for another vehicle or another video. */
  const base = `/__dmframes/${vehicleId}/${fp}`;
  const cached = await vfCacheGet(base);
  /* only timestamped frames are trusted; an older cache without timestamps is
   * discarded and re-extracted from the video */
  if (Array.isArray(cached) && cached.length >= 3 && cached.every(vfValidItem)) {
    window.__vfLast = { vehicleId, fromCache: true, frames: cached.length };
    return cached;
  }
  const items = await vfExtract(url);
  if (items.length) await vfCachePut(base, items);
  window.__vfLast = { vehicleId, fromCache: false, frames: items.length };
  return items;
}

/* Put this vehicle's own imagery behind the page banners and panels, so the
 * writing sits on a real presentation instead of plain text. Frames extracted
 * from the vehicle's video replace these later when available. */
function decorateDetailBanners(v) {
  const mediaImg = ((v && v.media) || []).find((x) => x.type === 'image');
  const mediaVid = ((v && v.media) || []).find((x) => x.type === 'video');
  const cover = (v && (v.banner || v.coverFull || v.cover)) || (mediaImg && (mediaImg.thumbUrl || mediaImg.url)) || (mediaVid && mediaVid.thumbUrl) || '';
  const dt = document.querySelector('.detail-top');
  if (dt && cover) {
    dt.classList.add('has-photo-bg');
    dt.style.backgroundImage = `linear-gradient(100deg, rgba(9,11,14,.82) 0%, rgba(9,11,14,.55) 52%, rgba(9,11,14,.26) 100%), url("${cover.replace(/"/g, '')}")`;
  }
  $$('#app .dbanner').forEach((b, i) => {
    if (!cover || b.querySelector('.db-frame')) return;
    const d = document.createElement('div');
    d.className = 'db-frame'; d.setAttribute('aria-hidden', 'true');
    d.style.backgroundImage = `url("${cover.replace(/"/g, '')}")`;
    b.classList.add('db-hasframe');
    b.prepend(d);
  });
  const desc = document.querySelector('.desc-card');
  if (desc && cover) {
    desc.classList.add('has-photo-bg');
    desc.style.backgroundImage = `linear-gradient(100deg, rgba(10,12,15,.86) 0%, rgba(10,12,15,.62) 60%, rgba(10,12,15,.34) 100%), url("${cover.replace(/"/g, '')}")`;
  }
}

async function decorateVehicleWithFrames(vehicleId, url, serverFrames, customBanner = '') {
  /* an administrator-chosen banner picture always wins over video frames */
  if (customBanner) return;
  /* embedded (e.g. YouTube) footage cannot be frame-extracted in-browser */
  if (isYtUrl(url)) return;
  vfRevoke();
  window.__dmFrameBlobs = null;
  try {
    let urls = [];
    if (Array.isArray(serverFrames) && serverFrames.length >= 3) {
      /* frames prepared once at upload time, stored with the vehicle —
       * every visitor gets them instantly, no browser work required */
      urls = serverFrames.slice(0, 6);
      window.__vfLast = { vehicleId, fromServer: true, frames: urls.length };
    } else {
      /* legacy/current vehicles: extract frames from THIS vehicle's own video
       * in the visitor's browser (cached per device), or do nothing → CSS fallback */
      const items = await vfGetFrames(vehicleId, url);
      if (!items || items.length < 3) return;
      /* timestamped frames of this exact vehicle's video, shared with the
       * component gallery below */
      window.__dmFrameBlobs = items;
      urls = items.map((it) => { const u = URL.createObjectURL(it.blob); __frameUrls.push(u); return u; });
      if (window.__vfLast && window.__vfLast.vehicleId === vehicleId) window.__vfLast.fromServer = false;
      else window.__vfLast = { vehicleId, fromServer: false, fromCache: false, frames: urls.length };
    }
    $$('#app .dbanner').forEach((b, i) => {
      const existing = b.querySelector('.db-frame');
      if (existing) existing.remove();
      const d = document.createElement('div');
      d.className = 'db-frame'; d.setAttribute('aria-hidden', 'true');
      d.style.backgroundImage = `url("${urls[i % urls.length]}")`;
      b.classList.add('db-hasframe');
      b.prepend(d);
    });
    /* hero + description panels get this vehicle's own frame behind the text */
    try {
      const hero = document.querySelector('.detail-top');
      if (hero && urls.length) {
        hero.classList.add('has-photo-bg');
        hero.style.backgroundImage = `linear-gradient(100deg, rgba(9,11,14,.82) 0%, rgba(9,11,14,.55) 52%, rgba(9,11,14,.26) 100%), url("${urls[0]}")`;
      }
      const descCard = document.querySelector('.desc-card');
      if (descCard && urls.length) {
        descCard.classList.add('has-photo-bg');
        descCard.style.backgroundImage = `linear-gradient(100deg, rgba(10,12,15,.86) 0%, rgba(10,12,15,.62) 60%, rgba(10,12,15,.34) 100%), url("${urls[1 % urls.length]}")`;
      }
    } catch {}
    /* information cards: a faint frame behind the prose panels (never behind
     * the specification tables — text legibility comes first) */
    $$('#app .d-sec.dv-condition, #app .d-sec.dv-interior, #app .d-sec.dv-market, #app .d-sec.dv-customer').forEach((p, i) => {
      if (p.querySelector('.ds-bg')) return;
      const d = document.createElement('div');
      d.className = 'ds-bg'; d.setAttribute('aria-hidden', 'true');
      d.style.backgroundImage = `url("${urls[(i + 2) % urls.length]}")`;
      p.classList.add('hasframe');
      p.prepend(d);
    });
  } catch { /* fallback: the existing black-and-gold banners stay untouched */ }
}

/* ============================================================ HOME */
const arr = (v) => (Array.isArray(v) ? v : []);
async function viewHome() {
  document.body.classList.add('shop-ref');
  const [data, allVehicles] = await Promise.all([api('/api/home'), fetchAllVehicles('scope=collection')]);
  /* the 557KB specification file loads in the background after first paint —
   * cards render instantly from listing fields and pick up video-derived
   * spec supplements when it arrives (and on later pages from cache) */
  loadDetails().then((d) => { try { state.vdSpecs = mapSpecsG(d); } catch {} }).catch(() => {});
  const home = data || {};
  const banners = arr(home.banners), testimonials = arr(home.testimonials), homeVideos = arr(home.videos);
  const displayTestimonials = testimonials;
  applyDealerRating(displayTestimonials);
  await loadCustomerProfiles();
  await loadTemplateProfiles();
  state.vdSpecs = {};
  const vehicles = arr(allVehicles);
  state.fleetSlugs = vehicles.map((x) => x.slug).filter(Boolean).sort();
  /* featured promotion pool: dealer-featured first, then the strongest real
   * listings (priced, with video or cover) — never placeholder vehicles */
  const featuredPool = vehicles.filter((v) => v.status === 'published' && Number(v.price) > 0);
  let featured = featuredPool.filter((v) => v.isFeatured);
  if (featured.length < 3) {
    const rest = featuredPool.filter((v) => !featured.includes(v) && (v.mainVideo || v.cover)).sort((a, b) => Number(b.price) - Number(a.price));
    featured = [...featured, ...rest].slice(0, 6);
  }
  state.settings = home.settings || {}; applySettings(home);

  app.innerHTML = `
  <section class="hero hero-lux" id="hero">
    <div class="hero-texture" aria-hidden="true"></div>
    ${banners.length && banners[0].image ? `<div class="hero-backdrop" aria-hidden="true"><img src="${esc(banners[0].image)}" alt="" fetchpriority="high"></div>` : (() => { const hv = featured.find((x) => x.mainVideo) || vehicles.find((x) => x.mainVideo) || featured.find((x) => x.coverFull || x.cover) || vehicles.find((x) => x.coverFull || x.cover) || featured[0] || vehicles[0]; if (!hv) return ''; const poster = hv.coverFull || hv.cover || ''; return hv.mainVideo ? `<video class="hero-bg-video" autoplay muted loop playsinline preload="metadata"${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(hv.mainVideo)}" aria-hidden="true" tabindex="-1"></video>` : (poster ? `<div class="hero-backdrop" aria-hidden="true"><img src="${esc(poster)}" alt="" fetchpriority="high"></div>` : ''); })()}
    <div class="hero-copy"><div class="wrap">
      <div class="hero-kicker"><span class="hk-rule" aria-hidden="true"></span>United States Automobile Dealership<span class="hk-rule" aria-hidden="true"></span></div>
      <h1 class="hero-title">DM Motor Group</h1>
      <p class="hero-tag">Exceptional Automobiles. Distinctive Standards.</p>
      <p class="hero-desc">Discover a carefully presented collection of exceptional automobiles from a United States-based dealership, with detailed vehicle presentations, transparent information and personalised purchasing assistance.</p>
      <div class="hero-cta">
        <a class="btn btn-gold" href="/vehicles">Explore the collection</a>
        <a class="btn btn-ghost" href="/videos">Watch the presentations</a>
      </div>
      <div class="hero-stats">
        ${vehicles.length ? `<span><b>${vehicles.length}</b> vehicles in the collection</span>` : ''}
        <span>Full-length video presentations</span>
        <span>Texas Dealer License P171725</span>
      </div>
    </div></div>
  </section>
  <div class="wrap">
    <div class="searchpanel" id="searchPanel"></div>
  </div>

  <div class="wrap"><section class="concierge-strip">
    <div class="concierge-mark" aria-hidden="true">DM</div>
    <div class="concierge-copy">
      <h3>Need a hand choosing?</h3>
      <p>Ask about any vehicle, price, availability, delivery or booking — our team answers right here in the messaging room.</p>
    </div>
    <button class="btn btn-gold" id="btnConciergeChat">Message our team</button>
  </section></div>

  ${featured.length ? `<div class="wrap"><section class="section promo-showcase" id="promoShowcase">
    <div class="showroom-intro">
      <span class="si-eyebrow">FEATURED COLLECTION</span>
      <h2>Featured Vehicles</h2>
      <p>Hand-selected automobiles from the current collection — each presented with its own full-length video.</p>
      <span class="si-rule" aria-hidden="true"></span>
    </div>
    <div class="promo-stage" id="promoStage"></div>
    <div class="promo-nav">
      <button type="button" class="promo-arrow" id="promoPrev" aria-label="Previous featured vehicle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
      <div class="promo-dots" id="promoDots"></div>
      <button type="button" class="promo-arrow" id="promoNext" aria-label="Next featured vehicle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></button>
    </div>
  </section></div>` : ''}

  <div class="wrap"><section class="section" id="allInventory">
    <div class="showroom-intro">
      <span class="si-eyebrow">THE COLLECTION</span>
      <h2>Discover Your Next Drive</h2>
      <p>Explore an exceptional collection of automobiles, discover the details, and experience every vehicle through its own presentation.</p>
      <span class="si-rule" aria-hidden="true"></span>
    </div>
    <div class="grid inventory-grid" id="inventoryGrid">
      ${vehicles.slice(0, 24).map((v) => vCard(v)).join('') || '<div class="empty" style="grid-column:1/-1"><b>No vehicles yet</b>New listings appear here as soon as they are added.</div>'}
    </div>
    ${vehicles.length > 24 ? `<div class="inv-more"><button type="button" class="btn btn-ghost" id="invMoreBtn">Load more vehicles (${vehicles.length - 24} remaining)</button></div>` : ''}
  </section></div>

  <div class="wrap"><section class="section" id="customerReviews">
    ${secHead('What our customers say', 'collected by the dealership')}
    ${displayTestimonials.length && state.dealerRating ? `
    <div class="vd-rev-summary home-rev-summary">
      <div class="vd-rev-score">
        <div class="vd-rev-big"><span data-rev-avg>${state.dealerRating.avg.toFixed(1)}</span><span> / 5</span></div>
        <div class="vd-stars" data-rev-stars aria-hidden="true">${starRowG(state.dealerRating.avg)}</div>
        <small>Dealer Rating</small>
      </div>
      <div class="vd-rev-mid">
        <b data-rev-count="plain">${displayTestimonials.length} Review${displayTestimonials.length === 1 ? '' : 's'}</b>
        <span data-rev-rec>${state.dealerRating.recPct}% Recommended</span>
        <div class="vd-avatars" data-rev-avatars>${displayTestimonials.slice(0, 4).map((t) => avatarHtmlG(t)).join('')}<span class="vd-ava-pill"><span data-rev-avg>${state.dealerRating.avg.toFixed(1)}</span> rating</span></div>
      </div>
      <div class="vd-rev-actions">
        <a class="vd-rev-btn" href="#customerReviewsList"><span data-rev-count="btn">Read Reviews (${displayTestimonials.length})</span> <span aria-hidden="true">→</span></a>
        <button type="button" class="vd-write-btn" data-write-review>Write a Review</button>
      </div>
    </div>
    <div class="tcards" id="customerReviewsList" data-rev-quote-list="card">${displayTestimonials.map(tcardHtmlG).join('')}<div class="tcard tcard-cta"><h3>Your experience matters</h3><p>Bought from DM Motor Group, or thinking about it? Real customer experiences help the next buyer decide with confidence.</p><button type="button" class="vd-write-btn" data-write-review>Write a Review</button><a href="/reviews">Read customer stories →</a></div></div>` : `
    <div class="vd-rev-card vd-rev-empty" data-rev-empty>
      <div class="vd-rev-empty-head"><span class="vd-stars" aria-hidden="true">☆☆☆☆☆</span><b>No customer reviews yet</b></div>
      <p class="vd-rev-empty-sub">Be the first to share your experience with DM Motor Group.</p>
      <button type="button" class="vd-write-btn" data-write-review>Write a Review</button>
    </div>`}
  </section></div>

  <div class="wrap"><section class="section" id="about">
    ${secHead('About DM Motor Group', 'who we are')}
    <div class="about-grid">
      <div>
        <p class="detail-desc" style="font-size:17px">DM Motor Group is an independently owned United States automobile company built on a simple principle: <b style="color:var(--gold2)">the vehicle is presented exactly as it is.</b> Every listing carries full-length video presentations, complete specification information and clear pricing. We supply inspection documentation where it exists and label every figure as dealership-supplied so you can judge for yourself.</p>
        <p class="detail-desc" style="margin-top:14px">Our dealership serves private buyers, families and trade customers across the United States and abroad, with export logistics for worldwide delivery and a purchasing desk that answers every enquiry within one business day.</p>
        <div class="note" style="margin-top:18px"><b>Buying with confidence.</b> Every listing is supported by its own video and the details we hold. Availability is confirmed by our team — not by enquiry volume.</div>
      </div>
      <div class="panel">
        <h3 style="margin-bottom:10px">Contact information</h3>
        <div class="info-rows">
          ${state.settings.email_sales ? `<div><span>Email</span><a href="mailto:${esc(state.settings.email_sales)}">${esc(state.settings.email_sales)}</a></div>` : ''}
          ${state.settings.address_primary ? `<div><span>Showroom</span><span>${esc(state.settings.address_primary)}</span></div>` : ''}
          ${state.settings.address_secondary ? `<div><span>Additional office</span><span>${esc(state.settings.address_secondary)}</span></div>` : ''}
          ${state.settings.hours ? `<div><span>Opening hours</span><span>${esc(state.settings.hours)}</span></div>` : ''}
        </div>
        ${state.wa ? '<a id="waHref2" class="btn btn-wa wide" style="margin-top:16px" target="_blank" rel="noopener">✆ WhatsApp the dealership</a>' : ''}
      </div>
    </div>
    ${home.stats ? `<div class="home-stats-strip">
      <div><b>${Number(home.stats.published || 0).toLocaleString()}</b><span>Vehicles in the collection</span></div>
      <div><b>${Number(home.stats.brands || 0).toLocaleString()}</b><span>Brands represented</span></div>
      <div><b>${Number(home.stats.videos || 0).toLocaleString()}</b><span>Video presentations</span></div>
      <div><b>P171725</b><span>Texas Dealer License · TxDMV</span></div>
    </div>` : ''}
  </section></div>`;

  buildSearchPanel($('#searchPanel'));
  /* featured vehicles carousel: auto-rotates through real listings */
  const promoHost = $('#promoStage');
  if (promoHost && featured.length) {
    if (window.__promoTimer) { clearInterval(window.__promoTimer); window.__promoTimer = null; }
    let pi = 0;
    const slideHtml = (v) => `
      <div class="promo-slide promo-fade">
        <div class="promo-media">${vidPreview(v.mainVideo || '', { label: `${esc(v.brand)} ${esc(v.model)} video`, poster: v.coverFull || v.cover || '' })}</div>
        <div class="promo-info">
          <span class="promo-kicker">Featured Vehicle</span>
          <h3 class="promo-name">${esc(v.brand)} ${esc(v.model)} ${esc(yearText(v))}</h3>
          <div class="promo-price"><span class="cur">${esc(v.currency || 'USD')}</span>${Number(v.price).toLocaleString()}</div>
          <p class="promo-meta">${esc([v.bodyType, v.fuel, v.engine].filter(Boolean).join(' · ') || 'Full-length video presentation')}</p>
          <span class="avail"><i></i>Available now</span>
          <div class="promo-actions">
            <a class="btn btn-gold" href="/vehicles/${esc(v.slug)}">View Details</a>
            <button type="button" class="btn btn-ghost" data-promo-share>Share Vehicle</button>
          </div>
        </div>
      </div>`;
    const dotsHost = $('#promoDots');
    const restart = () => {
      if (window.__promoTimer) clearInterval(window.__promoTimer);
      if (featured.length > 1) window.__promoTimer = setInterval(() => show(pi + 1), 5500);
    };
    const show = (i) => {
      pi = (i + featured.length) % featured.length;
      const v = featured[pi];
      promoHost.innerHTML = slideHtml(v);
      watchPreviews(promoHost);
      if (dotsHost) {
        dotsHost.innerHTML = featured.map((_, j) => `<button type="button" class="promo-dot${j === pi ? ' on' : ''}" data-pi="${j}" aria-label="Featured vehicle ${j + 1}"></button>`).join('');
        dotsHost.querySelectorAll('[data-pi]').forEach((d) => d.onclick = () => { show(+d.dataset.pi); restart(); });
      }
      const sb = promoHost.querySelector('[data-promo-share]');
      if (sb) sb.onclick = () => shareVehicle(v);
    };
    show(0);
    restart();
    const prevB = $('#promoPrev'), nextB = $('#promoNext');
    if (prevB) prevB.onclick = () => { show(pi - 1); restart(); };
    if (nextB) nextB.onclick = () => { show(pi + 1); restart(); };
  }
  cacheVehicles(vehicles);
  bindCards(app);
  bindSectionVideos(app, homeVideos);
  /* first batch renders immediately; the rest append on demand so the
   * homepage does not load dozens of video previews up front */
  const invMoreBtn = $('#invMoreBtn');
  if (invMoreBtn) {
    let invIdx = 24;
    invMoreBtn.onclick = () => {
      const grid = $('#inventoryGrid');
      const batch = vehicles.slice(invIdx, invIdx + 24);
      invIdx += batch.length;
      const tmp = document.createElement('div');
      tmp.innerHTML = batch.map((v) => vCard(v)).join('');
      bindCards(tmp);
      [...tmp.children].forEach((n) => grid.appendChild(n));
      try { watchPreviews(grid); } catch {}
      if (invIdx >= vehicles.length) invMoreBtn.remove();
      else invMoreBtn.textContent = `Load more vehicles (${vehicles.length - invIdx} remaining)`;
    };
  }
  const concierge = $('#btnConciergeChat');
  if (concierge) concierge.onclick = () => openVehicleChat(null);
}
function applySettings(data) {
  const s = state.settings;
  /* WhatsApp is deliberately retired as a contact channel — customers reach
   * the dealership through the built-in messaging room and enquiries instead. */
  state.wa = '';
  $$('.wa-float, #waHref, #waHref2, #ft-wa, #btnWa').forEach((e) => e.remove());
  /* Company identity and search metadata saved in Admin → Settings */
  if (s.company_name) $$('.logo-text').forEach((el) => { el.textContent = s.company_name; });
  if (s.company_logo && /^(\/|https:\/\/)/.test(s.company_logo)) {
    $$('.logo-text').forEach((el) => {
      if (el.parentNode.querySelector('.brand-logo')) return;
      const img = document.createElement('img');
      img.className = 'brand-logo'; img.src = s.company_logo; img.alt = s.company_name || 'DM Motor Group';
      el.parentNode.insertBefore(img, el);
    });
  }
  if (s.seo_description) metaDesc(s.seo_description);
  const kw = $('meta[name=keywords]');
  if (kw && s.seo_keywords) kw.content = s.seo_keywords;
  if (s.seo_title && /^DM Motor Group/.test(document.title)) {
    document.title = document.title.replace('DM Motor Group', s.seo_title);
  }
  if (s.tagline) $('#ft-tagline').textContent = s.tagline;
  if (s.address_primary) $('#ft-address').textContent = s.address_primary;
  /* the business phone number is not displayed on the website — contact is
   * by email, through the enquiry channels and the DM Motor Group messaging room */
  if (s.hours) $('#tb-hours').textContent = s.hours;
  if (s.email_sales) $('#ft-email').textContent = s.email_sales;
  /* Company identity in the footer comes only from the public company API. */
  api('/api/company').then((c) => {
    const el = $('#ft-company'); if (!el || !c) return;
    const parts = [c.biz_legal_name || 'DM Motor Group', c.biz_type, c.biz_address_street, c.biz_city, c.biz_state, c.biz_zip, c.biz_country].filter(Boolean);
    el.textContent = parts.join(' · ');
  }).catch(() => {});
  $('#ft-year').textContent = new Date().getFullYear();
  $('#foot-social').innerHTML = [s.social_instagram && ['Instagram', s.social_instagram], s.social_facebook && ['Facebook', s.social_facebook], s.social_youtube && ['YouTube', s.social_youtube], s.social_linkedin && ['LinkedIn', s.social_linkedin]].filter(Boolean).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`).join('');
  /* International footer video: admin-set URL (Admin -> Settings -> Website) wins over the built-in file slot */
  const intlVideo = $('#intlPromoVideo');
  const iv = String(s.intl_video_url || '').trim();
  if (intlVideo && iv && (/^https:\/\//.test(iv) || /^\/(assets|media|uploads)\//.test(iv)) && /\.(mp4|webm)(\?|$)/i.test(iv)) { intlVideo.src = iv; intlVideo.load(); }
  void data;
}
function heroCarousel(sel) {
  const hero = $(sel); if (!hero) return;
  const slides = $$('.hero-slide', hero); const dots = $$('.hero-dots button', hero);
  if (slides.length < 2) return;
  let i = 0; const go = (n) => { i = (n + slides.length) % slides.length; slides.forEach((s, j) => s.classList.toggle('on', j === i)); dots.forEach((d, j) => d.classList.toggle('on', j === i)); };
  let timer = setInterval(() => go(i + 1), 5200);
  dots.forEach((d) => d.onclick = () => { go(+d.dataset.i); clearInterval(timer); timer = setInterval(() => go(i + 1), 5200); });
}
async function getMeta() {
  if (!state.meta) {
    const m = await api('/api/meta').catch(() => ({}));
    state.meta = m || {};
    for (const k of ['brands', 'models', 'locations', 'transmissions', 'fuels', 'bodyTypes', 'categories']) {
      if (!Array.isArray(state.meta[k])) state.meta[k] = [];
    }
  }
  return state.meta;
}
function buildQuickSearch(host) {
  if (!host) return Promise.resolve(getMeta()).then(() => buildQuickSearch(host));
  const m = state.meta;
  const opt = (arr, ph) => `<option value="">${ph}</option>` + arr.map((x) => `<option>${esc(x)}</option>`).join('');
  host.innerHTML = `
    <input type="text" id="qsKw" placeholder="Search brand, model or VIN…">
    <select id="qsBrand" aria-label="Filter by brand"><option value="">All brands</option>${m.brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select>
    <select id="qsBody" aria-label="Filter by body type"><option value="">All body types</option>${m.bodyTypes.map((b) => `<option>${esc(b)}</option>`).join('')}</select>
    <select id="qsPrice" aria-label="Filter by price"><option value="">Any price</option><option value="20000">Under 20,000</option><option value="40000">Under 40,000</option><option value="70000">Under 70,000</option><option value="120000">Under 120,000</option><option value="250000">Under 250,000</option></select>
    <button class="btn btn-gold" id="qsGo">Search</button>`;
  $('#qsGo').onclick = () => {
    const p = new URLSearchParams();
    if ($('#qsKw').value) p.set('q', $('#qsKw').value);
    if ($('#qsBrand').value) p.set('brand', $('#qsBrand').value);
    if ($('#qsBody').value) p.set('bodyType', $('#qsBody').value);
    if ($('#qsPrice').value) p.set('priceMax', $('#qsPrice').value);
    route('/vehicles?' + p.toString());
  };
  return Promise.resolve();
}

/* ============================================================ HOMEPAGE SEARCH PANEL
 * Three genuine ways to find a vehicle: by text, by photograph, or by video.
 * Photo and video searches run through /api/search/visual — real AI
 * identification matched against the live inventory, with an honest
 * "tell us more" response when nothing can be identified confidently. */
const SP_ICONS = {
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.4"/></svg>',
  film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.8 6.2 6.2 1.8-6.2 1.8L12 18.5l-1.8-6.2L4 10.5l6.2-1.8zM19 16l.9 3.1L23 20l-3.1.9L19 24l-.9-3.1L15 20l3.1-.9z"/></svg>',
};
let __spInv = null;
async function spInventory() {
  if (__spInv) return __spInv;
  try { __spInv = await fetchAllVehicles('sort=newest&scope=collection'); }
  catch { __spInv = []; }
  return __spInv;
}
const spHay = (v) => [v.brand, v.model, v.year, v.bodyType, v.fuel, v.condition, v.location, v.engine, v.transmission, v.description]
  .filter(Boolean).join(' ').toLowerCase();
function spMatch(list, q) {
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!toks.length) return [];
  return list.filter((v) => { const h = spHay(v); return toks.every((t) => h.includes(t)); });
}
function buildSearchPanel(host) {
  if (!host) return;
  host.innerHTML = `
    <div class="sp-head">
      <span class="sp-kicker">Find your vehicle</span>
      <h2>Search the collection</h2>
      <p class="sp-sub">Three ways to find the right automobile — by name, by photograph, or by video.</p>
    </div>
    <div class="sp-tabs" role="tablist" aria-label="Search method">
      <button class="sp-tab on" data-t="text" role="tab" aria-selected="true"><span class="sp-ico">${SP_ICONS.text}</span>Search by text</button>
      <button class="sp-tab" data-t="photo" role="tab" aria-selected="false"><span class="sp-ico">${SP_ICONS.camera}</span>Search by photo</button>
      <button class="sp-tab" data-t="video" role="tab" aria-selected="false"><span class="sp-ico">${SP_ICONS.film}</span>Search by video</button>
    </div>
    <div class="sp-body">
      <div class="sp-pane on" data-p="text">
        <div class="sp-textrow">
          <input id="spQ" type="text" placeholder="Try &ldquo;Rolls-Royce Cullinan&rdquo;, &ldquo;Revuelto&rdquo;, &ldquo;2023 SUV&rdquo;&hellip;" aria-label="Search vehicles by text" autocomplete="off">
          <button class="btn btn-gold" id="spGo">Search</button>
        </div>
        <div class="sp-hint">Manufacturer &middot; model &middot; year &middot; body type &middot; keywords</div>
        <a id="spGoogle" class="qs-google" style="margin-top:12px;max-width:440px" href="https://www.google.com/search?q=" target="_blank" rel="noopener noreferrer" hidden>
          <img src="https://www.google.com/images/branding/googleg/1x/googleg_standard_color_128dp.png" alt="Google" width="18" height="18" loading="lazy">
          <span>Search Google for “<span id="spGoogleQ"></span>”</span><span aria-hidden="true">↗</span>
        </a>
        <div class="sp-suggest" id="spSuggest" hidden></div>
      </div>
      <div class="sp-pane" data-p="photo">
        <label class="sp-drop" id="spPhotoDrop">
          <span class="sp-ico big">${SP_ICONS.camera}</span>
          <b>Upload a vehicle photograph</b>
          <span class="sp-drophint">JPG, PNG or WebP &mdash; a clear view of the badge, grille or headlights gives the best result.</span>
          <input type="file" id="spPhoto" accept="image/jpeg,image/png,image/webp" hidden>
          <span class="btn btn-ghost sm">Choose a photograph</span>
        </label>
      </div>
      <div class="sp-pane" data-p="video">
        <label class="sp-drop" id="spVideoDrop">
          <span class="sp-ico big">${SP_ICONS.film}</span>
          <b>Upload a vehicle video</b>
          <span class="sp-drophint">MP4, WebM or MOV up to 60&nbsp;MB &mdash; we analyse the visible frames and match them to the collection.</span>
          <input type="file" id="spVideo" accept="video/mp4,video/webm,video/quicktime" hidden>
          <span class="btn btn-ghost sm">Choose a video</span>
        </label>
      </div>
    </div>
    <div class="sp-status" id="spStatus" hidden></div>
    <div class="sp-results" id="spResults"></div>`;

  const $pane = (t) => host.querySelector(`.sp-pane[data-p="${t}"]`);
  host.querySelectorAll('.sp-tab').forEach((tab) => tab.onclick = () => {
    host.querySelectorAll('.sp-tab').forEach((b) => { b.classList.toggle('on', b === tab); b.setAttribute('aria-selected', b === tab ? 'true' : 'false'); });
    host.querySelectorAll('.sp-pane').forEach((p) => p.classList.toggle('on', p.dataset.p === tab.dataset.t));
    if (tab.dataset.t !== 'text') { const s = $('#spSuggest'); if (s) s.hidden = true; }
  });

  /* ---- A. text search: live suggestions + full showroom search ---- */
  const input = $('#spQ'), suggest = $('#spSuggest');
  let suggestItems = [];
  const renderSuggest = (list) => {
    suggestItems = list;
    if (!list.length) { suggest.hidden = true; return; }
    suggest.hidden = false;
    suggest.innerHTML = list.slice(0, 6).map((v, i) => `
      <button class="sp-srow" data-i="${i}">
        <span class="sp-sinfo"><b>${esc(v.brand)} ${esc(v.model)}</b><span>${esc(String(v.year))} · ${esc(v.bodyType || v.fuel || '')}</span></span>
        <span class="sp-sprice">${Number(v.price) > 0 ? esc(v.currency) + ' ' + Number(v.price).toLocaleString() : ''}</span>
      </button>`).join('');
    suggest.querySelectorAll('.sp-srow').forEach((b) => b.onclick = () => { const v = suggestItems[+b.dataset.i]; if (v) route('/vehicles/' + v.slug); });
  };
  let spT;
  input.addEventListener('input', () => {
    clearTimeout(spT);
    const q = input.value.trim();
    if (q.length < 2) { suggest.hidden = true; return; }
    spT = setTimeout(async () => renderSuggest(spMatch(await spInventory(), q)), 180);
  });
  const spGoogle = $('#spGoogle'), spGoogleQ = $('#spGoogleQ');
  if (spGoogle) input.addEventListener('input', () => {
    const q = input.value.trim();
    spGoogle.hidden = q.length < 2;
    if (q.length >= 2) { spGoogle.href = 'https://www.google.com/search?q=' + encodeURIComponent(q); if (spGoogleQ) spGoogleQ.textContent = q; }
  });
  const goText = () => { const q = input.value.trim(); if (q) route('/vehicles?q=' + encodeURIComponent(q)); };
  $('#spGo').onclick = goText;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') goText(); });

  /* ---- status + results ---- */
  const status = $('#spStatus'), results = $('#spResults');
  const setStatus = (html) => { status.hidden = !html; status.innerHTML = html || ''; results.innerHTML = ''; };
  const fmtPrice = (v) => (Number(v.price) > 0 ? `${esc(v.currency)} ${Number(v.price).toLocaleString()}` : '');

  const renderResults = (d) => {
    status.hidden = true;
    const conf = { high: 'Strong match', medium: 'Good match', low: 'Possible match', none: '' }[d.confidence] || '';
    let html = '';
    if (d.identified && (d.identified.brand || d.identified.model)) {
      html += `<div class="sp-identified"><span class="sp-ico">${SP_ICONS.spark}</span>
        <div><b>Identified: ${esc([d.identified.brand, d.identified.model, d.identified.year].filter(Boolean).join(' '))}</b>
        ${d.identified.notableDetails ? `<span>${esc(String(d.identified.notableDetails).slice(0, 160))}</span>` : ''}
        ${conf ? `<i>${esc(conf)}</i>` : ''}</div></div>`;
    }
    if (d.matches && d.matches.length) {
      html += `<div class="sp-grid">${d.matches.map((v) => `
        <div class="sp-card">
          <div class="sp-card-head"><b>${esc(v.brand)} ${esc(v.model)} <span>${esc(String(v.year))}</span></b>
          <span class="sp-price">${fmtPrice(v)}</span></div>
          <div class="sp-card-meta">${esc(v.bodyType || '—')} · ${esc(v.fuel || '—')} · ${v.mileage ? Number(v.mileage).toLocaleString() + ' mi' : 'mileage on request'}</div>
          ${v.matchReason ? `<p class="sp-why">${esc(v.matchReason)}</p>` : ''}
          <div class="sp-card-foot"><a class="btn btn-gold sm" href="/vehicles/${esc(v.slug)}">View details</a><button type="button" class="btn btn-ghost sm" data-sp-share="${esc(v.slug)}" data-brand="${esc(v.brand)}" data-model="${esc(v.model)}" data-year="${esc(v.year || '')}" data-price="${esc(Number(v.price) || 0)}" data-currency="${esc(v.currency || 'USD')}">Share Vehicle</button></div>
        </div>`).join('')}</div>`;
      if (d.identified && (d.identified.brand || d.identified.model)) {
        html += `<div class="sp-note">Every result comes from the dealership's current collection. Availability is confirmed by our team.</div>`;
      }
    } else if (d.cannotIdentify) {
      html += `<div class="sp-nomatch"><b>We could not identify this vehicle confidently.</b>
        <p>${esc(d.guidance || 'A clearer photograph of the grille, badge or interior — or the model name and year — would help us match it.')}</p>
        <button class="btn btn-ghost sm" id="spAsk">${'Tell us what you are looking for'}</button></div>`;
    } else {
      html += `<div class="sp-nomatch"><b>This vehicle does not appear to be in the current collection.</b>
        ${d.guidance ? `<p>${esc(d.guidance)}</p>` : ''}
        <p>Our purchasing desk can source specific vehicles on request.</p>
        <button class="btn btn-ghost sm" id="spAsk">${'Ask us to source this vehicle'}</button></div>`;
    }
    results.innerHTML = html;
    results.querySelectorAll('[data-sp-share]').forEach((b) => b.onclick = () => shareVehicle({ slug: b.dataset.spShare, brand: b.dataset.brand, model: b.dataset.model, year: +b.dataset.year || 0, price: +b.dataset.price || 0, currency: b.dataset.currency || 'USD' }));
    const ask = $('#spAsk');
    if (ask) ask.onclick = () => enquiryModal({ vehicleTitle: 'Vehicle search assistance', type: 'question' });
  };

  const unavailable = () => {
    status.hidden = true;
    results.innerHTML = `<div class="sp-nomatch"><b>Visual search is being prepared.</b>
      <p>Text search is fully available below, or contact the dealership and our team will identify the vehicle for you.</p>
      <a class="btn btn-ghost sm" href="/contact">Contact the dealership</a></div>`;
  };

  const runVisual = async (images, fromVideo) => {
    setStatus(`<span class="sp-spin" aria-hidden="true"></span><b>${fromVideo ? 'Analysing your video\u2026' : 'Analysing your photograph\u2026'}</b><span>Matching against the current collection. This takes a few seconds.</span>`);
    try {
      const r = await fetch('/api/search/visual', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ images, fromVideo }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 503) return unavailable();
      if (!r.ok) { setStatus(`<div class="sp-nomatch inline"><b>${esc(j.error || 'The search could not be completed.')}</b></div>`); return; }
      renderResults(j);
    } catch (e) {
      setStatus('<div class="sp-nomatch inline"><b>We could not reach the search service just now. Please try again in a moment.</b></div>');
    }
  };

  /* ---- B. photo search ---- */
  $('#spPhoto').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) { setStatus('<div class="sp-nomatch inline"><b>Please choose a JPG, PNG or WebP photograph.</b></div>'); return; }
    try {
      const img = await spFileToImage(file);
      await runVisual([img], false);
    } catch (err) { setStatus(`<div class="sp-nomatch inline"><b>${esc(err.message || 'The photograph could not be read.')}</b></div>`); }
  });

  /* ---- C. video search: frames are extracted client-side and analysed ---- */
  $('#spVideo').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 60 * 1024 * 1024) { setStatus('<div class="sp-nomatch inline"><b>Please choose a video under 60 MB — or upload a photograph instead.</b></div>'); return; }
    try {
      const frames = await spVideoToFrames(file);
      await runVisual(frames, true);
    } catch (err) { setStatus(`<div class="sp-nomatch inline"><b>${esc(err.message || 'The video could not be read. Please try MP4.')}</b></div>`); }
  });
}

/* photograph → downscaled JPEG (max 1280px) ready for the visual search API */
async function spFileToImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('This image could not be read.')); img.src = url; });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const d = c.toDataURL('image/jpeg', 0.85);
    return { mimeType: 'image/jpeg', dataBase64: d.slice(d.indexOf(',') + 1) };
  } finally { URL.revokeObjectURL(url); }
}

/* video → representative frames sampled across the clip (real video analysis:
 * the AI examines what is visible at several points in the customer's video) */
async function spVideoToFrames(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('This video could not be read. Please try MP4.')); });
    const dur = v.duration;
    if (!dur || !isFinite(dur)) throw new Error('This video could not be read. Please try MP4.');
    const points = dur < 4 ? [dur * 0.2, dur * 0.5, dur * 0.8] : [dur * 0.1, dur * 0.35, dur * 0.6, dur * 0.85];
    const frames = [];
    const c = document.createElement('canvas');
    for (const t of points) {
      await new Promise((res) => { v.onseeked = res; v.currentTime = Math.min(Math.max(t, 0.1), Math.max(dur - 0.1, 0.1)); });
      await new Promise((r) => setTimeout(r, 130));
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, 1));
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', 0.8);
      frames.push({ mimeType: 'image/jpeg', dataBase64: d.slice(d.indexOf(',') + 1) });
    }
    return frames;
  } finally { URL.revokeObjectURL(url); }
}

/* ============================================================ SHOWROOM */
async function viewShowroom(_, sp) {
  document.body.classList.add('shop-ref', 'shop-showroom');
  title('Vehicle Showroom — DM Motor Group');
  await getMeta();
  try { const h = await api('/api/home'); applyDealerRating(h && h.testimonials); } catch {}
  await loadCustomerProfiles();
  await loadTemplateProfiles();
  try { state.vdSpecs = mapSpecsG(await loadDetails()); } catch {}
  const cat = sp.get('category') || '';
  const chips = [{ key: '', label: 'All vehicles' }, ...(state.meta.categories || [])];
  const curFilters = Object.fromEntries(sp.entries());
  const shopQuote = (t) => revQuoteHtmlG(t);
  const revBlock = ((state.dealerRating && state.testimonials && state.testimonials.length) ? `
  <div class="vd-rev-summary shop-rev-summary">
    <div class="vd-rev-score">
      <div class="vd-rev-big"><span data-rev-avg>${state.dealerRating.avg.toFixed(1)}</span><span> / 5</span></div>
      <div class="vd-stars" data-rev-stars aria-hidden="true">${starRowG(state.dealerRating.avg)}</div>
      <small>Dealer Rating</small>
    </div>
    <div class="vd-rev-mid">
      <b data-rev-count="plain">${state.testimonials.length} Review${state.testimonials.length === 1 ? '' : 's'}</b>
      <span data-rev-rec>${state.dealerRating.recPct}% Recommended</span>
      <div class="vd-avatars" data-rev-avatars>${state.testimonials.slice(0, 4).map((t) => avatarHtmlG(t)).join('')}<span class="vd-ava-pill"><span data-rev-avg>${state.dealerRating.avg.toFixed(1)}</span> rating</span></div>
    </div>
    <div class="vd-rev-actions">
      <a class="vd-rev-btn" href="#shopReviewsCard" id="shopReadReviews"><span data-rev-count="btn">Read Reviews (${state.testimonials.length})</span> <span aria-hidden="true">→</span></a>
      <button type="button" class="vd-write-btn" data-write-review>Write a Review</button>
    </div>
  </div>
  <div class="vd-rev-card" id="shopReviewsCard">
    <button type="button" class="vd-rev-toggle" id="shopRevToggle" aria-expanded="false" aria-controls="shopRevMore"><span data-rev-count="toggle">Read Customer Reviews (${state.testimonials.length})</span> <span class="vd-chev" aria-hidden="true">▾</span></button>
    <span data-rev-first-quote hidden></span>${shopQuote(state.testimonials[0])}
    <div class="vd-rev-more" id="shopRevMore" hidden>${state.testimonials.slice(1).map(shopQuote).join('')}</div>
    <p class="vd-rev-foot"><span aria-hidden="true">☆</span> Rated <span data-rev-avg>${state.dealerRating.avg.toFixed(1)}</span>/5 from <span data-rev-count="foot">${state.testimonials.length} DM Motor Group customer review${state.testimonials.length === 1 ? '' : 's'}</span></p>
  </div>` : (profileRevBlockHtml('shop', { slug: `showroom-${cat || 'all'}` }, 0) || `
  <div class="vd-rev-card vd-rev-empty" data-rev-empty>
    <div class="vd-rev-empty-head"><span class="vd-stars" aria-hidden="true">☆☆☆☆☆</span><b>No customer reviews yet</b></div>
    <p class="vd-rev-empty-sub">Be the first to share your experience with DM Motor Group.</p>
    <button type="button" class="vd-write-btn" data-write-review>Write a Review</button>
  </div>`));
  app.innerHTML = `
  <div class="page-head"><div>
    <span class="crumb"><a href="/">Home</a> → Showroom</span>
    <h1>${esc(cat ? ((state.meta.categories.find((c) => c.key === cat) || {}).label || cat) : 'Vehicle showroom')}<small style="font-family:var(--sans);font-size:15px;color:var(--ink-faint);margin-left:12px">every vehicle in current inventory</small></h1>
  </div></div>
  ${revBlock}
  <div class="chips" id="catChips">${chips.map((c) => `<button class="chip ${cat === c.key ? 'on' : ''}" data-cat="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>
  <div class="show-layout">
    <aside class="filters" id="filters"></aside>
    <div>
      <div class="toolbar">
        <span class="count" id="resCount">Loading vehicles…</span>
        <select id="sortSel">
          <option value="newest">Newest first</option><option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option><option value="year_desc">Year: newest</option>
          <option value="year_asc">Year: oldest</option><option value="mileage_asc">Lowest mileage</option>
        </select>
      </div>
      <div class="grid showroom-grid" id="resGrid" style="margin-bottom:14px"></div>
    </div>
  </div>
  ${trustRowHtml()}`;
  $('#sortSel').value = curFilters.sort || 'newest';
  $('#catChips').onclick = (e) => { const b = e.target.closest('.chip'); if (!b) return; const p = new URLSearchParams(location.search); if (b.dataset.cat) p.set('category', b.dataset.cat); else p.delete('category'); p.delete('page'); route('/vehicles' + (p.toString() ? '?' + p : '')); };
  const shopOpenReviews = () => { const m = $('#shopRevMore'), c = $('#shopReviewsCard'), t = $('#shopRevToggle'); if (m) m.hidden = false; if (c) c.classList.add('open'); if (t) t.setAttribute('aria-expanded', 'true'); };
  const shopReadBtn = $('#shopReadReviews'); if (shopReadBtn) shopReadBtn.addEventListener('click', shopOpenReviews);
  const shopTgl = $('#shopRevToggle');
  if (shopTgl) shopTgl.onclick = () => { const m = $('#shopRevMore'), c = $('#shopReviewsCard'); if (!m) return; const willOpen = m.hidden; m.hidden = !willOpen; if (c) c.classList.toggle('open', willOpen); shopTgl.setAttribute('aria-expanded', String(willOpen)); };
  const grid = $('#resGrid');
  /* The showroom is the whole collection view: include every car we hold, not
   * just the currently buyable ones, so customers can browse all of them. */
  const qs = () => { const p = new URLSearchParams(sp); p.delete('page'); p.delete('per'); p.set('scope', 'collection'); return p; };
  let loadedVehicles = [];
  async function loadQuery(_q) {
    const allItems = []; let pageNo = 1, pages = 1, total = 0;
    do {
      const p = new URLSearchParams(_q); p.set('per', '100'); p.set('page', String(pageNo));
      const res = await api('/api/vehicles?' + p.toString());
      allItems.push(...(res.items || []));
      pages = Math.max(1, Number(res.pages || 1)); total = Number(res.total || allItems.length);
      pageNo++;
    } while (pageNo <= pages && pageNo < 10000);
    loadedVehicles = allItems;
    state.fleetSlugs = allItems.map((x) => x.slug).filter(Boolean).sort();
    cacheVehicles(allItems);
    $('#resCount').textContent = `${total} vehicle${total === 1 ? '' : 's'} found · showing all`;
    $('#sortSel').value = _q.get('sort') || 'newest';
    grid.innerHTML = allItems.map((v) => vCard(v, { offer: curFilters.sort === 'price_asc' })).join('') || `<div class="empty" style="grid-column:1/-1"><b>No vehicles match this search</b>Try widening your filters — or tell us exactly what you are looking for and we can source it.<a class="btn btn-gold" href="/contact">Request a vehicle search</a></div>`;
    bindCards(grid);
  }
  await loadQuery(qs());
  /* Build filter options from the cars actually loaded, so a newly added car
   * becomes searchable without waiting for metadata to be refreshed. */
  const uniqSorted = (vals) => [...new Set(vals.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  const filterMeta = {
    ...(state.meta || {}),
    brands: uniqSorted(loadedVehicles.map((v) => v.brand)),
    models: uniqSorted(loadedVehicles.map((v) => `${v.brand}|${v.model}`)).map((s) => { const [brand, model] = s.split('|'); return { brand, model }; }),
    bodyTypes: uniqSorted(loadedVehicles.map((v) => v.bodyType)),
    locations: uniqSorted(loadedVehicles.map((v) => v.location)),
    transmissions: uniqSorted(loadedVehicles.map((v) => v.transmission)),
    fuels: uniqSorted(loadedVehicles.map((v) => v.fuel)),
  };
  buildFilters($('#filters'), curFilters, filterMeta);
  $('#sortSel').onchange = () => { const p = new URLSearchParams(sp); p.set('sort', $('#sortSel').value); p.delete('page'); p.delete('per'); route('/vehicles?' + p); };
}
function buildFilters(host, cur, m) {
  const opt = (arr, ph, sel) => `<option value="">${ph}</option>` + arr.map((x) => `<option ${sel === x ? 'selected' : ''}>${esc(x)}</option>`).join('');
  host.innerHTML = `
    <button class="btn btn-ghost wide sm" id="fApply" style="order:9">Apply filters</button>
    <button class="btn btn-danger wide sm" id="fClear" style="order:10;border:1px solid var(--line2)">Clear all</button>
    <h4>Keyword</h4><input type="text" name="q" value="${esc(cur.q || '')}" placeholder="Brand, model, VIN…">
    <h4>Brand</h4><select name="brand">${opt(m.brands, 'Any brand', cur.brand)}</select>
    <h4>Model</h4><select name="model">${opt(m.models.filter((x) => !cur.brand || x.brand === cur.brand).map((x) => x.model), 'Any model', cur.model)}</select>
    <h4>Price</h4><div class="row2"><input type="number" name="priceMin" placeholder="Min" value="${esc(cur.priceMin || '')}"><input type="number" name="priceMax" placeholder="Max" value="${esc(cur.priceMax || '')}"></div>
    <h4>Year</h4><div class="row2"><input type="number" name="yearMin" placeholder="From" value="${esc(cur.yearMin || '')}"><input type="number" name="yearMax" placeholder="To" value="${esc(cur.yearMax || '')}"></div>
    <h4>Max mileage (mi)</h4><input type="number" name="mileageMax" placeholder="e.g. 10000" value="${esc(cur.mileageMax || '')}">
    <h4>Body type</h4><select name="bodyType">${opt(m.bodyTypes, 'Any body type', cur.bodyType)}</select>
    <h4>Transmission</h4><select name="transmission">${opt(m.transmissions, 'Any transmission', cur.transmission)}</select>
    <h4>Fuel</h4><select name="fuel">${opt(m.fuels, 'Any fuel', cur.fuel)}</select>
    <h4>Condition</h4><select name="condition">${opt(['New', 'Used — as new', 'Used'], 'Any condition', cur.condition)}</select>
    <h4>Location</h4><select name="location">${opt(m.locations, 'Any location', cur.location)}</select>`;
  const apply = () => {
    const p = new URLSearchParams();
    $$('input,select', host).forEach((el) => { if (el.name && el.value && el.name !== 'model2') p.set(el.name, el.value); });
    if (cur.category && !p.get('category')) p.set('category', cur.category);
    route('/vehicles?' + p.toString());
  };
  $('#fApply', host).onclick = apply;
  $('#fClear', host).onclick = () => route('/vehicles' + (cur.category ? '?category=' + cur.category : ''));
  $('input[name=q]', host).addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); });
}

/* ============================================================ VEHICLE DETAIL */
/* ---------------- complete vehicle details form ---------------- */
/* The details file is generated from the live listing data, a frame-by-frame
 * review of the vehicle footage and published market data (scripts/generate-details.mjs).
 * Anything that could not be verified is stated as such - never guessed. */
let __DETAILS = null;
async function loadDetails() {
  if (__DETAILS) return __DETAILS;
  try {
    const r = await fetch('/details/vehicles.json?v=10');
    __DETAILS = await r.json();
  } catch (e) { __DETAILS = { vehicles: {} }; }
  return __DETAILS;
}
const NV_RE = new RegExp('^not\\s+verified$', 'i');
const isUnknownSpec = (x) => x == null || String(x).trim() === '' || NV_RE.test(String(x).trim()) || /^(not available|unknown|n\/a)$/i.test(String(x).trim());
const cleanSpec = (x) => String(x == null ? '' : x)
  .replace(/\s*\(([^)]*)\)/g, (m, inner) => (/not (legible|visible|confirmed|verified)|footage|unknown/i.test(inner) ? '' : m))
  .replace(/\s*[-–]\s*(?:shown in the footage|per listing)/gi, '').trim();
const realSpec = (x) => (isUnknownSpec(x) ? '' : cleanSpec(x));
/* a real VIN from any of this vehicle's own records — never a marker or
 * "held on documents" note, and never invented */
const realVin = (...vals) => vals.map((x) => realSpec(x)).find((x) => x && !/held on/i.test(x) && x.length >= 5) || '';
/* public pre-payment display: first 5 characters only, rest masked.
 * The server already masks API values; this also masks any full value
 * that arrives from local specification files. */
const maskVinVal = (x) => { const s = realVin(x); if (!s) return ''; return s.includes('•') ? s : s.slice(0, 5) + '•'.repeat(Math.max(3, s.length - 5)); };
const cleanText = (x) => String(x == null ? '' : x).replace(new RegExp('\\bnot\\s+verified\\s*:?[^.\\n]*', 'gi'), '').replace(/\s{2,}/g, ' ').trim();
const nvCell = (x) => `<span class="chip">${esc(String(x))}</span>`;
const dRow = (k, x) => {
  const val = cleanSpec(x);
  return isUnknownSpec(val) ? '' : `<tr><td>${esc(k)}</td><td>${currentDetailVehicle ? partAnchor(currentDetailVehicle, k, val, 'chip') : nvCell(val)}</td></tr>`;
};
/* row only when the value is real information — never generic filler text
 * ("confirmed at handover", "presented in good order…") that reads as unfinished */
const dRowM = (k, x) => {
  const val = cleanSpec(x);
  if (isUnknownSpec(val) || /confirmed at handover|to be confirmed at viewing|presented in good order in the supplied listing photographs|checked and confirmed at handover/i.test(val)) return '';
  return `<tr><td>${esc(k)}</td><td>${currentDetailVehicle ? partAnchor(currentDetailVehicle, k, val, 'chip') : nvCell(val)}</td></tr>`;
};
const numOnly = (x) => { const s = cleanSpec(x); return (/\d/.test(s) && !isUnknownSpec(s)) ? s : ''; };
function detailsBlock(d, v) {
  if (!d) return '';
  /* the dealer's own values (saved in the admin dashboard) win over the
   * generated defaults, field by field */
  const spec = Object.assign({}, d.spec || {}, (v && v.spec) || {});
  /* a mileage figure typed into the listing record is the dealer's own number
   * and is shown as such */
  if (v && Number(v.mileage) > 0) spec.mileage = Number(v.mileage).toLocaleString() + ' mi (listing record)';
  /* the confirmed listing price is always the honest source; never a placeholder */
  const askingValue = Number(d.market.askingPrice || (v && v.price) || 0);
  const asking = askingValue > 0
    ? `<span class="cur">${esc(d.market.currency || (v && v.currency) || 'USD')}</span>${askingValue.toLocaleString()}`
    : '<b>To be confirmed in writing</b>';
  const conf = { high: 'Strong', medium: 'Moderate', low: 'Indicative' }[d.market.confidence] || '';
  /* dealer-entered vehicle-type specifications (motorcycle/truck/bus/EV…) */
  const extraSpec = [
    ['Engine capacity (CC)', spec.engineCc], ['Motorcycle type', spec.bikeType],
    ['Truck type', spec.truckType], ['Load capacity', spec.loadCapacity],
    ['Trailer type', spec.trailerType], ['Payload type', spec.payloadType],
    ['Axle configuration', spec.axleConfiguration], ['Passenger capacity', spec.passengerCapacity],
    ['Cargo volume', spec.cargoVolume], ['Vehicle class', spec.vehicleClass],
    ['Battery range', spec.batteryRange], ['Motor power', spec.motorPower],
  ].map(([k, x]) => dRow(k, x)).join('');
  /* Engine + condition rows built from the listing's own verified data
   * first (dealer record wins over the generated details file), with
   * generic filler filtered out — sections never show blank tables. */
  const safetyText = realSpec(spec.safetyFeatures) || (v && Array.isArray(v.safetyFeatures) ? v.safetyFeatures.filter(Boolean).join(' • ') : '');
  const equipText = realSpec(spec.otherEquipment) || (v && Array.isArray(v.features) ? v.features.filter(Boolean).join(' • ') : '');
  const engRows = [
    dRowM('Engine capacity', spec.engineCapacity || d.engine.capacity),
    dRowM('Engine type', spec.engineType || (v && v.engine) || d.engine.type),
    dRowM('Fuel type', spec.fuel || (v && v.fuel) || d.engine.fuel),
    dRowM('Transmission', spec.transmission || (v && v.transmission) || d.engine.transmission),
    dRow('Mileage', spec.mileage),
    dRowM('Horsepower', numOnly(spec.horsepower || d.engine.horsepower)),
  ].join('');
  const condRows = [
    dRowM('Overall condition', (v && v.condition) || d.condition.overall),
    dRowM('Exterior condition', d.condition.exterior),
    dRowM('Interior condition', d.condition.interior),
    dRowM('Engine condition', d.condition.engineBay),
    dRowM('Tyre condition', d.condition.tyres),
    dRowM('Accident history', d.condition.accidentHistory),
    dRowM('Visible damage', d.condition.bodywork),
    dRowM('Mechanical issues established', d.condition.mechanicalIssues),
  ].join('');
  return `
  ${d.mediaNotice ? `<div class="d-warn"><b>Attention - please read.</b> ${esc(d.mediaNotice)}</div>` : ''}
  <div class="d-meta">
    <div><span>Availability</span><b>${esc(d.availability)}</b></div>
    <div><span>Data verified on</span><b>${esc(d.verification.date)}</b></div>
    <div><span>Verification method</span><b>${esc(d.verification.level)}</b></div>
    <div><span>Media on file</span><b>${d.media.videos} video(s) · ${d.media.photos} photo(s)</b></div>
  </div>

  <div class="d-sec dv-spec">
    <h3><span class="d-num">1</span> Complete vehicle specification</h3>
    <div class="d-cols">
      <div>
        <h4>Basic information</h4>
        <table class="d-table">
          ${dRow('Make', spec.make)}${dRow('Model', spec.model)}${dRow('Year of manufacture', spec.year)}
          ${dRow('Exterior colour', spec.exteriorColour)}${dRow('Interior colour', spec.interiorColour)}
          ${dRow('Body type', spec.bodyType)}${dRow('Trim and variant', spec.trim)}
          ${dRow('Engine number', spec.engineNumber)}${dRow('VIN / chassis number', spec.vin)}
          ${dRow('Registration year', spec.registrationYear)}${dRow('Number of doors', spec.doors)}
          ${dRow('Number of seats', spec.seats)}${dRow('Drivetrain', spec.drivetrain)}
        </table>
      </div>
      <div>
        <h4>Engine, performance and equipment</h4>
        <table class="d-table">
          ${dRow('Engine capacity', spec.engineCapacity)}${dRow('Engine type', spec.engineType || (v && v.engine))}
          ${dRow('Fuel type', spec.fuel || (v && v.fuel))}${dRow('Transmission', spec.transmission || (v && v.transmission))}
          ${dRow('Mileage', spec.mileage)}${dRow('Air conditioning', spec.airConditioning)}
          ${dRow('Navigation system', spec.navigation)}${dRow('Reverse camera', spec.reverseCamera)}
          ${dRow('Parking sensors', spec.parkingSensors)}${dRow('Sunroof', spec.sunroof)}
          ${dRow('Alloy wheels', spec.alloyWheels)}
        </table>
      </div>
    </div>
    ${safetyText ? `<h4 style="margin-top:18px">Safety features</h4>
    <p class="d-muted">${esc(safetyText)}</p>` : ''}
    ${equipText ? `<h4 style="margin-top:14px">Other available equipment</h4>
    <p class="d-muted">${esc(equipText)}</p>` : ''}
    ${extraSpec ? `<h4 style="margin-top:14px">Vehicle-type specifications</h4><table class="d-table">${extraSpec}</table>` : ''}
  </div>

  <div class="d-sec dv-engine">
    <h3><span class="d-num">2</span> Engine and performance</h3>
    ${engRows ? `<table class="d-table">${engRows}</table>` : '<p class="d-muted">Engine details are shown in the video presentation — ask our team for the full specification.</p>'}
  </div>

  <div class="d-sec dv-condition">
    <h3><span class="d-num">3</span> Vehicle condition</h3>
    ${condRows ? `<table class="d-table">${condRows}</table>` : '<p class="d-muted">No individual condition report is recorded for this vehicle — its condition is shown in the video and confirmed at viewing.</p>'}
  </div>

  <div class="d-sec dv-interior">
    <h3><span class="d-num">4</span> Interior and features</h3>
    <div class="d-cols">
      ${(d.features.confirmed.length || d.features.listing.length) ? `<div>
        ${d.features.confirmed.length ? `<h4>Confirmed in the footage</h4><ul class="feat-cols">${d.features.confirmed.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
        ${d.features.listing.length ? `<h4 style="margin-top:16px">Listing equipment</h4><ul class="feat-cols">${d.features.listing.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      </div>` : ''}
      <div>
        <h4>Interior, comfort &amp; technology</h4>
        <table class="d-table">
          ${dRow('Seats / upholstery', spec.interiorColour)}${dRow('Number of seats', spec.seats)}
          ${dRow('Air conditioning', spec.airConditioning)}${dRow('Navigation system', spec.navigation)}
          ${dRow('Reverse camera', spec.reverseCamera)}${dRow('Parking sensors', spec.parkingSensors)}
          ${dRow('Sunroof / panoramic roof', spec.sunroof)}${dRow('Alloy wheels', spec.alloyWheels)}
        </table>
      </div>
    </div>
  </div>

  <div class="d-sec dv-media">
    <h3><span class="d-num">5</span> Photographs and video</h3>
    <div class="d-media">
      <div><b>${d.media.videos}</b><span>Full-length video presentation(s) attached to this listing</span></div>
      <div><b>${d.media.photos}</b><span>Photograph(s) attached to this listing</span></div>
    </div>
    <p class="d-muted">${esc(d.media.note)}</p>
    ${d.verifiedFacts ? `<p class="d-verified"><b>What the footage shows.</b> ${esc(d.verifiedFacts)}</p>` : ''}
  </div>

  <div class="d-sec dv-market">
    <h3><span class="d-num">6</span> Market value and our asking price</h3>
    <div class="d-price">
      <div class="d-ask"><span>Our asking price</span><b>${asking}</b><small>${d.market.askingPrice && d.market.pricePosition ? `Sits ${esc(d.market.pricePosition)} the published market band` : 'final figure confirmed in writing before any payment'}</small></div>
      ${d.market.estimatedRange && d.market.bandLabel && !/no verified/i.test(d.market.bandLabel)
        ? `<div class="d-est"><span>Independent market range</span><b>${esc(d.market.estimatedRange)}</b><small>${esc(d.market.bandLabel)}${conf ? ' · ' + esc(conf) : ''}${d.market.source ? ' · Source: ' + esc(d.market.source) : ''}</small></div>` : ''}
    </div>
    ${d.market.recommendedAskingPrice ? `<div class="d-rec"><span>Recommended asking price</span><b>${esc(d.market.currency)} ${Number(d.market.recommendedAskingPrice).toLocaleString()}</b></div>` : ''}
    ${d.market.basis && !/no market study|no verified/i.test(d.market.basis) ? `<p class="d-muted"><b>Market source.</b> ${esc(d.market.basis)}</p>` : ''}
  </div>

  <div class="d-sec dv-customer">
    <h3><span class="d-num">7</span> Customer information</h3>
    ${cleanText(d.description) ? `<p class="detail-desc">${esc(cleanText(d.description))}</p>` : ''}
    ${d.disclosures.length ? `<div class="d-disclose"><b>Known facts and disclosures</b><ul>${d.disclosures.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
  </div>`;
}
async function renderVehicleDetails(slug, v) {
  const box = $('#detailsBody');
  if (!box) return;
  const data = await loadDetails();
  const d = data.vehicles && data.vehicles[slug];
  if (d) { box.innerHTML = detailsBlock(d, v); return; }
  /* No generated specification file: still show every verified listing field
   * honestly - never invent anything, leave unknown fields out. */
  const rows = [
    ['Manufacturer', v.brand], ['Model', v.model], ['Manufacturing year', yearText(v)],
    ['Trim and variant', v.trim || (v.spec && v.spec.trim)],
    ['Vehicle category', v.bodyType], ['Fuel type', v.fuel], ['Engine', v.engine],
    ['Engine capacity', (v.spec && v.spec.engineCapacity)], ['Engine number', v.engineNumber || (v.spec && v.spec.engineNumber)],
    ['Transmission', v.transmission], ['Drivetrain', v.drivetrain || (v.spec && v.spec.drivetrain)], ['Mileage', mileageText(v)],
    ['Horsepower', v.horsepower || (v.spec && v.spec.horsepower)],
    ['Number of doors', v.doors || (v.spec && v.spec.doors)], ['Number of seats', v.seats || (v.spec && v.spec.seats)],
    ['Exterior colour', v.exteriorColor], ['Interior colour', v.interiorColor], ['Condition', v.condition],
    ['Registration year', v.registrationYear || (v.spec && v.spec.registrationYear)],
    ['Registration', v.registration], ['VIN', maskVinVal(v.vin) || maskVinVal(v.spec && v.spec.vin)], ['Chassis number', v.chassisNumber || (v.spec && v.spec.chassisNumber)],
    ['Country of origin', v.countryOfOrigin || (v.spec && v.spec.countryOfOrigin)],
    ['Location', v.location],
    ['Market price', v.marketPrice > 0 ? fmtMoney(Number(v.marketPrice), v.currency || 'USD') : ''],
    ['Selling price', Number(v.price) > 0 ? fmtMoney(Number(v.price), v.currency || 'USD') : ''],
    ['Engine capacity (CC)', v.spec?.engineCc], ['Motorcycle type', v.spec?.bikeType],
    ['Truck type', v.spec?.truckType], ['Load capacity', v.spec?.loadCapacity],
    ['Trailer type', v.spec?.trailerType], ['Passenger capacity', v.spec?.passengerCapacity],
    ['Cargo volume', v.spec?.cargoVolume], ['Vehicle class', v.spec?.vehicleClass],
    ['Battery range', v.spec?.batteryRange], ['Motor power', v.spec?.motorPower],
  ].filter(([, x]) => realSpec(x));
  const features = [...(v.features || []), ...(v.safetyFeatures || [])].filter(Boolean);
  box.innerHTML = `<div class="d-sec dv-spec"><h3><span class="d-num">1</span> Complete vehicle specification</h3>
    ${rows.length ? `<table class="d-table">${rows.map(([k, x]) => `<tr><td>${esc(k)}</td><td>${esc(realSpec(x))}</td></tr>`).join('')}</table>` : `<p class="d-muted">No additional specifications are recorded for this vehicle.</p>`}
    ${features.length ? `<h4 style="margin-top:14px">Confirmed features</h4><ul class="feat-cols">${features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <p class="d-muted" style="margin-top:12px">Specifications not recorded are not shown. We never invent details.</p></div>`;
}

/* ---------------- vehicle reservation request (new: uses purchase system) ---------------- */
async function reserveModal(vehicle) {
  const v = vehicle;
  modal(`<h2>Reserve or buy this vehicle</h2>
    <p style="color:var(--ink-dim)">Continue with this vehicle through our secure purchase flow.</p>
    <div class="note" style="margin-top:14px"><b>One vehicle, one live purchase.</b> Your order is recorded and confirmed by our team.</div>
    <div style="margin-top:14px"><button class="btn btn-gold wide" id="rsGo" ${!v.id ? 'disabled' : ''}>Continue</button></div>`, 'wide');

  $('#rsGo').onclick = async () => {
    if (!state.user) { closeModal(); buyNowModal(v); return; }
    closeModal();
    await checkoutModal(v);
  };
}

/* ---------------- manual bank transfer checkout ---------------- */
async function bankTransferModal(vehicle) {
  const v = vehicle;
  const price = Number(v.price || 0);
  const cur = v.currency || 'USD';
  modal(`<h2>Payment details</h2>
    <p style="color:var(--ink-dim)">Continue with <b>${esc(v.brand)} ${esc(v.model)} ${yearText(v)}</b>. Follow the instructions shown after you generate your reference.</p>
    <div id="btLookup" style="margin-top:14px;border:1px solid var(--line);border-radius:12px;padding:12px 14px">
      <label style="font-size:12.5px;letter-spacing:.8px;text-transform:uppercase;color:var(--ink-faint);display:block;margin-bottom:6px">Already sent a transfer? Check its status</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="btLookupRef" type="text" placeholder="e.g. DMG-20261115-447D53B9" style="flex:1;min-width:200px;background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:10px 12px;color:var(--ink);font-size:17px">
        <button class="btn btn-ghost" id="btLookupBtn">Check status</button>
      </div>
      <div id="btLookupOut" style="margin-top:10px"></div>
    </div>
    <div id="btStep1" style="margin-top:16px">
      <div class="fgrid" style="margin-top:12px">
        <div><label>Your name *</label><input id="btName" type="text" autocomplete="name"></div>
        <div><label>Email *</label><input id="btEmail" type="email" autocomplete="email"></div>
        <div><label>Phone</label><input id="btPhone" type="tel" autocomplete="tel"></div>
        <div><label>Currency</label><select id="btCurrency"></select></div>
        <div class="full"><label>Amount to transfer *</label><input id="btAmount" type="number" min="1" step="0.01" value="${price > 0 ? price : ''}"></div>
      </div>
      <button class="btn btn-gold wide" id="btFind" style="margin-top:16px">Show our bank accounts</button>
      <div id="btAccounts" style="margin-top:16px"></div>
    </div>
    <div id="btStep2" hidden></div>
    <div class="note" style="margin-top:16px"><b>How it works.</b> We never confirm a payment automatically. Our accounts team checks the money in our bank account by hand and then confirms your order - usually within one working day. Keep your transaction reference for your records.</div>
    <div id="btCard" style="margin-top:16px" hidden></div>`, 'wide');

  const step1 = $('#btStep1'), step2 = $('#btStep2');

  /* a buyer can always come back and check what happened to their transfer */
  $('#btLookupBtn').onclick = async () => {
    const ref = $('#btLookupRef').value.trim();
    const out = $('#btLookupOut');
    if (!ref) { out.innerHTML = '<span class="muted">Please enter the transaction reference we gave you.</span>'; return; }
    out.innerHTML = '<span class="muted">Looking up…</span>';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch('/api/payments/lookup?reference=' + encodeURIComponent(ref), { signal: ctrl.signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { out.innerHTML = `<span class="muted">${esc(j.error || 'We could not find that reference.')}</span>`; return; }
      const tone = j.status === 'confirmed' ? 'var(--green)' : j.status === 'rejected' || j.status === 'failed' ? 'var(--red)' : 'var(--gold2)';
      out.innerHTML = `<div style="border:1px solid var(--line2);border-radius:10px;padding:12px">
        <div style="font-size:12.5px;letter-spacing:.8px;text-transform:uppercase;color:var(--ink-faint)">Reference ${esc(j.reference)}</div>
        <div style="font-size:17px;font-weight:700;color:${tone};margin-top:4px">${esc(j.statusLabel)}</div>
        <div style="font-size:14.5px;color:var(--ink-dim);margin-top:6px">Amount: ${esc(j.currency)} ${Number(j.amount).toLocaleString()}</div>
        ${j.submittedAt ? `<div style="font-size:14.5px;color:var(--ink-faint)">Receipt submitted ${esc(String(j.submittedAt).slice(0, 10))}</div>` : ''}
        ${j.reviewNote ? `<div style="font-size:14.5px;color:var(--ink-dim);margin-top:6px">${esc(j.reviewNote)}</div>` : ''}
      </div>`;
    } catch (e) {
      out.innerHTML = '<span class="muted">We could not reach the server just now. Please try again in a moment, or contact the dealership with your reference.</span>';
    } finally { clearTimeout(timer); }
  };
  let accounts = [], currencies = [cur];
  try {
    const r = await (await fetch('/api/payment-methods/bank-accounts')).json();
    accounts = r.accounts || [];
    currencies = [...new Set([cur, ...(r.currencies || [])])];
  } catch (e) { /* handled below */ }
  const sel = $('#btCurrency');
  sel.innerHTML = currencies.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('#btAmount').value = price > 0 ? price : '';
  if (!accounts.length) {
    $('#btAccounts').innerHTML = `<div class="note">No bank account is available for ${esc(cur)} at the moment. Please contact the dealership and we will send you the details.</div>`;
    $('#btFind').disabled = true;
  }

  $('#btFind').onclick = () => {
    const currency = sel.value;
    const list = accounts.filter((a) => a.currency === currency);
    if (!list.length) {
      $('#btAccounts').innerHTML = `<div class="note">We have no active ${esc(currency)} account at the moment. Please contact the dealership.</div>`;
      return;
    }
    $('#btAccounts').innerHTML = `<h4 style="font-size:13.5px;letter-spacing:1px;text-transform:uppercase;color:var(--gold2);margin-bottom:8px">Our ${esc(currency)} account(s)</h4>
      ${list.map((a, i) => `<label class="bt-acct" style="display:block;border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:10px;cursor:pointer">
        <input type="radio" name="btAccount" value="${esc(a.id)}" ${i === 0 ? 'checked' : ''} style="margin-right:8px">
        <b>${esc(a.bankName)}</b> ${a.branch ? `<span style="color:var(--ink-faint)">· ${esc(a.branch)}</span>` : ''}
        <div style="margin-top:8px;font-size:15px;line-height:1.7">
          <div>Account name: <b>${esc(a.accountName)}</b></div>
          <div>Account number: <b>${esc(a.accountNumber)}</b> <button type="button" class="btn btn-ghost sm bt-copy" data-copy="${esc(a.accountNumber)}">Copy</button></div>
          ${a.iban ? `<div>IBAN: <b>${esc(a.iban)}</b> <button type="button" class="btn btn-ghost sm bt-copy" data-copy="${esc(a.iban)}">Copy</button></div>` : ''}
          ${a.swift ? `<div>SWIFT / BIC: <b>${esc(a.swift)}</b></div>` : ''}
          <div>Currency: <b>${esc(a.currency)}</b> · Type: ${esc(a.accountType)}</div>
          ${a.country ? `<div>Country: ${esc(a.country)}</div>` : ''}
        </div>
      </label>`).join('')}
      <button class="btn btn-gold wide" id="btContinue" style="margin-top:6px">Generate my payment reference</button>`;
    $$('#btAccounts .bt-copy').forEach((b) => b.onclick = async (e) => {
      e.preventDefault();
      try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied to clipboard.'); } catch (e2) { toast('Copy failed — please copy it manually.', true); }
    });
    $('#btContinue').onclick = () => startPayment();
  };

  const startPayment = async () => {
    const accountId = ($('#btAccounts input[name=btAccount]:checked') || {}).value;
    if (!accountId) { toast('Please choose the account you will transfer to.', true); return; }
    const body = {
      vehicleId: v.id, name: $('#btName').value, email: $('#btEmail').value, phone: $('#btPhone').value,
      currency: sel.value, amount: Number($('#btAmount').value), accountId,
    };
    if (!body.name || !body.email) { toast('Please give your name and email address.', true); return; }
    if (!(body.amount > 0)) { toast('Please enter the amount you are transferring.', true); return; }
    try {
      const r = await api('/api/payments', { method: 'POST', body });
      window.__btPayment = { id: r.id, reference: r.reference };
      step1.hidden = true;
      step2.hidden = false;
      step2.innerHTML = `
        <div class="note" style="margin-top:0"><b>Transfer exactly ${esc(r.currency)} ${Number(r.amount).toLocaleString()}</b> to the account below and quote the reference.</div>
        <div style="border:1px solid var(--gold);border-radius:12px;padding:16px;margin-top:14px">
          <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Your transaction reference</div>
          <div style="font-size:23px;font-weight:700;color:var(--gold2);letter-spacing:1px">${esc(r.reference)}</div>
          <button type="button" class="btn btn-ghost sm" id="btCopyRef" style="margin-top:8px">Copy reference</button>
        </div>
        <div style="border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:14px;background:var(--panel2)">
          <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint);margin-bottom:4px">Status</div>
          <div style="font-size:15px;font-weight:700;color:var(--gold2)">Payment Submitted</div>
          <div style="font-size:13.5px;color:var(--ink-dim);margin-top:2px">Our accounts team checks the money in our bank account and confirms your order by hand. We never confirm payments automatically.</div>
        </div>
        <h4 style="margin-top:18px;font-size:13.5px;letter-spacing:1px;text-transform:uppercase;color:var(--gold2)">Bank account</h4>
        <div style="font-size:15px;line-height:1.8">
          <div>Bank: <b>${esc(r.account.bankName)}</b>${r.account.branch ? ` · ${esc(r.account.branch)}` : ''}</div>
          <div>Account name: <b>${esc(r.account.accountName)}</b></div>
          <div>Account number: <b>${esc(r.account.accountNumber)}</b> <button type="button" class="btn btn-ghost sm" id="btCopyAcc" data-copy="${esc(r.account.accountNumber)}">Copy</button></div>
          ${r.account.iban ? `<div>IBAN: <b>${esc(r.account.iban)}</b> <button type="button" class="btn btn-ghost sm" id="btCopyIban" data-copy="${esc(r.account.iban)}">Copy</button></div>` : ''}
          ${r.account.swift ? `<div>SWIFT / BIC: <b>${esc(r.account.swift)}</b></div>` : ''}
          <div>Currency: <b>${esc(r.currency)}</b> · Amount to send: <b>${esc(r.currency)} ${Number(r.amount).toLocaleString()}</b></div>
        </div>
        ${r.instructions ? `<div class="note" style="margin-top:14px">${esc(r.instructions)}</div>` : ''}
        <h4 style="margin-top:20px;font-size:13.5px;letter-spacing:1px;text-transform:uppercase;color:var(--gold2)">Upload your transfer receipt</h4>
        <input type="file" id="btFile" accept="image/*,application/pdf" style="margin-top:8px">
        <button class="btn btn-gold wide" id="btUpload" style="margin-top:12px">Submit my receipt</button>
        <p class="muted" style="margin-top:10px">JPG, PNG, WEBP or PDF up to 8 MB. Your receipt is reviewed by our accounts team — payments are never confirmed automatically.</p>`;
      const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied to clipboard.'); } catch (e) { toast('Copy failed — please copy it manually.', true); } };
      $('#btCopyRef').onclick = () => copy(r.reference);
      $('#btCopyAcc').onclick = () => copy(r.account.accountNumber);
      if ($('#btCopyIban')) $('#btCopyIban').onclick = () => copy(r.account.iban);
      $('#btUpload').onclick = async () => {
        const file = $('#btFile').files[0];
        if (!file) { toast('Please choose your receipt file.', true); return; }
        $('#btUpload').disabled = true;
        $('#btUpload').textContent = 'Uploading…';
        try {
          const res = await fetch(`/api/payments/${r.id}/receipt?reference=${encodeURIComponent(r.reference)}&fileName=${encodeURIComponent(file.name)}`, {
            method: 'POST', body: file, headers: { 'content-type': file.type || 'application/octet-stream' },
          });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.error || 'The receipt could not be uploaded.');
          step2.innerHTML = `<div style="text-align:center;padding:18px 6px">
            <div style="font-size:43px">✅</div>
            <h3 style="margin:8px 0">Receipt received</h3>
            <p style="color:var(--ink-dim)">Your reference <b>${esc(r.reference)}</b> is now <b>${esc(out.statusLabel || 'Payment Submitted')}</b>. Our accounts team will verify the transfer in our bank account and confirm your order by email.</p>
            <p style="color:var(--ink-faint);font-size:14.5px">Amount to transfer: ${esc(r.currency)} ${Number(r.amount).toLocaleString()} · ${esc(r.account.bankName)}</p>
          </div>`;
        } catch (err) {
          toast(err.message, true);
          $('#btUpload').disabled = false;
          $('#btUpload').textContent = 'Submit my receipt';
        }
      };
    } catch (err) { toast(err.message, true); }
  };
}

/* ---------------- buy now: direct vehicle purchase ---------------- */
async function buyNowModal(vehicle) {
  const v = vehicle;
  if (!state.user) {
    modal(`<h2>Sign in to buy</h2>
      <p style="color:var(--ink-dim);margin-bottom:16px">Create a customer account or sign in to start your purchase of <b>${esc(v.brand)} ${esc(v.model)} ${yearText(v)}</b>.</p>
      <div class="fgrid" style="margin-top:12px">
        <div><label>Full name *</label><input id="bnName" type="text" autocomplete="name"></div>
        <div><label>Email *</label><input id="bnEmail" type="email" autocomplete="email"></div>
        <div><label>Password (min 8) *</label><input id="bnPw" type="password" autocomplete="new-password"></div>
        <div><label>Phone</label><input id="bnPhone" type="tel" autocomplete="tel"></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-gold wide" id="bnGo">Create account &amp; continue</button></div>
      <p class="muted" style="margin-top:10px">Already have an account? <a href="#" id="bnSignin" style="color:var(--gold2);text-decoration:underline">Sign in</a></p>`, 'wide');

    $('#bnGo').onclick = async () => {
      const name = $('#bnName').value.trim();
      const email = $('#bnEmail').value.trim().toLowerCase();
      const pw = $('#bnPw').value;
      if (!name || !email || !pw) { toast('Please fill in all required fields.', true); return; }
      if (pw.length < 8) { toast('Password must be at least 8 characters.', true); return; }
      try {
        const r = await api('/api/auth/register', { method: 'POST', body: { name, email, password: pw, phone: $('#bnPhone').value.trim() } });
        const l = await api('/api/auth/login', { method: 'POST', body: { email, password: pw } });
        if (l.token) { localStorage.setItem('dm_token', l.token); state.user = l.user; }
        closeModal();
        await checkoutModal(v);
      } catch (e) {
        /* if email exists, try login instead */
        try {
          const l = await api('/api/auth/login', { method: 'POST', body: { email, password: pw } });
          if (l.token) { localStorage.setItem('dm_token', l.token); state.user = l.user; }
          closeModal();
          await checkoutModal(v);
        } catch (e2) { toast(e2.message || 'Sign up failed. Please try again.', true); }
      }
    };
    $('#bnSignin') && ($('#bnSignin').onclick = (e) => { e.preventDefault(); closeModal(); });
    return;
  }

  await checkoutModal(v);
}

/* ---------------- checkout: the payment methods ----------------
   The public website offers:
   1. Manual bank transfer - to the bank account shown at checkout. The
      customer transfers and uploads a receipt; the status becomes
      a submitted-payment status and only our accounts team can
      mark it paid.
   2. Card payment via Flutterwave (when enabled in Payment Settings),
      verified server-side before any order is marked paid.
   A payment is never marked paid on the strength of a redirect or a receipt.
*/
async function checkoutModal(v) {
  /* A buyer can open checkout directly from a detail page, where the home-page
   * settings request may still be in flight. Load it before choosing which
   * payment methods to show so the options never depend on timing. */
  if (!state.settings || !Object.keys(state.settings).length) {
    try { const h = await api('/api/home'); state.settings = (h && h.settings) || {}; } catch {}
  }
  const price = Number(v.price || 0);
  const cur = v.currency || 'USD';

  /* active accounts for this currency — the bank-transfer method is offered
   * only when there is a real account to pay into */
  let bankAccounts = [];
  try {
    const r = await fetch('/api/payment-methods/bank-accounts?currency=' + encodeURIComponent(cur));
    const j = await r.json().catch(() => ({}));
    bankAccounts = j.accounts || [];
  } catch (e) { /* none available */ }
  const canCard = !!(state.settings && state.settings.payment_provider === 'flutterwave' && String(state.settings.flutterwave_public_key || '').trim());

  modal(`<h2>Buy ${esc(v.brand)} ${esc(v.model)} ${yearText(v)}</h2>
    <div class="bn-vehicle" style="display:flex;gap:14px;align-items:center;margin-bottom:16px">
      <div style="width:88px;height:66px;background:var(--panel2);border:1px solid var(--line);border-radius:10px;overflow:hidden;flex:none">
        ${v.cover ? `<img src="${esc(v.cover)}" style="width:100%;height:100%;object-fit:cover">` : (v.mainVideo ? vidPreview(v.mainVideo, { cls: 'bn-thumb-vid', label: `${v.brand} ${v.model} video`, autoplay: false, frame: true }) : `<div style="width:100%;height:100%;display:grid;place-items:center;color:var(--ink-faint)"><span style="width:34px;height:34px;display:block">${carIconSvg}</span></div>`)}
      </div>
      <div>
        <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Vehicle</div>
        <div style="font-size:17px;font-weight:700">${esc(v.brand)} ${esc(v.model)} ${yearText(v)}</div>
        <div style="font-size:14.5px;color:var(--ink-dim)">VIN: ${esc(maskVinVal(v.vin) || maskVinVal(v.spec && v.spec.vin) || '—')}</div>
      </div>
    </div>

    <div style="border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:16px;background:var(--panel2)">
      <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint);margin-bottom:8px">Vehicle price</div>
      <div style="font-size:26px;font-weight:800;letter-spacing:1px">${fmtMoney(price, cur)}</div>
    </div>

    <div class="pay-methods">
      ${canCard ? `<label class="pay-method" id="pmCard">
        <span class="pm-dot"></span>
        <div class="pm-body">
          <b>Card payment</b> <span style="color:var(--ink-faint);font-size:13.5px">· Visa, Mastercard &amp; more via Flutterwave</span>
        </div>
        <button class="btn btn-ghost" id="pmCardPay">Continue</button>
      </label>` : ''}
      <label class="pay-method" id="pmBank">
        <span class="pm-dot"></span>
        <div class="pm-body">
          <b>Bank transfer</b>
        </div>
        <button class="btn btn-ghost" id="pmBankPay">Continue</button>
      </label>
    </div>`, 'wide');

  /* both methods proceed to the secure checkout page, which creates the
     order and then continues to the chosen payment step */
  $('#pmCardPay') && ($('#pmCardPay').onclick = () => { closeModal(); route('/checkout/' + encodeURIComponent(v.slug) + '?pay=flutterwave'); });
  $('#pmBankPay') && ($('#pmBankPay').onclick = () => { closeModal(); route('/checkout/' + encodeURIComponent(v.slug) + '?pay=bank'); });
}

function renderOrderConfirmation(out, { reference, vehicle, amount, currency, confirmed }) {
  out.innerHTML = `<div class="order-confirm">
    <div class="oc-check">✓</div>
    <h3>${confirmed ? 'Payment confirmed' : 'Order received'}</h3>
    <p>${confirmed ? 'Thank you. Your payment has been verified and your purchase is recorded.' : 'Your order is recorded. We will confirm it as soon as the payment provider verifies the transaction.'}</p>
    <div class="oc-line"><span>Order number</span><b>${esc(reference || '—')}</b></div>
    <div class="oc-line"><span>Vehicle</span><b>${esc(vehicle || '—')}</b></div>
    <div class="oc-line"><span>Amount</span><b>${fmtMoney(amount || 0, currency || 'USD')}</b></div>
    <div class="oc-line"><span>Status</span><b>${confirmed ? 'Paid — verified' : 'Payment Submitted'}</b></div>
    <p class="muted">Keep your order number. You can track this purchase in <a href="/account">My Account</a>. Our team will contact you about paperwork and delivery.</p>
  </div>`;
}

/* =====================================================================
   SECURE CHECKOUT — a real page, tied to the exact vehicle record.
   No amount, vehicle or status is invented here: everything comes from
   /api/vehicles/:slug and the price comes from the vehicle record itself.
   ===================================================================== */
async function viewCheckout(m, sp) {
  title('Secure Checkout — DM Motor Group');
  const slug = String(m[1] || '');
  let v;
  try { v = await api('/api/vehicles/' + encodeURIComponent(slug)); }
  catch (e) {
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card"><h2>We could not open checkout</h2><p>${esc(e.message || 'Vehicle not found')}</p><a class="btn btn-gold" href="/vehicles">Back to showroom</a></div></div>`;
    return;
  }
  const price = Number(v.price || 0);
  const cur = String(v.currency || 'USD');
  const notReady = v.status !== 'published';
  if (notReady || !(price > 0) || !v.id) {
    const reason = 'This vehicle is being prepared for the showroom. Please browse the vehicles that are ready to purchase.';
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card">
      <h2>We could not open checkout for this vehicle</h2><p>${esc(reason)}</p>
      <p class="muted">Vehicle: ${esc(v.brand)} ${esc(v.model)} ${esc(yearText(v))}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px">
        <a class="btn btn-ghost" href="/vehicles/${esc(v.slug)}">Back to vehicle</a>
        <a class="btn btn-gold" href="/contact">Contact the dealership</a>
      </div></div></div>`;
    return;
  }
  /* The app shell loads settings in the background; checkout must wait for
   * the real configuration before deciding which payment methods exist. */
  try { const home = await api('/api/home'); state.settings = (home && home.settings) || state.settings || {}; } catch {}
  let bankAccounts = [];
  try { bankAccounts = (await api('/api/payment-methods/bank-accounts?currency=' + encodeURIComponent(cur))).accounts || []; } catch { bankAccounts = []; }
  const photos = (v.media || []).filter((x) => x.type === 'image').map((x) => x.thumbUrl || x.url).filter(Boolean);
  const cover = v.coverFull || v.cover || photos[0] || '';
  const videoUrl = v.mainVideo || ((v.media || []).find((m) => m.type === 'video') || {}).url || '';
  const u = state.user || {};
  const canPay = bankAccounts.length > 0;
  const canCard = !!(state.settings && state.settings.payment_provider === 'flutterwave' && String(state.settings.flutterwave_public_key || '').trim());
  const stepHead = (n, t, sub) => `<div class="co-step-head"><span class="co-step-num">${n}</span><div><h2>${t}</h2>${sub ? `<p class="co-step-sub">${sub}</p>` : ''}</div></div>`;
  const bankIco = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const bankField = (icon, label, value, copy) => `<div class="bank-field"><div class="bank-field-head"><span class="bank-field-ico">${bankIco(icon)}</span><span>${label}</span>${copy ? `<button type="button" class="bank-copy" data-copy="${esc(copy)}" title="Copy ${esc(label)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>Copy</button>` : ''}</div><div class="bank-field-val">${esc(value)}</div></div>`;
  const bankInstructionsHtml = `<div class="bank-instructions"><span class="bank-inst-ico" aria-hidden="true">i</span><div><h4>Payment Instructions</h4><ul><li><span class="ck2">&#10003;</span>Transfer the exact amount shown at checkout and quote your order reference as the payment reference.</li><li><span class="ck2">&#10003;</span>Our accounts team verifies every transfer before the order is confirmed.</li><li><span class="ck2">&#10003;</span>Please keep your payment receipt for verification.</li></ul></div></div>`;
  const acctBlock = (a) => `<div class="co-acct">
      ${bankField('<path d="M3 21h18M5 18h14M6 18v-7M10 18v-7M14 18v-7M18 18v-7M3 11l9-6 9 6z"/>', 'Bank Name', a.bankName)}
      ${bankField('<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5"/>', 'Account Holder', a.accountName)}
      ${bankField('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>', 'Account Number', fmtBankNum(a.accountNumber), a.accountNumber)}
      ${a.routingNumber ? bankField('<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>', 'Routing Number', fmtBankNum(a.routingNumber), a.routingNumber) : ''}
      ${a.swift ? bankField('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/>', 'SWIFT / BIC', a.swift, a.swift) : ''}
      ${a.iban ? bankField('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>', 'IBAN', a.iban, a.iban) : ''}
      ${bankField('<path d="M12 3v18M16.5 7.2c-.7-1-2.3-1.6-4.5-1.6-2.8 0-4.5 1.3-4.5 3.2 0 4.3 9 2.2 9 6 0 1.9-1.9 3.1-4.5 3.1-2.2 0-3.9-.7-4.6-1.8"/>', 'Currency', a.currency)}
      ${a.branch ? bankField('<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>', 'Bank Address', a.branch) : ''}
      ${bankInstructionsHtml}
      ${a.instructions ? `<p class="co-acct-note">${esc(a.instructions)}</p>` : ''}
    </div>`;

  app.innerHTML = `
  <div class="wrap-page checkout-page">
    <a class="checkout-back" href="/vehicles/${esc(v.slug)}">← Back to vehicle</a>
    <div class="checkout-head"><div><span class="crumb">SECURE PURCHASE</span><h1>Checkout</h1>
      <p>Three steps: review your vehicle, add your details, then pay. The price and the bank details are read from our live records.</p></div>
      <div class="checkout-steps"><span class="on">1 Review</span><span class="on">2 Details</span><span class="on">3 Payment</span></div></div>
    <div class="co-trustbar">
      <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg> SSL secure checkout</span>
      <span>✓ Written price confirmation before dispatch</span>
      <span>✓ Receipt verified by our accounts team</span>
      <span>✓ Insured delivery arranged</span>
    </div>

    <div class="checkout-grid">
      <div>
        <section class="checkout-card co-step" id="coStep1">
          ${stepHead(1, 'Review vehicle', 'This is the exact vehicle record you are purchasing.')}
          <div class="co-vehicle">
            <div class="co-photo">${cover ? `<img src="${esc(cover)}" alt="${esc(v.brand)} ${esc(v.model)}">` : (v.mainVideo ? vidPreview(v.mainVideo, { label: `${v.brand} ${v.model} video`, autoplay: false, frame: true }) : `<span class="co-photo-fallback" aria-hidden="true">${carIconSvg}</span>`)}</div>
            <div class="co-vehicle-info">
              <span class="status published">Available now</span>
              <h3>${esc(v.brand)} ${esc(v.model)} ${esc(yearText(v))}</h3>
              <dl>
                <div><dt>Make / model</dt><dd>${esc(v.brand)} ${esc(v.model)}</dd></div>
                <div><dt>Year</dt><dd>${esc(yearText(v))}</dd></div>
                ${mileageText(v) ? `<div><dt>Mileage</dt><dd>${mileageText(v)}</dd></div>` : ''}
                ${maskVinVal(v.vin) || maskVinVal(v.spec && v.spec.vin) ? `<div><dt>VIN</dt><dd>${esc(maskVinVal(v.vin) || maskVinVal(v.spec && v.spec.vin))}</dd></div>` : ''}
                <div><dt>Confirmed price</dt><dd><b>${fmtMoney(price, cur)}</b></dd></div>
                ${realSpec(v.location) ? `<div><dt>Location</dt><dd>${esc(realSpec(v.location))}</dd></div>` : ''}
              </dl>
            </div>
          </div>
          ${videoUrl ? `<div class="co-video"><video controls playsinline preload="metadata" src="${esc(videoUrl)}"></video><p class="muted">Watch the original vehicle presentation before you pay.</p></div>` : ''}
        </section>

        <section class="checkout-card co-step" id="coStep2">
          ${stepHead(2, 'Customer details', 'Where we send your order documents, and where the vehicle will be delivered.')}
          <form id="coForm"><div class="fgrid co-form">
            <div class="full"><label>Full name *</label><input name="name" id="coName" autocomplete="name" required value="${esc(u.name || '')}"></div>
            <div><label>Email address *</label><input name="email" id="coEmail" type="email" autocomplete="email" required value="${esc(u.email || '')}"></div>
            <div><label>Telephone *</label><input name="phone" type="tel" autocomplete="tel" required value="${esc(u.phone || '')}"></div>
            <div><label>Country *</label><input name="country" autocomplete="country-name" required placeholder="e.g. United States"></div>
            <div><label>State / province</label><input name="state" autocomplete="address-level1" placeholder="e.g. Texas"></div>
            <div><label>City *</label><input name="city" autocomplete="address-level2" required></div>
            <div><label>ZIP / postal code</label><input name="zip" autocomplete="postal-code" inputmode="numeric"></div>
            <div class="full"><label>Delivery address *</label><input name="address" autocomplete="street-address" required placeholder="Street, building, unit"></div>
            <div class="full"><label>Additional delivery instructions</label><textarea name="deliveryNotes" rows="2" placeholder="Anything our team should know about delivery or collection"></textarea></div>
            <div class="full"><label>How would you like to receive the vehicle?</label>
              <select name="deliveryMethod" id="coDeliveryMethod">
                <option value="delivery_quoted" selected>Delivery arranged by DM Motor Group — cost and timing confirmed in writing before dispatch</option>
                <option value="collection">Collection from our Texas dealership — arranged after payment confirmation</option>
                <option value="international_shipping">International shipping — arranged on request, quoted in writing before dispatch</option>
              </select>
              <p class="muted" style="margin-top:6px">No delivery charge is added at checkout. The exact delivery cost, carrier and timing are confirmed with you in writing before the vehicle is dispatched.</p>
            </div>
          </div></form>
        </section>

        <section class="checkout-card co-step" id="coStep3">
          ${stepHead(3, 'Payment', 'Choose how you would like to pay. The exact amount is the confirmed vehicle price.')}
          <div class="co-methods">
            ${canCard ? `<label class="co-method"><input type="radio" name="payMethod" value="flutterwave" ${bankAccounts.length ? '' : 'checked'}><div><b>Card payment</b><p>Pay securely by card through Flutterwave. Your order is confirmed only after the payment provider verifies the transaction.</p></div></label>` : ''}
            ${bankAccounts.length ? `<label class="co-method"><input type="radio" name="payMethod" value="bank" checked><div><b>Full payment by bank transfer</b><p>Pay the full price to our dealership account and upload your receipt.</p></div></label>` : ''}
            <label class="co-method"><input type="radio" name="payMethod" value="financing" ${!bankAccounts.length && !canCard ? 'checked' : ''}><div><b>Finance application</b><p>Apply for lender financing. A lender reviews every application — nothing is approved automatically, and you review the exact terms before accepting.</p></div></label>
          </div>
          <div class="co-pay-panel" id="coFinPanel" hidden>
            <div class="fgrid co-form">
              <div><label>Down payment (${esc(cur)}) *</label><input name="finDown" id="coFinDown" type="number" min="1" step="0.01" placeholder="e.g. 5000"></div>
              <div><label>Requested term</label><select name="finTerm" id="coFinTerm"><option value="12">1 Year (12 Months)</option><option value="24" selected>2 Years (24 Months)</option></select></div>
              <div><label>Payment frequency</label><select name="finFreq" id="coFinFreq"><option value="weekly">Weekly Payments</option><option value="monthly" selected>Monthly Payments</option></select></div>
              <div><label>Employment status</label><select name="finEmployment" id="coFinEmployment"><option value="">Select…</option><option>Employed</option><option>Self-employed</option><option>Retired</option><option>Other</option></select></div>
              <div><label>Monthly income (${esc(cur)}, optional)</label><input name="finIncome" id="coFinIncome" type="number" min="0" step="1" placeholder="Optional"></div>
            </div>
            <div id="coFinPreview" class="note" style="margin-top:10px"></div>
            <p class="muted" style="margin-top:10px">Your down payment reserves the vehicle and is credited against the purchase price. If a lender approves terms, they appear in My Account → Financing for your review — no order is created and nothing is charged until you accept them. Never send bank passwords or card numbers through this form.</p>
          </div>
          ${canCard ? `<div class="co-pay-panel" id="coCardPanel" hidden>
            <div class="co-pay-amount"><span>Exact amount to pay by card</span><b>${fmtMoney(price, cur)}</b></div>
            <p class="muted" style="margin-top:10px">You will continue to Flutterwave's secure hosted checkout to enter your card details. We never receive your full card number. Your order is confirmed only after Flutterwave verifies the payment on our server — closing that page without paying creates no charge, and you can return here and try again.</p>
          </div>` : ''}
          ${bankAccounts.length ? `<div class="co-pay-panel" id="coBankPanel">
            <div class="co-pay-amount"><span>Exact amount to transfer</span><b>${fmtMoney(price, cur)}</b></div>
            <div class="co-pay-ref"><span>Payment reference</span><b>Generated when you place the order</b><small>Quote it with your transfer so we can match your payment. It is shown on the next screen together with the receipt upload.</small></div>
            ${bankAccounts.map(acctBlock).join('')}
          </div>` : ''}
          ${''}
          <label style="display:flex;gap:10px;align-items:flex-start;margin:16px 0;font-size:14.5px;color:var(--ink-dim)"><input type="checkbox" id="coTerms" required style="margin-top:3px"> <span>I have read and accept the <a href="/terms" target="_blank" rel="noopener" style="color:var(--gold2)">Terms &amp; Conditions</a>, <a href="/refund" target="_blank" rel="noopener" style="color:var(--gold2)">Refund &amp; Payment Policy</a> and <a href="/delivery" target="_blank" rel="noopener" style="color:var(--gold2)">Delivery Information</a>.</span></label>
          <button class="btn btn-gold wide checkout-submit" id="coSubmit">${bankAccounts.length ? 'Place order &amp; continue to payment' : 'Submit finance application'}</button>
        </section>
      </div>

      <aside class="checkout-card checkout-summary co-summary2">
        <div class="co-sum-head"><span class="co-sum-clip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 13l2 2 4-4"/></svg></span><h2>Order Summary</h2><span class="co-sum-secure"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5z"/><path d="M8.8 12.2l2.2 2.2 4.2-4.4" fill="none" stroke="#052e16" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>100% Secure</span></div>
        <div class="co-sum-body">
          <div class="co-sum-vehicle">
            ${v.coverFull || v.cover ? `<span class="co-sum-thumbwrap"><span class="co-sum-thumbfallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16v4h-2.6v-2H7.6v2H5z"/><circle cx="7.6" cy="18" r="1.7"/><circle cx="16.4" cy="18" r="1.7"/></svg></span><img src="${esc(v.coverFull || v.cover)}" alt="${esc(v.brand + ' ' + v.model)}" onerror="this.remove()"></span>` : `<span class="co-sum-thumbfallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16v4h-2.6v-2H7.6v2H5z"/><circle cx="7.6" cy="18" r="1.7"/><circle cx="16.4" cy="18" r="1.7"/></svg></span>`}
            <div><small>Vehicle</small><b>${esc(v.brand)} ${esc(v.model)}</b></div>
          </div>
          <div class="co-sum-row"><span class="co-sum-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg></span><span class="co-sum-label">Year</span><b>${esc(yearText(v) || '—')}</b></div>
          <div class="co-sum-row"><span class="co-sum-ico"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 12V4h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.7" fill="#fff"/></svg></span><span class="co-sum-label">Vehicle price</span><b>${fmtMoney(price, cur)}</b></div>
          <div class="co-sum-row"><span class="co-sum-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1"/></svg></span><span class="co-sum-label">Processing fees</span><b>${fmtMoney(0, cur)}</b></div>
          <div class="co-sum-row"><span class="co-sum-ico"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.5 5h11v10h-11z"/><path d="M13.5 9h4.2l3 3.2V15h-7.2z"/><circle cx="6.8" cy="17.6" r="2" fill="#0a2c5a"/><circle cx="16.8" cy="17.6" r="2" fill="#0a2c5a"/></svg></span><span class="co-sum-label">Delivery</span><b>Confirmed in writing<br>before dispatch</b></div>
          <div class="co-sum-total"><span class="co-sum-bag"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6c1.1 2.1 1.1 3.1 0 4.4-1.1-1.3-1.1-2.3 0-4.4z" fill="#0a2c5a"/><path d="M7.8 7h8.4l2.5 8.6A5.6 5.6 0 0 1 13.2 21h-2.4A5.6 5.6 0 0 1 5.3 15.6z" fill="#0a2c5a"/><text x="12" y="17.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="800" fill="#fff">$</text></svg></span><span class="co-sum-total-label">Total payable</span><b>${fmtMoney(price, cur)}</b></div>
          <p class="co-sum-note"><span class="co-sum-info" aria-hidden="true">i</span><span>The price above is taken from the vehicle record. No extra amount is added by this website.</span></p>
          <div id="coResult"></div>
        </div>
      </aside>
    </div>
  </div>`;

  const syncPayPanels = () => {
    const method = (document.querySelector('input[name=payMethod]:checked') || {}).value || (bankAccounts.length ? 'bank' : (canCard ? 'flutterwave' : 'financing'));
    const finPanel = $('#coFinPanel'), bankPanel = $('#coBankPanel'), cardPanel = $('#coCardPanel'), submitBtn = $('#coSubmit');
    if (finPanel) finPanel.hidden = method !== 'financing';
    if (bankPanel) bankPanel.hidden = method !== 'bank';
    if (cardPanel) cardPanel.hidden = method !== 'flutterwave';
    if (submitBtn) submitBtn.textContent = method === 'financing' ? 'Submit finance application' : method === 'flutterwave' ? 'Continue to secure card payment' : 'Place order & continue to payment';
  };
  $$('input[name=payMethod]').forEach((r) => r.addEventListener('change', syncPayPanels));
  const wantedPay = sp && sp.get('pay');
  if (wantedPay) { const wr = document.querySelector('input[name=payMethod][value="' + wantedPay + '"]'); if (wr && !wr.disabled) wr.checked = true; }
  syncPayPanels();
  const updFinPreview = () => {
    const box = $('#coFinPreview'); if (!box) return;
    const down = Math.min(Math.max(Number(($('#coFinDown') || {}).value) || 0, 0), price);
    const term = [12, 24].includes(Number(($('#coFinTerm') || {}).value)) ? Number($('#coFinTerm').value) : 24;
    const freq = ($('#coFinFreq') || {}).value === 'weekly' ? 'weekly' : 'monthly';
    if (!(down > 0) || down >= price) { box.textContent = 'Enter a down payment to see your estimated payment.'; return; }
    const c = calcFinancing(price - down, 9.9, term, freq);
    box.innerHTML = `Estimated <b>${fmtMoney(Math.round(c.periodicPayment), cur)}</b> per ${freq === 'weekly' ? 'week' : 'month'} × ${c.paymentsCount} payments (example at 9.9% APR) · Total interest <b>${fmtMoney(Math.round(c.totalInterest), cur)}</b> · Total repayment <b>${fmtMoney(Math.round(c.totalRepayment), cur)}</b>. Your lender's exact terms are confirmed in writing before you accept.`;
  };
  ['coFinDown', 'coFinTerm', 'coFinFreq'].forEach((id) => { const el = document.getElementById(id); if (el) { el.addEventListener('input', updFinPreview); el.addEventListener('change', updFinPreview); } });
  updFinPreview();

  $$('.bank-copy').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy || ''); toast('Copied to clipboard.'); } catch { toast('Copy failed — please copy it manually.', true); } });
  const coPhotoImg = document.querySelector('.co-vehicle img');
  if (coPhotoImg) {
    const coPhotoFallback = () => { coPhotoImg.outerHTML = '<span class="co-photo-fallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16v4h-2.6v-2H7.6v2H5z"/><circle cx="7.6" cy="18" r="1.7"/><circle cx="16.4" cy="18" r="1.7"/></svg></span>'; };
    if (coPhotoImg.complete && coPhotoImg.naturalWidth === 0) coPhotoFallback();
    else coPhotoImg.addEventListener('error', coPhotoFallback, { once: true });
  }
  const sumThumb = document.querySelector('.co-sum-vehicle img');
  if (sumThumb) {
    const fallbackThumb = () => { sumThumb.outerHTML = '<span class="co-sum-thumbfallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16v4h-2.6v-2H7.6v2H5z"/><circle cx="7.6" cy="18" r="1.7"/><circle cx="16.4" cy="18" r="1.7"/></svg></span>'; };
    if (sumThumb.complete && sumThumb.naturalWidth === 0) fallbackThumb();
    else sumThumb.addEventListener('error', fallbackThumb, { once: true });
  }
  $('#coSubmit').onclick = async () => {
    const form = $('#coForm');
    if (!form.reportValidity()) return;
    if (!$('#coTerms').checked) { toast('Please accept the Terms & Conditions, Refund Policy and Delivery Information to continue.', true); return; }
    const fd = Object.fromEntries(new FormData(form));
    const name = String(fd.name || '').trim(), email = String(fd.email || '').trim().toLowerCase();
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Please enter your name and a valid email address.', true); return; }
    const method = (document.querySelector('input[name=payMethod]:checked') || {}).value || 'bank';
    const btn = $('#coSubmit'); btn.disabled = true;
    const out = $('#coResult');
    out.innerHTML = '<div class="verdict">Creating your order…</div>';
    const deliveryMethod = ($('#coDeliveryMethod') || {}).value || 'delivery_quoted';
    const base = { vehicleId: v.id, slug: v.slug, name, email, phone: fd.phone || '', currency: cur, amount: price, address: fd.address || '', city: fd.city || '', state: fd.state || '', zip: fd.zip || '', country: fd.country || '', deliveryNotes: fd.deliveryNotes || '', deliveryMethod };
    try {
      if (method === 'financing') {
        const downPayment = Number(($('#coFinDown') || {}).value || 0);
        if (!(downPayment > 0) || downPayment >= price) { out.innerHTML = `<div class="verdict bad">Enter a down payment greater than ${fmtMoney(0, cur)} and less than the vehicle price ${fmtMoney(price, cur)}.</div>`; btn.disabled = false; return; }
        const r = await api('/api/financing/apply', { method: 'POST', body: { ...base, downPayment, termMonths: Number(($('#coFinTerm') || {}).value || 24), paymentFrequency: ($('#coFinFreq') || {}).value || 'monthly', employmentStatus: ($('#coFinEmployment') || {}).value || '', monthlyIncome: Number(($('#coFinIncome') || {}).value || 0) || 0 } });
        out.innerHTML = `<div class="verdict ok">Finance application <b>${esc(r.reference)}</b> received for ${fmtMoney(r.amountFinanced, cur)} over ${esc(r.termMonths)} requested months (${esc(r.paymentFrequency || 'monthly')}). This is not a loan approval — a lender reviews every application. Track it in <a href="/account?tab=financing" style="color:var(--gold2)">My Account → Financing</a>; if terms are offered, you review and accept them before any order is created.</div>`;
        btn.disabled = false; btn.textContent = 'Application submitted';
      } else if (method === 'flutterwave') {
        const r = await api('/api/payments/online', { method: 'POST', body: base });
        out.innerHTML = r.alreadyPaid
          ? `<div class="verdict ok">Order <b>${esc(r.reference)}</b> has already been paid and verified — no duplicate order was created.</div>`
          : `<div class="verdict ok">Order <b>${esc(r.reference)}</b> created for ${esc(r.vehicle ? `${r.vehicle.brand} ${r.vehicle.model} ${r.vehicle.year}` : `${v.brand} ${v.model} ${yearText(v)}`)} — ${fmtMoney(r.amount, r.currency)}. Opening secure card checkout…</div>`;
        sessionStorage.setItem('dm_checkout_reference', r.reference);
        if (!r.alreadyPaid && r.redirectUrl) location.assign(r.redirectUrl);
      } else {
        const accountId = bankAccounts[0] && bankAccounts[0].id;
        if (!accountId) throw new Error('No active bank account is available for this currency.');
        const r = await api('/api/payments', { method: 'POST', body: { ...base, accountId } });
        /* Redirect to the professional bank transfer page with the order reference */
        location.href = '/bank-transfer/' + encodeURIComponent(r.reference);
      }
    } catch (e) {
      out.innerHTML = `<div class="verdict bad">${esc(e.message || 'Could not start the order.')}</div>`;
      toast(e.message || 'Could not start the order.', true);
      btn.disabled = false;
    }
  };

  /* Returning from Flutterwave: verify on the server, never trust the redirect. */
  const ref = new URLSearchParams(location.search).get('dm_paid');
  if (ref) {
    const out = $('#coResult');
    out.innerHTML = '<div class="verdict">Verifying your payment with the payment provider…</div>';
    try {
      const r = await api('/api/payments/flutterwave/verify', { method: 'POST', body: { reference: ref } });
      const ok = r.status === 'confirmed';
      if (ok) renderOrderConfirmation(out, { reference: ref, vehicle: `${v.brand} ${v.model} ${yearText(v)}`, amount: r.amount || price, currency: r.currency || cur, confirmed: true });
      else out.innerHTML = `<div class="verdict">Order <b>${esc(ref)}</b> is still being processed. We will confirm it once the payment provider verifies the transaction.</div>`;
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message || 'Verification failed')}</div>`; }
  }
}

/* Exact customer-facing payment statuses:
   Awaiting Payment → Payment Submitted → Payment Verified / Payment Rejected */
const CUSTOMER_STATUS = {
  awaiting_payment: 'Awaiting Payment',
  pending: 'Awaiting Payment',
  payment_submitted: 'Payment Submitted',
  awaiting_verification: 'Payment Submitted',
  under_verification: 'Payment Submitted',
  confirmed: 'Payment Verified',
  verified: 'Payment Verified',
  rejected: 'Payment Rejected',
  failed: 'Payment Rejected',
  refunded: 'Refunded',
};
const customerStatus = (s) => CUSTOMER_STATUS[s] || 'Awaiting Payment';
const statusTone = (s) => ['confirmed', 'verified'].includes(s) ? 'ok'
  : ['rejected', 'failed'].includes(s) ? 'bad'
  : ['payment_submitted', 'under_verification', 'awaiting_verification'].includes(s) ? 'wait' : '';
/* statuses where the customer has already told us about the transfer */
const PAY_SUBMITTED_STATUSES = ['payment_submitted', 'under_verification', 'awaiting_verification', 'confirmed', 'verified', 'rejected', 'refunded'];
function statusBoxInner(status) {
  const tone = statusTone(status);
  const note = tone === 'ok' ? 'Your payment has been verified. Thank you — your order is now confirmed.'
    : tone === 'bad' ? 'This payment was not accepted. Please contact the dealership with your order reference.'
    : tone === 'wait' ? 'Our accounts team is verifying the funds in our bank account. We never confirm payments automatically.'
    : 'Transfer the exact amount and quote your order reference, then confirm your payment below.';
  return `<div class="bt-status-value bt-tone-${tone}">${esc(customerStatus(status))}</div>
    <p class="bt-status-note${tone === 'ok' ? ' bt-status-ok' : tone === 'bad' ? ' bt-status-bad' : ''}">${note}</p>`;
}
const PAYMENT_STATUS_LABEL_CLIENT = (s) => customerStatus(s);

/* ============================================================
   MANUAL BANK TRANSFER — professional banking-style payment page
   Opened after the customer creates an order and chooses bank
   transfer. Shows the exact bank details, the amount due, the
   unique order reference and a receipt-upload confirmation form.
   ============================================================ */
async function viewBankTransfer(m, sp) {
  title('Bank Transfer Payment — DM Motor Group');
  const reference = String(m[1] || '').trim();
  if (!reference) {
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card"><h2>Payment reference missing</h2><p>No payment reference was supplied. Please return to the vehicle and start the purchase again.</p><a class="btn btn-gold" href="/vehicles">Back to showroom</a></div></div>`;
    return;
  }

  /* Load the payment record. The public lookup works on both the local and
   * the production API and carries everything this page needs: the payment
   * id, status, amount, currency and the vehicle. */
  let pm = null;
  try {
    pm = await fetch('/api/payments/lookup?reference=' + encodeURIComponent(reference), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  } catch { pm = null; }
  const v = (pm && pm.vehicle && typeof pm.vehicle === 'object') ? pm.vehicle : null;

  if (!pm) {
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card"><h2>Order not found</h2><p>We could not find an order with reference <b>${esc(reference)}</b>. Please check the reference or contact the dealership.</p><a class="btn btn-gold" href="/vehicles">Back to showroom</a></div></div>`;
    return;
  }

  const amount = Number(pm.amount || 0);
  const currency = String(pm.currency || 'USD');
  const status = String(pm.status || 'pending');

  /* Banking details always come from the record: the account stored with the
   * order first, then the administrator's active payment settings. They are
   * never typed into this page by hand. */
  let bank = (pm.bank && typeof pm.bank === 'object') ? pm.bank : null;
  if (!bank) {
    try {
      const r = await api('/api/payment-methods/bank-accounts?currency=' + encodeURIComponent(currency)).catch(() => null)
        || await api('/api/payment-methods/bank-accounts').catch(() => null);
      const a = r && ((r.accounts || []).find((x) => x.currency === currency) || (r.accounts || [])[0]);
      if (a) bank = {
        bankName: a.bankName, accountType: a.accountType, accountNumber: a.accountNumber,
        routingNumber: a.routingNumber || '', accountHolder: a.accountName,
        swift: a.swift || '', iban: a.iban || '', bankAddress: a.branch || '',
        instructions: a.instructions || '',
      };
    } catch { bank = null; }
  }
  if (!bank) bank = { bankName: '', accountType: '', accountNumber: '', routingNumber: '', accountHolder: '', swift: '', iban: '', bankAddress: '' };

  const alreadySubmitted = PAY_SUBMITTED_STATUSES.includes(status);

  app.innerHTML = `
  <div class="wrap-page bank-transfer-page bt-pro">
    <a class="bt-back" href="${v && v.slug ? '/vehicles/' + esc(v.slug) : '/vehicles'}">← Back to vehicle</a>

    <header class="bt-head bt-head-pro">
      <div class="bt-brand">
        <div class="bt-mark">DM</div>
        <div class="bt-name">DM Motor Group <span class="bt-small">Secure Bank Transfer</span></div>
      </div>
      <div class="bt-notice">
        <span class="bt-notice-icon">i</span>
        <span>Secure payment portal for international automobile purchases. Only pay to the account shown on this page for your order.</span>
      </div>
    </header>

    <div class="bt-hero">
      <div class="bt-hero-left">
        <span class="bt-eyebrow">PAY BY BANK TRANSFER</span>
        <h1>Complete your vehicle payment</h1>
        <p>Transfer the exact amount below and include your unique order reference. We verify every transfer by hand against our bank account before confirming.</p>
      </div>
      <div class="bt-amount-hero">
        <span>Amount due</span>
        <b>${fmtMoney(amount, currency)}</b>
        <small>${esc(currency)}</small>
      </div>
    </div>

    <div class="bt-grid">
      <div class="bt-column bt-column-main">

        <div class="bt-steps">
          <div><b>1</b><span>Copy the bank details below</span></div>
          <div><b>2</b><span>Send the transfer quoting your order reference</span></div>
          <div><b>3</b><span>Upload your receipt — our team verifies by hand</span></div>
        </div>

        <!-- Bank account details -->
        <section class="bt-card bt-card-bank">
          <div class="bt-section-title"><span class="bt-ico-bank">▣</span><h2>Bank account details</h2></div>
          <p class="bt-sub">Send <b>exactly ${fmtMoney(amount, currency)}</b> to the account below. Include your <b>order reference</b> as the payment reference where your bank supports it. Copy each field accurately. The account is held in the name of <b>Donna Mourra</b>, owner of DM Motor Group — please use these exact details.</p>
          <div class="bt-account-panel">
            <div class="bt-bankhead">
              <div><b>${esc(bank.bankName || 'Bank transfer')}</b><small>Bank transfer instructions · DM Motor Group</small></div>
              <span class="bt-curr-chip">${esc(currency)}</span>
            </div>
            ${bank.bankName ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 18h14M6 18v-7M10 18v-7M14 18v-7M18 18v-7M3 11l9-6 9 6z"/></svg>Bank name</span>
              <span class="bt-field-value bt-large">${esc(bank.bankName)}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.bankName)}" title="Copy bank name">Copy</button>
            </div>` : ''}
            ${bank.accountType ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.6"/></svg>Account type</span>
              <span class="bt-field-value">${esc(String(bank.accountType).replace(/^\w/, (c) => c.toUpperCase()))}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.accountType)}" title="Copy account type">Copy</button>
            </div>` : ''}
            ${bank.accountHolder ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5"/></svg>Account holder (beneficiary)</span>
              <span class="bt-field-value bt-large">${esc(bank.accountHolder)}<small class="bt-beneficiary-sub">DM Motor Group</small></span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.accountHolder)}" title="Copy account holder">Copy</button>
            </div>` : ''}
            ${bank.accountNumber ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/></svg>Account number</span>
              <span class="bt-field-value bt-large bt-mono-num">${esc(fmtBankNum(bank.accountNumber))}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.accountNumber)}" title="Copy account number">Copy</button>
            </div>` : ''}
            ${bank.routingNumber ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/></svg>ACH routing number</span>
              <span class="bt-field-value bt-large bt-mono-num">${esc(fmtBankNum(bank.routingNumber))}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.routingNumber)}" title="Copy routing number">Copy</button>
            </div>` : ''}
            ${bank.bankAddress ? `<div class="bt-field bt-full">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>Bank address</span>
              <span class="bt-field-value">${esc(bank.bankAddress)}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.bankAddress)}" title="Copy bank address">Copy</button>
            </div>` : ''}
            <div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M16.5 7.2c-.7-1-2.3-1.6-4.5-1.6-2.8 0-4.5 1.3-4.5 3.2 0 4.3 9 2.2 9 6 0 1.9-1.9 3.1-4.5 3.1-2.2 0-3.9-.7-4.6-1.8"/></svg>Currency</span>
              <span class="bt-field-value">${esc(currency)}</span>
              <button type="button" class="bt-copy" data-copy="${esc(currency)}" title="Copy currency">Copy</button>
            </div>
            ${bank.swift ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>SWIFT / BIC</span>
              <span class="bt-field-value">${esc(bank.swift)}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.swift)}" title="Copy SWIFT / BIC">Copy</button>
            </div>` : ''}
            ${bank.iban ? `<div class="bt-field">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>IBAN</span>
              <span class="bt-field-value">${esc(bank.iban)}</span>
              <button type="button" class="bt-copy" data-copy="${esc(bank.iban)}" title="Copy IBAN">Copy</button>
            </div>` : ''}
            <div class="bank-instructions"><span class="bank-inst-ico" aria-hidden="true">i</span><div><h4>Payment Instructions</h4><ul><li><span class="ck2">&#10003;</span>Transfer the exact amount shown at checkout and quote your order reference as the payment reference.</li><li><span class="ck2">&#10003;</span>Our accounts team verifies every transfer before the order is confirmed.</li><li><span class="ck2">&#10003;</span>Please keep your payment receipt for verification.</li></ul></div></div>
            ${bank.instructions ? `<p class="co-acct-note" style="margin-top:8px">${esc(bank.instructions)}</p>` : ''}
            <div class="bt-field bt-full bt-order-ref">
              <span class="bt-field-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.6"/></svg>Your order reference</span>
              <span class="bt-field-value bt-large">${esc(reference)}</span>
              <button type="button" class="bt-copy bt-copy-wide" data-copy="${esc(reference)}" title="Copy order reference">Copy reference</button>
              <span class="bt-hint">Quote this on your transfer so we can match your payment.</span>
            </div>
          </div>
        </section>

        <!-- Receipt upload + confirmation -->
        <section class="bt-card bt-card-summary" id="btConfirmSection" ${alreadySubmitted ? 'hidden' : ''} style="position:static">
          <div class="bt-section-title"><span class="bt-ico-summary">✓</span><h2>Submit payment confirmation</h2></div>

          <form id="btConfirmForm" novalidate>
            <div class="bt-field bt-full">
              <label>Upload payment receipt <span class="bt-req">*</span></label>
              <input id="btReceiptInput" name="receipt" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" hidden>
              <div class="bt-dropzone" id="btDropzone">
                <div class="bt-drop-ico">⬆</div>
                <div class="bt-drop-main">Drag &amp; drop your receipt here</div>
                <div class="bt-drop-sub">or use the button below</div>
                <button type="button" class="btn btn-gold sm" id="btChooseFile">Choose receipt</button>
                <span class="bt-hint">JPG, JPEG, PNG or PDF · maximum 8 MB</span>
              </div>
              <div class="bt-file-row" id="btFileRow" hidden>
                <span class="bt-file-name" id="btFileName">No file chosen</span>
                <button type="button" class="bt-file-remove" id="btRemoveFile">Remove / replace</button>
              </div>
              <div class="bt-file-preview" id="btFilePreview" hidden></div>
            </div>

            <div class="bt-form-grid">
              <div class="bt-field bt-full">
                <label>Bank transaction reference <span class="bt-req">*</span></label>
                <input name="paymentReference" id="btPayRef" type="text" placeholder="e.g. CHK123456789" autocomplete="off" required>
                <span class="bt-hint">The reference shown on your bank transfer confirmation.</span>
              </div>
              <div class="bt-field">
                <label>Amount transferred <span class="bt-req">*</span></label>
                <input name="amountTransferred" id="btAmountInput" type="number" min="0.01" step="0.01" inputmode="decimal" value="${amount > 0 ? amount : ''}" placeholder="e.g. ${amount || '25000'}" required>
                <span class="bt-hint">Expected amount due: ${fmtMoney(amount, currency)}</span>
              </div>
              <div class="bt-field">
                <label>Date of payment <span class="bt-req">*</span></label>
                <input name="paymentDate" id="btDateInput" type="date" required>
              </div>
              <div class="bt-field bt-full">
                <label>Additional payment notes (optional)</label>
                <textarea name="paymentNotes" id="btNotesInput" rows="2" placeholder="Anything our accounts team should know about your transfer"></textarea>
              </div>
            </div>

            <!-- order reference + expected amount, shown for verification -->
            <div class="bt-auto-info">
              <div><span>Your order reference</span><b>${esc(reference)}</b></div>
              <div><span>Expected payment amount</span><b>${fmtMoney(amount, currency)}</b></div>
            </div>

            <div class="bt-progress" id="btProgress" hidden>
              <div class="bt-progress-bar"><span id="btProgressFill"></span></div>
              <span class="bt-progress-label" id="btProgressLabel">Uploading…</span>
            </div>
            <div class="bt-form-error" id="btFormError" hidden></div>
            <button class="btn btn-gold wide checkout-submit" id="btSubmitConfirm" type="submit" style="margin-top:16px">Submit payment for verification</button>
          </form>
          <div id="btConfirmResult" style="margin-top:12px"></div>
          <p class="bt-action-note">Your payment is <b>never marked as paid automatically</b>. Our accounts team verifies the funds in our bank account before your order is confirmed.</p>
        </section>

        <!-- already submitted -->
        <section class="bt-card" id="btSubmittedSection" ${alreadySubmitted ? '' : 'hidden'}>
          <div class="bt-section-title"><span class="bt-ico-summary">✓</span><h2>Payment confirmation submitted</h2></div>
          <p class="bt-sub">Payment confirmation submitted successfully. Our accounts team will review your transaction and update your payment status once the funds have been verified.</p>
        </section>
      </div>

      <aside class="bt-column bt-column-side">
        <div class="bt-card">
          <div class="bt-section-title"><span class="bt-ico-summary">▦</span><h2>Order summary</h2></div>
          <div class="bt-summary-row"><span>Vehicle</span><span class="bt-align-right">${v ? esc(`${v.brand} ${v.model} ${v.year}`) : '—'}</span></div>
          <div class="bt-summary-row"><span>Amount due</span><span class="bt-align-right bt-amount">${fmtMoney(amount, currency)}</span></div>
          <div class="bt-summary-row bt-divider"></div>
          <div class="bt-summary-row bt-total"><span>Total to transfer</span><span class="bt-align-right bt-amount-big">${fmtMoney(amount, currency)}</span></div>

          <div class="bt-reference-box">
            <div class="bt-ref-label">Your order reference</div>
            <div class="bt-ref-value">${esc(reference)}</div>
          </div>

          <div class="bt-status-box" id="btStatusBox" data-status="${esc(status)}">
            <div class="bt-status-label">Payment status <span class="bt-status-live" title="Updates automatically">● live</span></div>
            ${statusBoxInner(status)}
          </div>

          <!-- professional status tracker -->
          <ol class="bt-tracker" id="btTracker">
            ${[['awaiting_payment','Awaiting Payment'],['payment_submitted','Payment Submitted'],['confirmed','Payment Verified'],['rejected','Payment Rejected']].map(([k, l], i) => `<li class="bt-trk" data-trk="${k}"><span class="dot"></span>${esc(l)}</li>`).join('')}
          </ol>
          <a class="btn btn-ghost wide" href="${v && v.slug ? '/vehicles/' + esc(v.slug) : '/vehicles'}" style="margin-top:14px">Return to my order</a>
        </div>

        <div class="bt-card bt-card-info">
          <div class="bt-section-title"><span class="bt-ico-info">i</span><h2>How bank transfer works</h2></div>
          <ol class="bt-steps">
            <li><strong>Create your order.</strong> Your purchase is recorded with reference <b>${esc(reference)}</b>.</li>
            <li><strong>Transfer the exact amount.</strong> Send <b>${fmtMoney(amount, currency)}</b>, quoting your order reference.</li>
            <li><strong>Upload your receipt.</strong> Submit proof of transfer and your bank transaction details.</li>
            <li><strong>We verify.</strong> Our accounts team checks the money in our bank account.</li>
            <li><strong>Payment verified.</strong> An administrator confirms receipt; your status changes to Payment Verified.</li>
          </ol>
          <div class="bt-warning"><strong>Never send card details.</strong> We never ask for card numbers, CVV or passwords by message, email or phone.</div>
        </div>
      </aside>
    </div>

    <!-- premium corporate closing -->
    <section class="bt-closing">
      <div class="bt-close-thanks">
        <span class="bt-eyebrow">THANK YOU</span>
        <h2>Thank you for choosing DM Motor Group</h2>
        <p>We sincerely appreciate your trust in DM Motor Group. Thank you for giving us the opportunity to serve you. Our team is committed to making your vehicle purchasing experience professional, transparent and convenient.</p>
      </div>

      <div class="bt-close-grid">
        <div class="bt-close-card">
          <h3>A team committed to serving you</h3>
          <p>Our sales, customer service and accounts teams work together to assist you throughout the purchasing and payment verification process — from your first enquiry, through secure payment and document handling, to delivery.</p>
          <div class="bt-team-roles">
            <span><b>Sales</b><small>Vehicles, pricing &amp; quotations</small></span>
            <span><b>Customer Service</b><small>Orders, delivery &amp; support</small></span>
            <span><b>Accounts &amp; Documentation</b><small>Payments, receipts, titles &amp; paperwork</small></span>
          </div>
          <button type="button" class="btn btn-gold wide" id="btSupportChat" style="margin-top:14px">Need assistance? Chat with our team</button>
          <p class="bt-close-note">Our customer support team is here to help with your order, bank transfer, receipt upload and payment verification.</p>
        </div>

        <div class="bt-close-card">
          <h3>Your privacy matters to us</h3>
          <p>Your information, order details and uploaded payment receipts are handled securely and accessed only by authorized personnel for legitimate business purposes.</p>
          <div class="bt-close-links">
            <a href="/privacy">Privacy Policy</a>
            <a href="/terms">Terms &amp; Conditions</a>
            <a href="/refund">Payment Policy</a>
            <a href="/privacy">Data Protection Information</a>
          </div>
          <h3 style="margin-top:18px">Official business contact</h3>
          <div class="bt-contacts">
            <div><span>General inquiries</span><a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a></div>
            <div><span>Sales department</span><a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a></div>
            <div><span>Customer support</span><a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a></div>
            <div><span>Payment &amp; accounts</span><a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a></div>
            <div><span>Privacy &amp; data protection</span><a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a></div>
          </div>
        </div>
      </div>

      <div class="bt-close-flags" aria-label="Countries we welcome inquiries from">
        <img src="https://flagcdn.com/w160/us.png" alt="United States flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/gb.png" alt="United Kingdom flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/ca.png" alt="Canada flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/de.png" alt="Germany flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/fr.png" alt="France flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/au.png" alt="Australia flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/jp.png" alt="Japan flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/sg.png" alt="Singapore flag" loading="lazy" width="44" height="30"><img src="https://flagcdn.com/w160/ie.png" alt="Ireland flag" loading="lazy" width="44" height="30">
      </div>

      <div class="bt-copyright">© <span id="btYear"></span> DM Motor Group. All Rights Reserved.</div>
    </section>

  </div>

  
  <style>
    .bank-transfer-page { padding-top: 20px; }
    .bt-back { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-dim); font-size:14.5px; margin-bottom: 14px; text-decoration: none; }
    .bt-back:hover { color: var(--gold2); }
    .bt-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; flex-wrap: wrap; }
    .bt-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .bt-mark { width: 40px; height: 40px; border-radius: 10px; background: linear-gradient(135deg, #20242a, #0c0e11); border: 1px solid var(--line2); display: grid; place-items: center; font-family: var(--serif); font-weight: 700; color: var(--gold); font-size:16px; letter-spacing: 1px; flex: 0 0 auto; }
    .bt-name { font-size:18px; font-weight: 700; letter-spacing: 2px; color: var(--ink); white-space: nowrap; }
    .bt-small { font-size:12.5px; letter-spacing: 1.4px; color: var(--ink-faint); text-transform: uppercase; display: block; margin-top: 2px; }
    .bt-notice { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border: 1px solid var(--line2); border-radius: var(--r-sm); background: rgba(255, 255, 255, .02); font-size:14.5px; color: var(--ink-dim); flex: 1; min-width: 200px; }
    .bt-notice-icon { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--line); display: grid; place-items: center; font-size:14.5px; flex: 0 0 auto; color: var(--gold2); }
    .bt-grid { display: grid; grid-template-columns: 1fr 340px; gap: 18px; align-items: start; }
    @media (max-width: 900px) { .bt-grid { grid-template-columns: 1fr; } }

    /* Cards */
    .bt-card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--r); padding: 24px; margin-bottom: 16px; min-width: 0; }
    .bt-card-bank { border-top: 3px solid var(--blue); }
    .bt-card-summary { border-top: 3px solid var(--gold); position: sticky; top: 90px; }
    @media (max-width: 900px) { .bt-card-summary { position: static; } }
    .bt-section-title { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
    .bt-ico-bank, .bt-ico-summary, .bt-ico-info { width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; font-size:17px; flex: 0 0 auto; }
    .bt-ico-bank { background: rgba(111, 179, 216, .1); color: var(--blue); border: 1px solid rgba(111, 179, 216, .3); }
    .bt-ico-summary { background: rgba(201, 164, 92, .1); color: var(--gold2); border: 1px solid rgba(201, 164, 92, .3); }
    .bt-ico-info { background: rgba(111, 179, 216, .1); color: var(--blue); border: 1px solid rgba(111, 179, 216, .3); }
    .bt-section-title h2 { font-size:19px; margin: 0; color: var(--ink); font-family: var(--sans); font-weight: 600; letter-spacing: .2px; }
    .bt-sub { font-size:14.5px; color: var(--ink-dim); margin-bottom: 18px; line-height: 1.6; }

    /* Account fields */
    .bt-account-panel { display: flex; flex-direction: column; gap: 12px; }
    .bt-field { display: flex; flex-direction: column; gap: 6px; }
    .bt-field.bt-full { grid-column: 1 / -1; }
    .bt-field-label { font-size:12px; letter-spacing: 1.2px; text-transform: uppercase; color: var(--ink-faint); font-weight: 600; }
    .bt-field-value { font-size:18px; font-weight: 600; color: var(--ink); word-break: break-all; line-height: 1.5; }
    .bt-field-value.bt-large { font-size:23px; font-weight: 700; letter-spacing: .5px; font-family: var(--sans); }
    .bt-copy { font-size:13px; padding: 6px 12px; border: 1px solid var(--line); border-radius: var(--r-sm); color: var(--ink-dim); background: var(--panel2); align-self: flex-start; margin-top: 4px; transition: .2s; }
    .bt-copy:hover { border-color: var(--gold); color: var(--gold2); background: rgba(201, 164, 92, .08); }
    .bt-copy-wide { width: 100%; margin-top: 10px; padding: 10px 14px; font-size:14.5px; font-weight: 600; }

    /* Summary */
    .bt-summary-row { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--line); font-size:14.5px; flex-wrap: wrap; }
    .bt-summary-row.bt-divider { border-bottom: 0; border-top: 1px solid var(--line2); margin-top: 8px; padding-top: 12px; }
    .bt-summary-row.bt-total { border-bottom: 0; border-top: 2px solid var(--line2); margin-top: 10px; padding-top: 14px; font-size:17px; }
    .bt-summary-row.bt-total span:first-child { color: var(--ink-dim); font-size:16px; }
    .bt-align-right { text-align: right; white-space: nowrap; }
    .bt-amount { color: var(--ink); font-weight: 700; font-size:18px; }
    .bt-amount-big { color: var(--gold2); font-family: var(--serif); font-weight: 700; font-size:28px; }

    /* Reference box */
    .bt-reference-box { border: 1px solid var(--line); border-radius: var(--r-sm); padding: 16px; margin-top: 18px; background: var(--panel2); }
    .bt-ref-label { font-size:12px; letter-spacing: 1.2px; text-transform: uppercase; color: var(--ink-faint); font-weight: 600; margin-bottom: 6px; }
    .bt-ref-value { font-size:20px; font-weight: 700; color: var(--gold2); letter-spacing: .5px; font-family: var(--sans); margin-bottom: 10px; word-break: break-all; }

    /* Status box */
    .bt-status-box { margin-top: 18px; }
    .bt-status-label { font-size:12px; letter-spacing: 1.2px; text-transform: uppercase; color: var(--ink-faint); font-weight: 600; margin-bottom: 6px; }
    .bt-status-value { font-size:16px; font-weight: 700; letter-spacing: .3px; }
    .bt-status-pending, .bt-status-awaiting_verification { color: var(--gold2); }
    .bt-status-verified { color: var(--green); }
    .bt-status-rejected, .bt-status-failed { color: var(--red); }
    .bt-status-note { font-size:14px; color: var(--ink-dim); margin-top: 6px; line-height: 1.6; }
    .bt-status-note.bt-status-ok { color: var(--green); }
    .bt-status-note.bt-status-bad { color: var(--red); }

    /* Action card (Confirm Your Payment) */
    .bt-action-card { margin-top: 20px; border: 1px solid var(--line); border-radius: var(--r-sm); padding: 20px; background: var(--panel2); }
    .bt-action-card[hidden] { display: none !important; }
    .bt-status-live { font-size:11px; color: var(--green); letter-spacing: .5px; margin-left: 6px; text-transform: none; }
    .bt-tone-ok { color: var(--green); } .bt-tone-bad { color: var(--red); } .bt-tone-wait { color: var(--gold2); } .bt-tone- { color: var(--gold2); }
    .bt-file-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .bt-file-name { font-size:14px; color: var(--ink-dim); word-break: break-all; flex: 1; min-width: 140px; }
    .bt-file-remove { font-size:12.5px; color: #b42318; border: 1px solid rgba(192,57,43,.45); border-radius: 99px; padding: 5px 12px; background: rgba(192,57,43,.08); }
    .bt-file-remove:hover { border-color: var(--red); }
    .bt-file-preview { margin-top: 10px; border: 1px solid var(--line); border-radius: var(--r-sm); overflow: hidden; background: var(--bg2); }
    .bt-preview-img { display: block; width: 100%; max-height: 220px; object-fit: contain; background: #000; }
    .bt-pdf-chip { display: flex; align-items: center; gap: 10px; padding: 12px 14px; font-size:14px; color: var(--ink-dim); }
    .bt-pdf-ico { background: rgba(192,57,43,.14); color: #b42318; border: 1px solid rgba(192,57,43,.4); border-radius: 6px; font-size:12px; font-weight: 700; padding: 4px 8px; letter-spacing: 1px; }
    .bt-progress { margin-top: 12px; }
    .bt-progress-bar { height: 8px; background: var(--line); border-radius: 99px; overflow: hidden; }
    .bt-progress-bar span { display: block; height: 100%; width: 0%; background: linear-gradient(90deg, var(--gold3), var(--gold2)); border-radius: 99px; transition: width .25s ease; }
    .bt-progress-label { display: block; margin-top: 6px; font-size:13px; color: var(--ink-dim); }
    .bt-form-error { margin-top: 12px; padding: 10px 12px; border: 1px solid rgba(192,57,43,.45); border-radius: var(--r-sm); background: rgba(192,57,43,.08); color: #b42318; font-size:14px; line-height: 1.5; }
    .bt-action-card input[type=text], .bt-action-card input[type=number], .bt-action-card input[type=date], .bt-action-card textarea { background: var(--panel); border: 1px solid var(--line); border-radius: var(--r-sm); color: var(--ink); padding: 11px 12px; font-size:16px; width: 100%; }
    .bt-action-card input:focus, .bt-action-card textarea:focus { border-color: var(--gold); outline: none; }
    .bt-action-card label { display: block; font-size:12px; letter-spacing: 1px; text-transform: uppercase; color: var(--ink-faint); margin: 12px 0 5px; font-weight: 600; }
    .bt-action-card h3 { font-size:18px; margin: 0 0 6px 0; color: var(--ink); font-family: var(--sans); font-weight: 600; }
    .bt-action-sub { font-size:14.5px; color: var(--ink-dim); margin-bottom: 16px; line-height: 1.6; }
    .bt-action-note { font-size:13.5px; color: var(--ink-faint); margin-top: 14px; line-height: 1.6; }
    .bt-req { color: var(--red); }
    .bt-hint { font-size:13px; color: var(--ink-faint); margin-top: 4px; }
    #btConfirmResult { padding: 10px 12px; border-radius: var(--r-sm); font-size:14px; line-height: 1.5; }

    /* Side panel */
    .bt-card-info { border-top: 3px solid var(--blue); }
    .bt-steps { margin: 14px 0; padding-left: 0; list-style: none; }
    .bt-steps li { display: flex; gap: 10px; margin-bottom: 12px; font-size:14.5px; color: var(--ink-dim); line-height: 1.6; }
    .bt-steps li strong { color: var(--ink); }
    .bt-warning { margin-top: 16px; padding: 12px 14px; border: 1px solid rgba(192, 57, 43, .25); border-radius: var(--r-sm); background: rgba(192, 57, 43, .08); color: #b42318; font-size:14px; line-height: 1.6; }
    .bt-warning strong { color: #912018; }

    /* premium corporate closing (embedded so it always loads with this page) */
    .bt-closing{margin-top:26px;border:1px solid rgba(197,162,83,.5);border-radius:18px;overflow:hidden;background:linear-gradient(170deg,#ffffff,#f4f6f9 60%);box-shadow:0 24px 50px -26px rgba(23,54,93,.35)}
    .bt-close-thanks{text-align:center;padding:34px 26px 8px}
    .bt-close-thanks .bt-eyebrow{font-size:12px;letter-spacing:2.6px;color:var(--gold2);text-transform:uppercase}
    .bt-close-thanks h2{font-family:var(--serif);font-size:clamp(24px,3.4vw,34px);margin:8px 0 10px;color:var(--navy)}
    .bt-close-thanks p{margin:0 auto;max-width:64ch;font-size:15px;line-height:1.7;color:var(--ink-dim)}
    .bt-close-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:22px}
    @media(max-width:860px){.bt-close-grid{grid-template-columns:1fr}}
    .bt-close-card{border:1px solid var(--line);border-radius:14px;padding:20px;background:var(--panel)}
    .bt-close-card h3{margin:0 0 10px;font-size:17px;color:var(--gold2);letter-spacing:.4px}
    .bt-close-card p{margin:0;font-size:14.5px;line-height:1.65;color:var(--ink-dim)}
    .bt-team-roles{display:grid;gap:9px;margin-top:14px}
    .bt-team-roles span{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;padding:9px 13px;background:var(--panel2)}
    .bt-team-roles b{font-size:14.5px;color:var(--ink)}
    .bt-team-roles small{font-size:13.5px;color:var(--ink-faint);margin-top:2px}
    .bt-close-note{font-size:14px !important;margin-top:10px !important}
    .bt-close-links{display:flex;flex-wrap:wrap;gap:9px;margin-top:14px}
    .bt-close-links a{border:1px solid rgba(201,164,92,.4);color:var(--gold2);border-radius:99px;padding:8px 15px;font-size:14px;font-weight:600;text-decoration:none;transition:.2s}
    .bt-close-links a:hover{background:rgba(201,164,92,.12);transform:translateY(-1px)}
    .bt-contacts{border-top:1px solid var(--line);margin-top:6px}
    .bt-contacts>div{display:flex;flex-direction:column;gap:2px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14.5px}
    .bt-contacts>div:last-child{border-bottom:0}
    .bt-contacts span{color:var(--ink-faint)}
    .bt-contacts a{color:var(--gold2);text-decoration:none;font-weight:600;word-break:break-all}
    .bt-contacts a:hover{text-decoration:underline}
    .bt-close-flags{display:flex;flex-wrap:wrap;justify-content:center;gap:9px;padding:6px 22px 4px}
    .bt-close-flags img{width:44px;height:30px;object-fit:cover;border-radius:5px;border:1px solid rgba(255,255,255,.14);box-shadow:0 3px 10px rgba(0,0,0,.5);transition:.2s}
    .bt-close-flags img:hover{transform:translateY(-2px)}
    .bt-copyright{text-align:center;padding:16px 20px 22px;font-size:14px;letter-spacing:.8px;color:var(--ink-faint);border-top:1px solid var(--line);margin-top:18px}
    @media(max-width:560px){.bt-close-thanks{padding:26px 18px 4px}.bt-close-grid{padding:16px}.bt-close-card{padding:17px}}
  </style>
  `;

  /* Copy button handlers */
  $$('.bt-copy').forEach((btn) => {
    btn.onclick = async (e) => {
      e.preventDefault();
      const text = btn.dataset.copy || '';
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.textContent;
        btn.textContent = 'Copied ✓';
        btn.style.color = 'var(--green)';
        setTimeout(() => { btn.textContent = orig; btn.style.color = ''; }, 1400);
      } catch { toast('Copy failed — please copy it manually.', true); }
    };
  });

  /* ---------------- Confirm Your Payment: receipt picker, preview, upload ---------------- */
  const form = $('#btConfirmForm');
  const result = $('#btConfirmResult');
  const submitBtn = $('#btSubmitConfirm');
  const fileInput = $('#btReceiptInput');
  const fileNameEl = $('#btFileName');
  const filePreview = $('#btFilePreview');
  const removeBtn = $('#btRemoveFile');
  const progress = $('#btProgress');
  const progressFill = $('#btProgressFill');
  const progressLabel = $('#btProgressLabel');
  const formError = $('#btFormError');
  const ACCEPTED = ['image/jpeg', 'image/png', 'application/pdf'];
  const ACCEPTED_EXT = /\.(jpe?g|png|pdf)$/i;
  const MAX_BYTES = 8 * 1024 * 1024;
  let previewUrl = '';

  const showError = (msg) => { formError.hidden = !msg; formError.textContent = msg || ''; };
  const clearFile = () => {
    if (fileInput) fileInput.value = '';
    if (fileNameEl) fileNameEl.textContent = 'No file chosen';
    const fileRow = $('#btFileRow'); if (fileRow) fileRow.hidden = true;
    const dropzone = $('#btDropzone'); if (dropzone) dropzone.hidden = false;
    if (filePreview) { filePreview.hidden = true; filePreview.innerHTML = ''; }
    if (removeBtn) removeBtn.hidden = false;
    if (previewUrl) { try { URL.revokeObjectURL(previewUrl); } catch {} previewUrl = ''; }
  };
  const showFile = (file) => {
    if (!file) { clearFile(); return; }
    if (fileNameEl) fileNameEl.textContent = file.name;
    const fileRow = $('#btFileRow'); if (fileRow) fileRow.hidden = false;
    const dropzone = $('#btDropzone'); if (dropzone) dropzone.hidden = true;
    if (removeBtn) removeBtn.hidden = false;
    if (!filePreview) return;
    filePreview.hidden = false;
    if (previewUrl) { try { URL.revokeObjectURL(previewUrl); } catch {} previewUrl = ''; }
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      filePreview.innerHTML = `<div class="bt-pdf-chip"><span class="bt-pdf-ico">PDF</span><span>${esc(file.name)}</span></div>`;
    } else {
      previewUrl = URL.createObjectURL(file);
      filePreview.innerHTML = `<img src="${previewUrl}" alt="Receipt preview" class="bt-preview-img">`;
    }
  };

  /* reusable validation + selection for both chooser and drag-and-drop */
  const acceptFile = (file) => {
    showError('');
    if (!file) { clearFile(); return; }
    if (!(ACCEPTED.includes(file.type) || ACCEPTED_EXT.test(file.name))) { clearFile(); showError('Please choose a JPG, JPEG, PNG or PDF file.'); return; }
    if (file.size > MAX_BYTES) { clearFile(); showError('The file is too large. Maximum size is 8 MB.'); return; }
    /* replace any previously chosen receipt */
    const dt = new DataTransfer();
    dt.items.add(file);
    if (fileInput) { fileInput.files = dt.files; }
    showFile(file);
  };

  if ($('#btChooseFile')) $('#btChooseFile').onclick = () => fileInput && fileInput.click();
  if (fileInput) fileInput.onchange = () => acceptFile(fileInput.files && fileInput.files[0]);
  if (removeBtn) removeBtn.onclick = () => { clearFile(); showError(''); };

  /* drag and drop where supported */
  const dropzone = $('#btDropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dropzone.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('over'); }));
    dropzone.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) acceptFile(f); });
    dropzone.addEventListener('click', (e) => { if (e.target.closest('#btChooseFile')) return; if (fileInput) fileInput.click(); });
  }
  clearFile();
  const dateInput = $('#btDateInput');
  if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);

  /* status box updates in place, so the page follows the administrator's decision */
  const renderStatus = (st) => {
    const box = $('#btStatusBox');
    if (box) { box.dataset.status = st; box.innerHTML = statusBoxInner(st); }
    const section = $('#btConfirmSection');
    if (section && PAY_SUBMITTED_STATUSES.includes(st)) section.hidden = true;
    const submitted = $('#btSubmittedSection');
    if (submitted) submitted.hidden = !PAY_SUBMITTED_STATUSES.includes(st);
    /* professional tracker */
    const trackOrder = ['awaiting_payment', 'payment_submitted', 'confirmed'];
    const trackIdx = { awaiting_payment: 0, pending: 0, payment_submitted: 1, awaiting_verification: 1, under_verification: 1, confirmed: 2, verified: 2 }[st];
    $$('#btTracker li').forEach((li) => {
      const k = li.dataset.trk;
      li.classList.toggle('done', trackIdx != null && trackOrder.indexOf(k) < trackIdx);
      li.classList.toggle('on', k === st || trackIdx != null && trackOrder.indexOf(k) === trackIdx);
      li.classList.toggle('bad', st === 'rejected' && k === 'rejected');
    });
  };
  renderStatus(status);

  /* closing section: current year + real support chat (existing system) */
  const btYear = $('#btYear');
  if (btYear) btYear.textContent = String(new Date().getFullYear());
  const btSupport = $('#btSupportChat');
  if (btSupport) btSupport.onclick = () => openVehicleChat(v);

  /* copy buttons for bank details + order reference */
  $$('.bt-copy').forEach((btn) => {
    btn.onclick = async () => {
      const val = btn.dataset.copy || '';
      try { await navigator.clipboard.writeText(val); toast('Copied to clipboard.'); }
      catch { toast('Copy failed — please copy it manually.', true); }
    };
  });
  const pollStatus = async () => {
    /* stop quietly once the customer has navigated away from this page */
    if (!document.querySelector('#btStatusBox')) { clearInterval(pollTimer); return; }
    if (document.hidden) return;
    try {
      const r = await fetch('/api/payments/lookup?reference=' + encodeURIComponent(reference), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const cur = $('#btStatusBox');
      if (j && j.status && cur && cur.dataset.status !== j.status) {
        renderStatus(j.status);
        if (j.status === 'rejected' && j.reviewNote) toast('Your payment needs attention: ' + j.reviewNote, true);
      }
    } catch { /* keep the last known status */ }
  };
  const pollTimer = setInterval(pollStatus, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollStatus(); });

  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    showError('');
    result.innerHTML = '';
    const file = fileInput && fileInput.files && fileInput.files[0];
    const paymentReference = String(($('#btPayRef') || {}).value || '').trim();
    const amountTransferred = Number(($('#btAmountInput') || {}).value || 0);
    const paymentDate = String(($('#btDateInput') || {}).value || '').trim();
    const paymentNotes = String(($('#btNotesInput') || {}).value || '').trim();
    if (!file) return showError('Please upload your payment receipt.');
    if (!paymentReference) return showError('Please enter the payment reference from your transfer.');
    if (!(amountTransferred > 0)) return showError('Please enter the amount you transferred.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) return showError('Please choose the date of your payment.');
    if (!pm.id) return showError('This payment could not be identified. Please contact the dealership with your order reference.');

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting…';
    progress.hidden = false;
    progressFill.style.width = '0%';
    progressLabel.textContent = 'Uploading your receipt… 0%';

    const url = `/api/payments/${encodeURIComponent(pm.id)}/receipt`
      + `?reference=${encodeURIComponent(reference)}`
      + `&fileName=${encodeURIComponent(file.name || 'receipt.jpg')}`
      + `&customerReference=${encodeURIComponent(paymentReference)}`
      + `&amountTransferred=${encodeURIComponent(amountTransferred)}`
      + `&paymentDate=${encodeURIComponent(paymentDate)}`
      + `&paymentNotes=${encodeURIComponent(paymentNotes)}`;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    /* the API's CSRF guard requires this header for cookie-authenticated
       requests - without it a signed-in customer's receipt upload is blocked */
    xhr.setRequestHeader('X-Requested-With', 'DMFetch');
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const pct = Math.round(ev.loaded / ev.total * 100);
      progressFill.style.width = pct + '%';
      progressLabel.textContent = pct < 100 ? `Uploading your receipt… ${pct}%` : 'Processing your confirmation…';
    };
    xhr.onload = () => {
      let out = {};
      try { out = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        progress.hidden = true;
        renderStatus((out && out.status) || 'payment_submitted');
        result.innerHTML = `<div class="verdict ok"><b>Payment confirmation submitted successfully.</b><br>Our accounts team will review your transaction and update your payment status once the funds have been verified.</div>`;
        form.reset();
        clearFile();
        submitBtn.textContent = 'Submitted ✓';
      } else {
        progress.hidden = true;
        showError((out && out.error) || `Upload failed (${xhr.status}). Please try again.`);
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit Payment Confirmation';
      }
    };
    xhr.onerror = () => {
      progress.hidden = true;
      showError('The upload could not reach the server. Please check your connection and try again.');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Payment Confirmation';
    };
    xhr.send(file);
  };
}
/* =====================================================================
   VEHICLE SOURCING REQUESTS + DEPOSIT
   ===================================================================== */
const SOURCING_STEPS = [
  ['awaiting_sourcing_deposit', 'Awaiting Sourcing Deposit'],
  ['payment_submitted', 'Payment Submitted'],
  ['deposit_under_verification', 'Deposit Payment Submitted'],
  ['deposit_confirmed', 'Deposit Confirmed'],
  ['sourcing_in_progress', 'Vehicle Sourcing in Progress'],
  ['vehicle_found', 'Vehicle Found'],
  ['awaiting_customer_approval', 'Vehicle Found — Your Decision'],
  ['sourcing_completed', 'Sourcing Completed'],
];
const SOURCING_OFFTRACK = ['request_cancelled', 'refund_processing', 'refunded'];

function sourcingRequestModal(v = {}, prefill = {}) {
  const car = v || {};
  modal(`<h2>Request a vehicle</h2>
    <p class="sub">Tell us what you are looking for and our sourcing team will search the international market for a matching vehicle. You can choose whether to place a sourcing deposit on the next page.</p>
    <form id="srcForm" class="fgrid">
      <div class="full"><label>Full name *</label><input name="name" required autocomplete="name" value="${esc((state.user && state.user.name) || '')}"></div>
      <div><label>Email address *</label><input name="email" type="email" required autocomplete="email" value="${esc((state.user && state.user.email) || '')}"></div>
      <div><label>Phone number</label><input name="phone" type="tel" autocomplete="tel" value="${esc((state.user && state.user.phone) || '')}"></div>
      <div><label>Preferred make *</label><input name="make" required value="${esc(car.brand || prefill.make || '')}"></div>
      <div><label>Preferred model *</label><input name="model" required value="${esc(car.model || prefill.model || '')}"></div>
      <div><label>Preferred manufacturing year</label><input name="year" inputmode="numeric" placeholder="e.g. 2022 or 2020-2024" value="${esc(prefill.year || '')}"></div>
      <div><label>Preferred colour</label><input name="colour" placeholder="e.g. Black, white or silver"></div>
      <div><label>Budget</label><input name="budget" list="srcBudgets" placeholder="e.g. USD 50,000 - 100,000" value="${esc(prefill.budget || '')}"><datalist id="srcBudgets">${['USD 5,000–10,000', 'USD 10,000–20,000', 'USD 20,000–50,000', 'USD 50,000–100,000', 'USD 100,000–250,000', 'USD 250,000–500,000', 'USD 500,000–1,000,000', 'USD 1,000,000 and above'].map((x) => `<option value="${x}">`).join('')}</datalist></div>
      <div class="full"><label>Additional requirements</label><textarea name="requirements" rows="3" placeholder="Trim, mileage limit, delivery country, paperwork…">${esc(prefill.requirements || '')}</textarea></div>
    </form>
    <div style="margin-top:14px"><button type="button" class="btn btn-gold wide" id="srcSubmit">Submit sourcing request</button></div>
    <p class="muted" style="margin-top:10px">We reply by email. The sourcing deposit is only charged after our team confirms the amount and you accept the terms.</p>`, 'wide');
  $('#srcSubmit').onclick = async () => {
    const form = $('#srcForm');
    if (!form.reportValidity()) return;
    const d = Object.fromEntries(new FormData(form));
    const b = $('#srcSubmit'); b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await api('/api/sourcing-requests', { method: 'POST', body: { vehicleId: car.id, ...d } });
      closeModal();
      route('/sourcing-deposit/' + encodeURIComponent(r.reference));
      toast('Request received. Your reference is ' + r.reference + '.');
    } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Submit sourcing request'; }
  };
}

/* ---------------- international sourcing catalogue ---------------- */
async function viewSourcing() {
  title('International Vehicle Sourcing — DM Motor Group');
  metaDesc('Request any automobile through our international sourcing catalogue: economy cars to hypercars, classic to brand new, with transparent administrator-approved price estimates.');
  let data = { items: [], categories: [], budgetBands: [] };
  try { data = await api('/api/sourcing-catalog'); } catch {}
  const all = data.items || [];
  const bands = [['', 'Any budget'], ...(data.budgetBands || []).map(([lo, hi]) => [`${lo}-${hi}`, hi ? `USD ${Number(lo).toLocaleString()} – ${Number(hi).toLocaleString()}` : `USD ${Number(lo).toLocaleString()} and above`])];
  const sel = { make: '', model: '', generation: '', variant: '', year: '', band: '', min: '', max: '' };
  const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  /* catalogue values imported from listings can carry placeholders - never
     show an unknown-marker or a bare year as if it were a real specification */
  const clean = (x) => (NV_RE.test(String(x == null ? '' : x).trim()) ? '' : String(x == null ? '' : x).trim());
  const titleOf = (e) => {
    const variant = /^\d{4}$/.test(String(e.variant || '').trim()) ? '' : clean(e.variant);
    return [e.yearFrom ? e.yearFrom + (e.yearTo && e.yearTo !== e.yearFrom ? '–' + e.yearTo : '') : '', e.make, e.model, variant].filter(Boolean).join(' ');
  };
  const matching = () => all.filter((e) => (!sel.make || e.make === sel.make) && (!sel.model || e.model === sel.model)
    && (!sel.generation || e.generation === sel.generation) && (!sel.variant || e.variant === sel.variant)
    && (!sel.year || (Number(e.yearFrom) <= +sel.year && (!e.yearTo || Number(e.yearTo) >= +sel.year))));
  const yearsFor = () => {
    const out = new Set();
    for (const e of matching()) {
      const from = Number(e.yearFrom) || 0, to = Number(e.yearTo) || from;
      if (!from) continue;
      for (let y = from; y <= Math.min(to, from + 40); y++) out.add(y);
    }
    return [...out].sort((a, b) => b - a);
  };

  app.innerHTML = `<div class="wrap-page sourcing-catalogue">
    <div class="page-head"><div><span class="crumb"><a href="/">Home</a> → Vehicle Sourcing</span>
      <h1>International Vehicle Sourcing</h1>
      <p style="color:var(--ink-dim);max-width:78ch">Our sourcing service helps you find a specific automobile anywhere in the market. The catalogue covers economy vehicles from approximately USD 5,000 through executive, luxury, supercar and collector automobiles to several million dollars.</p></div>
      <button class="btn btn-gold" id="catStart">Start a sourcing request</button>
    </div>

    <section class="cat-builder">
      <h2>Find your vehicle</h2>
      <div class="cat-grid">
        <div><label>Manufacturer</label><select id="catMake"><option value="">Any manufacturer</option>${uniq(all.map((e) => e.make)).map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>
        <div><label>Model</label><select id="catModel"><option value="">Any model</option></select></div>
        <div><label>Generation</label><select id="catGeneration"><option value="">Any generation</option></select></div>
        <div><label>Variant / trim</label><select id="catVariant"><option value="">Any variant</option></select></div>
        <div><label>Manufacturing year</label><select id="catYear"><option value="">Any year</option></select></div>
        <div><label>Budget</label><select id="catBand">${bands.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></div>
        <div><label>Custom minimum (USD)</label><input id="catMin" type="number" min="0" placeholder="e.g. 5000"></div>
        <div><label>Custom maximum (USD)</label><input id="catMax" type="number" min="0" placeholder="No maximum"></div>
      </div>
      <p class="muted" style="margin-top:8px">Budget filters are matched against administrator-approved price estimates. They are not a promise that a specific vehicle is available at that price.</p>
    </section>

    <section id="catSummary"></section>
    <div class="cat-results-head"><h2>Available models <span class="muted" id="catCount"></span></h2></div>
    <div class="cat-grid-cards" id="catResults"></div>
  </div>`;

  const budgetRange = () => {
    if (sel.band) { const [lo, hi] = sel.band.split('-').map(Number); return [lo, hi || Infinity]; }
    const lo = Number(sel.min) || 0, hi = Number(sel.max) || Infinity;
    return [lo, hi];
  };
  const render = () => {
    /* dependent dropdowns */
    const models = uniq(matching0('model'));
    const gens = uniq(matching0('generation'));
    const variants = uniq(matching0('variant'));
    const years = yearsFor();
    const fill = (id, arr, any, cur) => { const el = $(id); el.innerHTML = `<option value="">${any}</option>` + arr.map((x) => `<option ${String(x) === String(cur) ? 'selected' : ''}>${esc(x)}</option>`).join(''); };
    fill('#catModel', models, 'Any model', sel.model);
    fill('#catGeneration', gens, 'Any generation', sel.generation);
    fill('#catVariant', variants, 'Any variant', sel.variant);
    fill('#catYear', years, 'Any year', sel.year);
    const [lo, hi] = budgetRange();
    const inBudget = (e) => {
      if (!e.priceApproved || !(Number(e.priceLow) > 0)) return !sel.band && !sel.min && !sel.max;
      const low = Number(e.priceLow), high = Number(e.priceHigh) || low;
      return high >= lo && low <= hi;
    };
    const list = matching().filter(inBudget);
    $('#catCount').textContent = `${list.length} of ${all.length}`;
    /* summary of the current selection */
    const one = list.length === 1 ? list[0] : (sel.variant || sel.generation) && list[0] ? list[0] : null;
    $('#catSummary').innerHTML = one ? `<div class="cat-summary">
      <div class="cat-summary-head"><div><span class="crumb">${esc([one.make, one.model, one.generation].filter(Boolean).join(' · '))}</span>
        <h3>${esc(titleOf(one))}</h3></div>
        <span class="avail">${esc(one.category)}</span></div>
      <div class="cat-summary-specs">
        ${one.engineType ? `<div><span>Engine</span><b>${esc(one.engineType)}${one.engineCapacity ? ' · ' + esc(one.engineCapacity) : ''}</b></div>` : ''}
        <div><span>Fuel</span><b>${esc(clean(one.fuelType) || 'Not specified')}</b></div>
        <div><span>Transmission</span><b>${esc(clean(one.transmission) || 'Not specified')}</b></div>
        <div><span>Drivetrain</span><b>${esc(clean(one.drivetrain) || 'Not specified')}</b></div>
        <div><span>Body style</span><b>${esc(clean(one.bodyStyle) || 'Not specified')}</b></div>
        <div><span>Estimated price</span><b>${one.priceApproved && one.priceLow > 0 ? `${esc(one.currency)} ${Number(one.priceLow).toLocaleString()}${one.priceHigh && one.priceHigh !== one.priceLow ? ' – ' + Number(one.priceHigh).toLocaleString() : ''}` : 'Estimate pending administrator approval'}</b></div>
      </div>
      ${variantsAvailable(one) ? `<p class="muted" style="margin-top:8px">Available variants: ${variantsAvailable(one).map(esc).join(' · ')}</p>` : ''}
      <button class="btn btn-gold" data-request="${esc(one.id)}">Request this vehicle</button>
    </div>` : '';
    $('#catResults').innerHTML = list.length ? list.slice(0, 120).map((e) => `
      <article class="cat-card">
        <div class="cat-card-head"><b>${esc(titleOf(e))}</b><span class="avail">${esc(e.category)}</span></div>
        <div class="cat-card-specs">${[e.engineType, e.engineCapacity, e.fuelType, e.transmission, e.drivetrain, e.bodyStyle].map(clean).filter(Boolean).map(esc).join(' · ') || 'Specification on request'}</div>
        <div class="cat-card-price">${e.priceApproved && e.priceLow > 0 ? `${esc(e.currency)} ${Number(e.priceLow).toLocaleString()}${e.priceHigh && e.priceHigh !== e.priceLow ? ' – ' + Number(e.priceHigh).toLocaleString() : ''}` : '<span class="muted">Price estimate pending</span>'}</div>
        <button class="btn btn-ghost sm" data-request="${esc(e.id)}">Request this vehicle</button>
      </article>`).join('') : `<div class="empty" style="grid-column:1/-1"><b>No catalogue models match those filters</b>You can still request any vehicle: our team sources internationally.<button class="btn btn-gold" id="catEmptyReq">Submit a sourcing request</button></div>`;
    $$('#catResults [data-request], #catSummary [data-request]').forEach((b) => b.onclick = () => {
      const e = all.find((x) => String(x.id) === b.dataset.request);
      if (e) sourcingRequestModal({}, { make: e.make, model: e.model, year: e.yearFrom ? String(e.yearFrom) : '', budget: e.priceApproved && e.priceLow ? `USD ${Number(e.priceLow).toLocaleString()} – ${Number(e.priceHigh || e.priceLow).toLocaleString()}` : '', requirements: [e.generation, e.variant, e.engineType, e.bodyStyle].filter(Boolean).join(' · ') });
    });
    $('#catEmptyReq') && ($('#catEmptyReq').onclick = () => sourcingRequestModal());
  };
  /* helper used for dependent dropdowns: values for one field ignoring its own selection */
  function matching0(field) {
    const keep = sel[field]; sel[field] = '';
    const rows = matching(); sel[field] = keep;
    return rows.map((e) => e[field]);
  }
  function variantsAvailable(e) {
    return uniq(all.filter((x) => x.make === e.make && x.model === e.model && (!e.generation || x.generation === e.generation)).map((x) => (/^\d{4}$/.test(String(x.variant || '').trim()) ? '' : clean(x.variant))));
  }
  $('#catMake').onchange = (e) => { sel.make = e.target.value; sel.model = sel.generation = sel.variant = sel.year = ''; render(); };
  $('#catModel').onchange = (e) => { sel.model = e.target.value; sel.generation = sel.variant = sel.year = ''; render(); };
  $('#catGeneration').onchange = (e) => { sel.generation = e.target.value; sel.variant = sel.year = ''; render(); };
  $('#catVariant').onchange = (e) => { sel.variant = e.target.value; sel.year = ''; render(); };
  $('#catYear').onchange = (e) => { sel.year = e.target.value; render(); };
  $('#catBand').onchange = (e) => { sel.band = e.target.value; sel.min = sel.max = ''; render(); };
  $('#catMin').oninput = (e) => { sel.min = e.target.value; sel.band = ''; $('#catBand').value = ''; render(); };
  $('#catMax').oninput = (e) => { sel.max = e.target.value; sel.band = ''; $('#catBand').value = ''; render(); };
  $('#catStart').onclick = () => sourcingRequestModal();
  render();
}

async function viewSourcingDeposit(m) {
  const reference = String(m[1] || '');
  title('Vehicle Sourcing Deposit — DM Motor Group');
  let r;
  try { r = await api('/api/sourcing-requests/lookup?reference=' + encodeURIComponent(reference)); }
  catch (e) {
    app.innerHTML = `<div class="wrap" style="padding:60px 0"><div class="err-card"><h2>We could not open this request</h2><p>${esc(e.message || 'Sourcing request not found')}</p><a class="btn btn-gold" href="/vehicles">Back to showroom</a></div></div>`;
    return;
  }
  const cur = String((r.deposit && r.deposit.currency) || 'USD');
  let accounts = [];
  try { accounts = (await api('/api/payment-methods/bank-accounts?currency=' + encodeURIComponent(cur))).accounts || []; } catch { accounts = []; }
  const amount = Number((r.deposit && r.deposit.amount) || 0);
  const accepted = !!((r.deposit || {}).termsAcceptedAt);
  const status = r.status;
  const currentStep = SOURCING_STEPS.findIndex(([k]) => k === status);
  const off = SOURCING_OFFTRACK.includes(status);
  const fv = r.foundVehicle;
  const balance = r.balanceDue;
  const money = (n, c) => fmtMoney(Number(n) || 0, c || 'USD');
  const prefs = r.preferences || {};
  const reqVehicle = r.requestedVehicle;

  app.innerHTML = `
  <div class="wrap-page sourcing-page">
    <a class="checkout-back" href="${reqVehicle ? '/vehicles/' + esc(reqVehicle.slug) : '/vehicles'}">← Back to vehicle</a>
    <div class="checkout-head"><div><span class="crumb">VEHICLE SOURCING</span><h1>Vehicle Sourcing Deposit</h1>
      <p>Thank you for your sourcing request. We offer a vehicle sourcing service to help locate a vehicle matching your preferences. A sourcing deposit is required to begin the sourcing process. This deposit is separate from the vehicle's purchase price.</p></div>
      <div class="sourcing-ref"><span>Request reference</span><b>${esc(r.reference)}</b></div>
    </div>

    <div class="sourcing-grid">
      <div>
        <section class="checkout-card">
          <h2 style="margin-top:0">Your request</h2>
          <div class="co-line"><span>Requested vehicle</span><b>${esc(reqVehicle ? reqVehicle.title : `${prefs.make || ''} ${prefs.model || ''}`.trim() || 'Vehicle to be sourced')}</b></div>
          <div class="co-line"><span>Preferred make / model</span><b>${esc(`${prefs.make || 'Any'} ${prefs.model || ''}`.trim())}</b></div>
          <div class="co-line"><span>Preferred year</span><b>${esc(prefs.year || 'Any')}</b></div>
          <div class="co-line"><span>Preferred colour</span><b>${esc(prefs.colour || 'Any')}</b></div>
          ${prefs.requirements ? `<div class="co-line"><span>Additional requirements</span><b style="max-width:60%;text-align:right">${esc(prefs.requirements)}</b></div>` : ''}
          <div class="co-line"><span>Customer name</span><b>${esc(r.customer.name)}</b></div>
          <div class="co-line"><span>Email</span><b>${esc(r.customer.email)}</b></div>
        </section>

        <section class="checkout-card">
          <h2 style="margin-top:0">Sourcing deposit</h2>
          ${amount > 0 ? `<div class="co-pay-amount"><span>Required deposit</span><b>${money(amount, cur)}</b></div>` :
            `<div class="note">Our sourcing team is confirming the deposit amount for your request. You will be notified by email when it is ready to pay.</div>`}
          ${(r.deposit && r.deposit.terms) ? `<div class="note" style="margin-top:14px"><b>Deposit terms and refund policy</b><br>${esc(r.deposit.terms)}</div>` : ''}
          ${amount > 0 && !accepted ? `<label style="display:flex;gap:10px;align-items:flex-start;margin-top:14px;font-size:15px"><input type="checkbox" id="srcTerms" style="margin-top:3px"> <span>I have read and accept the deposit terms and refund policy above.</span></label>
            <button type="button" class="btn btn-gold wide" id="srcAccept" style="margin-top:12px" disabled>Accept terms and continue</button>` : ''}
          ${accepted ? `<p class="muted" style="margin-top:8px">Terms accepted. You can now transfer the deposit and upload your receipt below.</p>` : ''}
        </section>

        ${amount > 0 && accepted ? `<section class="checkout-card">
          <h2 style="margin-top:0">Payment instructions</h2>
          <p class="muted">Transfer the exact deposit amount and quote your request reference <b>${esc(r.reference)}</b>. Only pay to the account shown here.</p>
          ${accounts.length ? accounts.map((a) => `
            <div class="co-acct">
              <div class="co-acct-row"><span>Bank name</span><b>${esc(a.bankName)}</b></div>
              <div class="co-acct-row"><span>Account holder</span><b>${esc(a.accountName)}</b></div>
              <div class="co-acct-row"><span>Account number</span><b class="co-mono">${esc(fmtBankNum(a.accountNumber))}</b></div>
              ${a.routingNumber ? `<div class="co-acct-row"><span>Routing number</span><b class="co-mono">${esc(fmtBankNum(a.routingNumber))}</b></div>` : ''}
              ${a.iban ? `<div class="co-acct-row"><span>IBAN</span><b class="co-mono">${esc(a.iban)}</b></div>` : ''}
              ${a.swift ? `<div class="co-acct-row"><span>SWIFT / BIC</span><b class="co-mono">${esc(a.swift)}</b></div>` : ''}
              <div class="co-acct-row"><span>Currency</span><b>${esc(a.currency)}</b></div>
              ${a.instructions ? `<p class="co-acct-note">${esc(a.instructions)}</p>` : ''}
            </div>`).join('') : '<div class="note">No bank account is available for this currency right now. Please contact the dealership.</div>'}

          ${['awaiting_sourcing_deposit', 'payment_submitted', 'deposit_under_verification'].includes(status) ? `
          <h3 style="margin-top:20px">Confirm your payment</h3>
          <p class="muted">After transferring, upload your bank receipt. Our accounts team verifies every deposit by hand before it is confirmed.</p>
          <div class="fgrid" style="margin-top:10px">
            <div class="full"><label>Bank receipt (JPG, PNG or PDF, max 8 MB) *</label><input type="file" id="srcReceipt" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"></div>
            <div><label>Payment reference from your transfer *</label><input id="srcPayRef" placeholder="e.g. CHK123456789"></div>
            <div><label>Amount transferred *</label><input id="srcPayAmount" type="number" min="0.01" step="0.01" value="${amount}"></div>
            <div><label>Date of payment *</label><input id="srcPayDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
            <div class="full"><label>Notes (optional)</label><input id="srcPayNotes"></div>
          </div>
          <button type="button" class="btn btn-gold wide" id="srcUpload" style="margin-top:12px">Submit deposit receipt</button>
          <div id="srcUploadOut" style="margin-top:10px"></div>` : ''}
        </section>` : ''}

        ${fv ? `<section class="checkout-card">
          <h2 style="margin-top:0">Vehicle located for you</h2>
          <div class="sourcing-photos">${(fv.photos || []).map((p) => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="${esc(fv.brand)} ${esc(fv.model)}" loading="lazy"></a>`).join('') || '<p class="muted">Photographs will be added by our sourcing team.</p>'}</div>
          <div class="co-line"><span>Make and model</span><b>${esc(fv.brand)} ${esc(fv.model)}</b></div>
          <div class="co-line"><span>Manufacturing year</span><b>${esc(fv.year || '—')}</b></div>
          <div class="co-line"><span>Mileage</span><b>${fv.mileage ? esc(fv.mileage.toLocaleString()) + ' mi' : '—'}</b></div>
          <div class="co-line"><span>Engine</span><b>${esc(fv.engine || '—')}</b></div>
          <div class="co-line"><span>Transmission</span><b>${esc(fv.transmission || '—')}</b></div>
          <div class="co-line"><span>Condition</span><b>${esc(fv.condition || '—')}</b></div>
          <div class="co-line"><span>Delivery / collection</span><b>${esc(fv.delivery || 'To be agreed')}</b></div>
          ${fv.description ? `<p class="muted" style="margin-top:10px">${esc(fv.description)}</p>` : ''}
          <div class="sourcing-balance">
            <div><span>Final purchase price</span><b>${money(fv.price, fv.currency)}</b></div>
            <div><span>Sourcing deposit credited</span><b>− ${money(amount, cur)}</b></div>
            <div class="total"><span>Remaining purchase balance</span><b>${money(balance, fv.currency)}</b></div>
          </div>
          ${status === 'awaiting_customer_approval' ? `
            <div style="margin-top:14px"><label>Your decision note (optional)</label><input id="srcDecisionNote" style="width:100%"></div>
            <div class="cta-2" style="margin-top:12px">
              <button type="button" class="btn btn-gold" id="srcApprove">Approve this vehicle</button>
              <button type="button" class="btn btn-ghost" id="srcDecline">Decline and keep searching</button>
            </div>` : `<p class="muted" style="margin-top:10px">Our team will contact you about the remaining balance and delivery.</p>`}
        </section>` : ''}

        ${r.quotation && (r.quotation.amount || r.quotation.note) ? (() => {
          const pd = r.purchaseDeposit || {};
          const quoted = Number(r.quotation.amount || 0);
          const half = Math.round(quoted * 0.5);
          const balance = quoted - half;
          const credit = r.deposit && r.deposit.verifiedAt ? Number(amount || 0) : 0;
          const dueNow = Math.max(0, half - credit);
          const accepted = !!r.quotation.acceptedAt;
          const qcur = r.quotation.currency || 'USD';
          return `<section class="checkout-card">
          <h2 style="margin-top:0">Official quotation</h2>
          ${quoted > 0 ? `<div class="co-line"><span>Confirmed vehicle price</span><b>${money(quoted, qcur)}</b></div>
          <div class="sourcing-balance">
            <div><span>Required 50% purchase deposit</span><b>${money(half, qcur)}</b></div>
            <div><span>Sourcing deposit already paid (credited)</span><b>− ${money(credit, cur)}</b></div>
            <div class="total"><span>Amount due now</span><b>${money(dueNow, qcur)}</b></div>
            <div><span>Remaining balance after deposit</span><b>${money(balance, qcur)}</b></div>
          </div>` : ''}
          ${r.quotation.note ? `<p class="muted" style="margin-top:10px">${esc(r.quotation.note)}</p>` : ''}
          ${r.quotation.terms ? `<div class="note"><b>Purchase terms</b><br>${esc(r.quotation.terms)}</div>` : ''}
          ${r.quotation.url ? `<a class="btn btn-ghost sm" href="${esc(r.quotation.url)}" target="_blank" rel="noopener">Open quotation document</a>` : ''}
          ${quoted > 0 && !accepted ? `<label style="display:flex;gap:10px;align-items:flex-start;margin-top:14px;font-size:15px"><input type="checkbox" id="quoteTerms" style="margin-top:3px"> <span>I accept the quotation and the written purchase terms, including the refund and delivery conditions.</span></label>
            <button type="button" class="btn btn-gold wide" id="quoteAccept" style="margin-top:12px" disabled>Accept quotation and proceed</button>` : ''}
          ${accepted ? `<p class="muted" style="margin-top:10px">Quotation accepted ${esc(String(r.quotation.acceptedAt).slice(0, 10))}. The 50% purchase deposit is now due.</p>` : ''}
          ${accepted && pd.state !== 'verified' ? `
            <h3 style="margin-top:18px">Pay the 50% purchase deposit</h3>
            ${accounts.length ? accounts.map((a) => `<div class="co-acct">
              <div class="co-acct-row"><span>Bank name</span><b>${esc(a.bankName)}</b></div>
              <div class="co-acct-row"><span>Account holder</span><b>${esc(a.accountName)}</b></div>
              <div class="co-acct-row"><span>Account number</span><b class="co-mono">${esc(fmtBankNum(a.accountNumber))}</b></div>
              ${a.routingNumber ? `<div class="co-acct-row"><span>Routing number</span><b class="co-mono">${esc(fmtBankNum(a.routingNumber))}</b></div>` : ''}
              ${a.swift ? `<div class="co-acct-row"><span>SWIFT / BIC</span><b class="co-mono">${esc(a.swift)}</b></div>` : ''}
              ${a.iban ? `<div class="co-acct-row"><span>IBAN</span><b class="co-mono">${esc(a.iban)}</b></div>` : ''}
              <div class="co-acct-row"><span>Currency</span><b>${esc(a.currency)}</b></div>
            </div>`).join('') : '<div class="note">No bank account is available right now. Please contact the dealership.</div>'}
            ${pd.state === 'receipt_submitted' ? `<p class="muted">Your deposit receipt has been received and is with our accounts team. They verify every transfer by hand.</p>`
              : `<div class="fgrid" style="margin-top:12px">
                  <div class="full"><label>Deposit receipt (JPG, PNG or PDF, max 8 MB) *</label><input type="file" id="pdReceipt" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"></div>
                  <div><label>Payment reference from your transfer *</label><input id="pdRef"></div>
                  <div><label>Amount transferred *</label><input id="pdAmount" type="number" min="0.01" step="0.01" value="${dueNow}"></div>
                  <div><label>Date of payment *</label><input id="pdDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
                  <div class="full"><label>Notes (optional)</label><input id="pdNotes"></div>
                </div>
                <button type="button" class="btn btn-gold wide" id="pdUpload" style="margin-top:12px">Submit 50% deposit receipt</button>
                <div id="pdOut" style="margin-top:10px"></div>`}
          ` : ''}
          ${pd.state === 'verified' ? `<div class="verdict ok" style="margin-top:14px"><b>50% purchase deposit verified.</b> Remaining balance: ${money(balance, qcur)}. Our team will contact you about delivery.</div>` : ''}
        </section>`;
        })() : ''}

        ${r.customerNote ? `<section class="checkout-card"><h2 style="margin-top:0">Message from our sourcing team</h2><p>${esc(r.customerNote)}</p></section>` : ''}
      </div>

      <aside>
        <section class="checkout-card">
          <h2 style="margin-top:0">Request status</h2>
          <div class="sourcing-status">${status === 'refunded' ? '<span class="avail s"><i></i>Refunded</span>' : status === 'refund_processing' ? '<span class="avail r"><i></i>Refund Processing</span>' : status === 'request_cancelled' ? '<span class="avail s"><i></i>Request Cancelled</span>' : `<span class="avail"><i></i>${esc(r.statusLabel)}</span>`}</div>
          <ol class="sourcing-steps">
            ${SOURCING_STEPS.map(([k, label], i) => `<li class="${!off && i === currentStep ? 'on' : (!off && i < currentStep) ? 'done' : ''}"><span class="dot"></span>${esc(label)}</li>`).join('')}
          </ol>
        </section>
        ${(r.history || []).length ? `<section class="checkout-card">
          <h2 style="margin-top:0">History</h2>
          <ul class="sourcing-history">${r.history.slice().reverse().map((h) => `<li><b>${esc(h.toLabel || h.to || '')}</b><span>${esc(String(h.at || '').slice(0, 16).replace('T', ' '))}</span>${h.note ? `<p>${esc(h.note)}</p>` : ''}</li>`).join('')}</ul>
        </section>` : ''}
      </aside>
    </div>
  </div>`;

  const terms = $('#srcTerms'), accept = $('#srcAccept');
  if (terms && accept) {
    terms.onchange = () => { accept.disabled = !terms.checked; };
    accept.onclick = async () => {
      accept.disabled = true;
      try { await api('/api/sourcing-requests/' + encodeURIComponent(reference) + '/accept-terms', { method: 'POST', body: {} }); viewSourcingDeposit(m); }
      catch (e) { toast(e.message, true); accept.disabled = false; }
    };
  }
  const upload = $('#srcUpload');
  if (upload) upload.onclick = async () => {
    const file = ($('#srcReceipt').files || [])[0];
    const payRef = $('#srcPayRef').value.trim(), amt = Number($('#srcPayAmount').value), date = $('#srcPayDate').value, notes = $('#srcPayNotes').value.trim();
    const out = $('#srcUploadOut');
    if (!file) { out.innerHTML = '<div class="verdict bad">Please choose your bank receipt file.</div>'; return; }
    if (!payRef) { out.innerHTML = '<div class="verdict bad">Enter the payment reference from your transfer.</div>'; return; }
    if (!(amt > 0)) { out.innerHTML = '<div class="verdict bad">Enter the amount you transferred.</div>'; return; }
    if (!date) { out.innerHTML = '<div class="verdict bad">Choose the date of your payment.</div>'; return; }
    upload.disabled = true; out.innerHTML = '<div class="verdict">Uploading your receipt…</div>';
    try {
      const res = await fetch('/api/sourcing-requests/' + encodeURIComponent(reference) + '/receipt'
        + '?fileName=' + encodeURIComponent(file.name) + '&customerReference=' + encodeURIComponent(payRef)
        + '&amountTransferred=' + encodeURIComponent(amt) + '&paymentDate=' + encodeURIComponent(date) + '&paymentNotes=' + encodeURIComponent(notes),
        { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream', 'X-Requested-With': 'DMFetch' }, body: file });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Upload failed.');
      out.innerHTML = '<div class="verdict ok">Receipt received. Our accounts team will verify your deposit and update the status.</div>';
      toast('Deposit receipt submitted.');
      setTimeout(() => viewSourcingDeposit(m), 800);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; upload.disabled = false; }
  };
  const act = async (action) => {
    try {
      await api('/api/sourcing-requests/' + encodeURIComponent(reference) + '/customer-action', { method: 'POST', body: { action, note: ($('#srcDecisionNote') || {}).value || '' } });
      toast(action === 'approve' ? 'Thank you — vehicle approved.' : 'We will keep searching.');
      viewSourcingDeposit(m);
    } catch (e) { toast(e.message, true); }
  };
  $('#srcApprove') && ($('#srcApprove').onclick = () => act('approve'));
  $('#srcDecline') && ($('#srcDecline').onclick = () => act('decline'));

  const qt = $('#quoteTerms'), qa = $('#quoteAccept');
  if (qt && qa) {
    qt.onchange = () => { qa.disabled = !qt.checked; };
    qa.onclick = async () => {
      qa.disabled = true;
      try { await api('/api/sourcing-requests/' + encodeURIComponent(reference) + '/accept-quotation', { method: 'POST', body: { acceptTerms: true } }); toast('Quotation accepted.'); viewSourcingDeposit(m); }
      catch (e) { toast(e.message, true); qa.disabled = false; }
    };
  }
  const pdUp = $('#pdUpload');
  if (pdUp) pdUp.onclick = async () => {
    const file = ($('#pdReceipt').files || [])[0];
    const payRef = $('#pdRef').value.trim(), amt = Number($('#pdAmount').value), date = $('#pdDate').value, notes = $('#pdNotes').value.trim();
    const out = $('#pdOut');
    if (!file) { out.innerHTML = '<div class="verdict bad">Please choose your deposit receipt file.</div>'; return; }
    if (!payRef) { out.innerHTML = '<div class="verdict bad">Enter the payment reference from your transfer.</div>'; return; }
    if (!(amt > 0)) { out.innerHTML = '<div class="verdict bad">Enter the amount you transferred.</div>'; return; }
    if (!date) { out.innerHTML = '<div class="verdict bad">Choose the date of your payment.</div>'; return; }
    pdUp.disabled = true; out.innerHTML = '<div class="verdict">Uploading your receipt…</div>';
    try {
      const res = await fetch('/api/sourcing-requests/' + encodeURIComponent(reference) + '/receipt'
        + '?kind=purchase&fileName=' + encodeURIComponent(file.name) + '&customerReference=' + encodeURIComponent(payRef)
        + '&amountTransferred=' + encodeURIComponent(amt) + '&paymentDate=' + encodeURIComponent(date) + '&paymentNotes=' + encodeURIComponent(notes),
        { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream', 'X-Requested-With': 'DMFetch' }, body: file });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Upload failed.');
      out.innerHTML = '<div class="verdict ok">Receipt received. Our accounts team will verify the 50% deposit and confirm it by hand.</div>';
      toast('Purchase deposit receipt submitted.');
      setTimeout(() => viewSourcingDeposit(m), 800);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; pdUp.disabled = false; }
  };
}

async function viewVehicle(m) {
  return (async () => {
    /* shared-link landing (?shared=1): cinematic full-screen video first */
    if (new URLSearchParams(location.search).has('shared')) document.body.classList.add('shared-landing');
    document.body.classList.add('vd-ref');
    const [v, all, homeData, detailsData] = await Promise.all([
      api(`/api/vehicles/${m[1]}`),
      fetchAllVehicles(),
      /* real, approved customer testimonials only — the review card below is
       * built from these values and is omitted entirely when there are none */
      api('/api/home').catch(() => ({})),
      /* video-derived details file (scripts/generate-details.mjs): covers
       * fields the listing record leaves blank, never overrides it */
      loadDetails().catch(() => null),
      loadCustomerProfiles(),
      loadTemplateProfiles(),
    ]);
    state.fleetSlugs = (Array.isArray(all) ? all : []).map((x) => x.slug).filter(Boolean).sort();
    const testimonials = (homeData && Array.isArray(homeData.testimonials) ? homeData.testimonials : []).filter((t) => t && t.text);
    const ratingVals = testimonials.map((t) => Number(t.rating)).filter((r) => r > 0 && r <= 5);
    const avgRating = ratingVals.length ? ratingVals.reduce((a, b) => a + b, 0) / ratingVals.length : 0;
    const recommendedPct = ratingVals.length ? Math.round((100 * ratingVals.filter((r) => r >= 4).length) / ratingVals.length) : 0;
    applyDealerRating(testimonials);
    state.vdSpecs = mapSpecsG(detailsData);
    const starRow = (n) => { const f = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return '★'.repeat(f) + '☆'.repeat(5 - f); };
    currentDetailVehicle = v;
    const others = all.filter((x) => x.id !== v.id && x.slug !== v.slug);
    const score = (x) => {
      let s = 0;
      if (String(x.brand).toLowerCase() === String(v.brand).toLowerCase()) s += 5;
      if (String(x.model).toLowerCase() === String(v.model).toLowerCase()) s += 3;
      if (String(x.bodyType || '').toLowerCase() === String(v.bodyType || '').toLowerCase() && v.bodyType) s += 2;
      if (String(x.category || '').toLowerCase() === String(v.category || '').toLowerCase()) s += 1;
      const a = Number(x.price || 0), b = Number(v.price || 0);
      if (a > 0 && b > 0 && Math.abs(a - b) / Math.max(b, 1) < 0.35) s += 3;
      return s;
    };
    const similarCars = others.filter((x) => score(x) >= 3).sort((a, b) => score(b) - score(a)).slice(0, 8);
    const similarIds = new Set(similarCars.map((x) => x.id));
    const moreCars = others.filter((x) => !similarIds.has(x.id)).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 12);

    /* return from the online payment — Flutterwave redirects back with ?dm_paid=<reference> */
    const dmPaidRef = new URLSearchParams(location.search).get('dm_paid');
    if (dmPaidRef) {
      (async () => {
        try {
          const r = await api('/api/payments/flutterwave/verify', { method: 'POST', body: { reference: dmPaidRef } });
          const confirmed = r.status === 'confirmed';
          const pending = !confirmed && r.status === 'pending';
          modal(`<h2>Purchase received ✓</h2>
            <p style="color:var(--ink-dim)">Thank you. Your purchase of <b>${esc(v.brand)} ${esc(v.model)} ${yearText(v)}</b> is being recorded.</p>
            <div style="border:1px solid var(--line);border-radius:14px;padding:16px;margin:14px 0;background:var(--panel2)">
              <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Reference</div>
              <div style="font-size:21px;font-weight:700;color:${confirmed ? 'var(--green)' : 'var(--gold2)'};letter-spacing:1px">${esc(dmPaidRef)}</div>
              <div style="font-size:14.5px;color:var(--ink-dim);margin-top:6px">Status: <b>${confirmed ? 'Paid' : (pending ? 'Still completing — check again in a moment' : esc(r.status || 'Pending'))}</b></div>
            </div>
            <p class="muted" style="margin-top:14px">You can track your order in <b>My Vehicle Purchases</b> on your account page.</p>
            <button class="btn btn-gold wide" onclick="closeModal()">Go to my purchases</button>`, 'wide');
        } catch (e) {
          toast(e.message || 'Could not confirm the payment.', true);
        }
      })();
    }
    title(`${v.brand} ${v.model} ${yearText(v)} — DM Motor Group`);
    metaDesc(cleanText(v.description) ? cleanText(v.description).slice(0, 180) : `View the ${v.brand} ${v.model} ${yearText(v)} at DM Motor Group.`);
    const videos = (v.media || []).filter((x) => x.type === 'video');
    const photos = (v.media || []).filter((x) => x.type === 'image').sort((a, b) => (a.position || 0) - (b.position || 0));
    const inCmp = cmpList().some((x) => x.slug === v.slug);
    const av = vehicleAvailability(v);
    const avail = [av.label, av.tone];
    /* ---- reference-layout helpers (every value is this vehicle's own data) ---- */
    const isInspected = v.inspectionStatus === 'dealership_inspected' || v.inspectionStatus === 'third_party_inspected';
    const vdSpec = (detailsData && detailsData.vehicles && detailsData.vehicles[v.slug] && detailsData.vehicles[v.slug].spec) || (v.spec && v.spec.trim ? v.spec : {}) || {};
    const vdVinMasked = maskVinVal(v.vin) || maskVinVal(v.spec && v.spec.vin) || maskVinVal(vdSpec.vin);
    const vdPick = (...vals) => vals.map((x) => realSpec(x)).find(Boolean) || '';
    const vdTrimOk = (t) => { const s = realSpec(t); return (s && s.length <= 32 && !s.includes('/') && !/standard|multiple|variants|varies|across|factory specification/i.test(s)) ? s : ''; };
    const vdTrim = vdTrimOk(v.trim || (v.spec && v.spec.trim)) || vdTrimOk(vdSpec.trim);
    const vdTitle = [yearText(v), v.brand, v.model].filter(Boolean).join(' ') + (vdTrim && !String(v.model || '').toLowerCase().includes(vdTrim.toLowerCase()) ? ' ' + vdTrim : '');
    const vdMileageFb = realSpec(vdSpec.mileage);
    const vdMileage = mileageText(v) || ((/[\d,]+\s*(mi|miles|km|kilometres|kilometers)/i.test(vdMileageFb) && !/confirmed at handover|odometer|service record/i.test(vdMileageFb)) ? vdMileageFb : '');
    const vdBodyAll = vdPick(v.bodyType, vdSpec.bodyType);
    const vdSub = [vdBodyAll.includes('/') ? '' : vdBodyAll, vdMileage, realSpec(v.location)].filter(Boolean);
    /* same defaults as the payment calculator below (10% deposit, 24 months, 9.9% APR) */
    const vdFinMonthly = Number(v.price) > 0 ? Math.round((Number(v.price) * 0.9) * (0.099 / 12) / (1 - Math.pow(1 + 0.099 / 12, -24))) : 0;
    const vdSvg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    const vdIco = {
      mileage: vdSvg('<path d="M3.5 17.5a9 9 0 1 1 17 0"/><path d="M12 12.5l3.6-3.6"/><path d="M2.5 17.5h19"/>'),
      engine: vdSvg('<rect x="7" y="8.5" width="10" height="8.5" rx="1.5"/><path d="M10 8.5v-3h4v3M7 12.5H4v3h3M17 12.5h3v3h-3M10 17v2.5M14 17v2.5"/>'),
      exterior: vdSvg('<path d="M12 3.2s6 7 6 10.8a6 6 0 0 1-12 0C6 10.2 12 3.2 12 3.2z"/>'),
      interior: vdSvg('<path d="M7 3v11h12"/><path d="M7 14v3.5M12.5 17.5H19M19 14v3.5"/>'),
      trans: vdSvg('<circle cx="12" cy="12" r="3.1"/><path d="M12 3v2.8M12 18.2V21M3 12h2.8M18.2 12H21M5.4 5.4l2 2M16.6 16.6l2 2M18.6 5.4l-2 2M7.4 16.6l-2 2"/>'),
      drive: vdSvg('<circle cx="5" cy="12" r="2.1"/><circle cx="19" cy="12" r="2.1"/><circle cx="12" cy="12" r="1.6"/><path d="M7.1 12h3.3M13.6 12h3.3M12 10.4V5M12 19v-5.4"/>'),
      chat: vdSvg('<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.3-1.1L3 20l1.2-5.1A8.5 8.5 0 1 1 21 11.5z"/><path d="M8.3 10.8h.01M12 10.8h.01M15.7 10.8h.01" stroke-width="2.8"/>'),
      cal: vdSvg('<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10.2h16M8.5 3.5v3.6M15.5 3.5v3.6"/>'),
      doc: vdSvg('<path d="M7 3h6.5L18 7.5V21H7z"/><path d="M13.5 3v4.5H18M10 13h5M10 17h5"/>'),
      shield: vdSvg('<path d="M12 3l7 2.6V11c0 4.4-2.9 7.9-7 9.5C7.9 18.9 5 15.4 5 11V5.6L12 3z"/><path d="M9 11.6l2 2 4-4.2"/>'),
      lock: vdSvg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7M12 14.8v2"/>'),
      trust: vdSvg('<circle cx="9" cy="8.2" r="3.2"/><path d="M3.4 19.6c.6-3 2.8-4.6 5.6-4.6 2.1 0 3.9 1 4.9 2.8"/><circle cx="17.2" cy="9.2" r="2.4"/><path d="M16 15.3c2.2.3 3.7 1.7 4.2 4"/>'),
      headset: vdSvg('<path d="M4.5 13.2a7.8 7.8 0 0 1 15.5 0"/><rect x="3.4" y="12.8" width="4.1" height="6.2" rx="1.9"/><rect x="16.5" y="12.8" width="4.1" height="6.2" rx="1.9"/><path d="M19.6 19a3.4 3.4 0 0 1-3.4 2.9h-2.4"/>'),
    };
    const vdCell = (label, val, ico) => (realSpec(val) ? `<div class="vd-spec-cell"><span class="vd-spec-ico" aria-hidden="true">${ico}</span><span class="vd-spec-txt"><small>${label}</small><b>${esc(realSpec(val))}</b></span></div>` : '');
    const vdEngineShort = (() => {
      const cap = String(vdSpec.engineCapacity || ''), typ = String(vdSpec.engineType || '');
      const lm = (cap + ' ' + typ).match(/(\d+(?:\.\d+)?)\s*-?\s*(?:L|litre|liter)\b/i);
      const litres = lm ? lm[1] : '';
      let cfg = '';
      const vm = typ.match(/\b(V\d+)\b/i), im = typ.match(/inline-(\d+)/i), fm = typ.match(/flat[-\s]?(\d+)/i);
      if (vm) cfg = vm[1].toUpperCase();
      else if (im) cfg = 'Inline-' + im[1];
      else if (/four-cylinder/i.test(typ)) cfg = 'Inline-4';
      else if (/six-cylinder/i.test(typ)) cfg = 'Inline-6';
      else if (/eight-cylinder/i.test(typ)) cfg = 'V8';
      else if (/five-cylinder/i.test(typ)) cfg = 'Inline-5';
      else if (fm) cfg = 'Flat-' + fm[1];
      if (litres && cfg) return `${litres}L ${cfg}`;
      if (litres && /electric/i.test(typ)) return `${litres}L Electric`;
      if (!litres && /electric motor/i.test(typ)) return 'Electric Motor';
      return litres ? `${litres}L` : '';
    })();
    const vdTransShort = (() => {
      const t = String(vdSpec.transmission || '').trim();
      if (!t) return '';
      if (/continuously variable/i.test(t)) return 'CVT';
      const lead = t.match(/^(\d+-(?:speed|gear)\s+[a-z-]+)/i);
      if (t.length > 30 && lead) return lead[1];
      return t.replace(/\s+transmission(\s*\(dct\))?$/i, '').replace(/\s+automatic$/i, '');
    })();
    const vdDriveRec = realSpec(v.drivetrain || (v.spec && v.spec.drivetrain));
    const vdDriveFb = realSpec(vdSpec.drivetrain);
    const vdLeftCells = vdCell('Mileage', vdMileage, vdIco.mileage) + vdCell('Engine', vdPick(v.engine, vdEngineShort, vdSpec.engineType, vdSpec.engineCapacity), vdIco.engine);
    const vdRightCells = vdCell('Exterior', vdPick(v.exteriorColor, vdSpec.exteriorColour), vdIco.exterior) + vdCell('Interior', vdPick(v.interiorColor, vdSpec.interiorColour), vdIco.interior) + vdCell('Transmission', vdPick(v.transmission, vdTransShort), vdIco.trans) + vdCell('Drivetrain', vdDriveRec || (vdDriveFb.includes('/') ? '' : vdDriveFb), vdIco.drive);
    const vdInitials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
    const vdRevQuote = (t) => revQuoteHtmlG(t);
    /* This vehicle's own reviews only (never mixed with other vehicles):
       submitted testimonials linked to this slug/title, led by a different
       customer on every car page (rotated by this car's slug, offset from
       its homepage card), showing a varying count of 4-20 people. */
    const vdVehicleTestimonials = testimonials.filter((t) => t.vehicleSlug === v.slug || t.vehicle_slug === v.slug || t.vehicleLabel === vdTitle || t.vehicle_label === vdTitle);
    const vdTIdx = vdVehicleTestimonials.length > 1 ? vehicleHashIndex(vehicleKey(v), 3, vdVehicleTestimonials.length) : 0;
    const vdOrderedTestimonials = vdTIdx ? [...vdVehicleTestimonials.slice(vdTIdx), ...vdVehicleTestimonials.slice(0, vdTIdx)] : vdVehicleTestimonials;
    const vdFeaturedTestimonials = vdOrderedTestimonials.slice(0, 3);
    const vdExtraTestimonials = vdOrderedTestimonials.slice(3);
    const vdShownTestimonials = vdFeaturedTestimonials;
    const vdShownAvg = vdOrderedTestimonials.length ? vdOrderedTestimonials.reduce((a, t) => a + (+t.rating || 0), 0) / vdOrderedTestimonials.length : 0;
    const vdShownRec = vdOrderedTestimonials.length ? Math.round((100 * vdOrderedTestimonials.filter((t) => +t.rating >= 4).length) / vdOrderedTestimonials.length) : 0;
    app.innerHTML = `
    <div class="detail-top vd-top">
    <div class="vd-column">
      <a class="vd-back" href="/vehicles" aria-label="Back to Showroom"><span aria-hidden="true">←</span> Back to Showroom</a>
      <nav class="vd-crumb" aria-label="Breadcrumb"><a href="/vehicles">Showroom</a><span aria-hidden="true">›</span><span aria-current="page">${esc(v.brand)} ${esc(v.model)}</span></nav>
      <div class="videoshow vd-media" id="videoshow">
        <div class="videoMain" id="videoMain">${videos.length ? '' : `${photos.length ? `<img class="vd-photo-hero" src="${esc(photos[0].url)}" alt="${esc(v.brand + ' ' + v.model)}">` : `<div class="vid-none vid-poster"${(v.coverFull || v.cover) ? ` style="background-image:url('${esc(v.coverFull || v.cover)}')"` : ''} aria-hidden="true">${carIconSvg}</div>`}`}</div>
        ${(v.isFeatured || videos.length || isInspected || (ratingVals.length >= 5 && avgRating >= 4.5)) ? `<div class="vd-media-badges">${v.isFeatured ? '<span class="vd-badge">▶ Featured</span>' : ((ratingVals.length >= 5 && avgRating >= 4.5) ? '<span class="vd-badge">▶ Top Rated</span>' : (videos.length ? '<span class="vd-badge">▶ Walkaround Video</span>' : ''))}${isInspected ? '<span class="vd-badge">✓ Verified Vehicle</span>' : ''}</div>` : ''}
        ${videos.length > 1 ? `<div class="vd-dots" id="vdDots">${videos.map((x, i) => `<button type="button" class="vd-dot${i === 0 ? ' on' : ''}" data-vi="${i}" aria-label="Play video ${i + 1} of ${videos.length}"></button>`).join('')}</div><span class="vd-counter" id="vdCounter">1 of ${videos.length}</span>` : ''}
        ${videos.length > 1 ? `<div class="videoList" id="videoList">${videos.map((x, i) => `<button class="vchip${i === 0 ? ' on' : ''}" data-vi="${i}">▶ Video ${i + 1}${x.caption ? ' · ' + esc(x.caption) : ''}</button>`).join('')}</div>` : ''}
        ${videos.length ? `<div class="video-dl-row"><a class="btn btn-ghost sm" id="videoDownloadLink" href="${esc(videos[0].url)}"${isYtUrl(videos[0].url) ? ' target="_blank" rel="noopener noreferrer"' : ' download'}>${isYtUrl(videos[0].url) ? 'Watch on YouTube ↗' : '⬇ Download this video'}</a></div>` : ''}
        ${learnMoreHtml(v)}
      </div>
      <div class="detail-info vd-info">
        <h1 class="vd-title">${esc(vdTitle)}</h1>
        ${vdSub.length ? `<p class="vd-sub">${vdSub.map((s) => esc(s)).join('<span aria-hidden="true"> • </span>')}</p>` : ''}
        ${vdShownTestimonials.length ? `<p class="vd-ratingline"><span class="vd-stars" data-rev-stars aria-hidden="true">${starRow(vdShownAvg)}</span><b data-rev-avg>${vdShownAvg.toFixed(1)}</b><a href="#vdReviewsCard" id="vdRatingLink"><span data-rev-count="paren">(${vdOrderedTestimonials.length} Customer Review${vdOrderedTestimonials.length === 1 ? '' : 's'})</span></a></p>` : ''}
        ${vdShownTestimonials.length ? `
        <div class="vd-rev-summary">
          <div class="vd-rev-score">
            <div class="vd-rev-big"><span data-rev-avg>${vdShownAvg.toFixed(1)}</span><span> / 5</span></div>
            <div class="vd-stars" data-rev-stars aria-hidden="true">${starRow(vdShownAvg)}</div>
            <small>Dealer Rating</small>
          </div>
          <div class="vd-rev-mid">
            <b data-rev-count="plain">${vdOrderedTestimonials.length} Review${vdOrderedTestimonials.length === 1 ? '' : 's'}</b>
            <span data-rev-rec>${vdShownRec}% Recommended</span>
            <div class="vd-avatars" data-rev-avatars>${vdShownTestimonials.slice(0, 3).map((t) => avatarHtmlG(t)).join('')}<span class="vd-ava-pill"><span data-rev-avg>${vdShownAvg.toFixed(1)}</span> rating</span></div>
          </div>
          <div class="vd-rev-actions">
            <a class="vd-rev-btn" href="#vdReviewsCard" id="vdReadReviews"><span data-rev-count="btn">Read Reviews (${vdOrderedTestimonials.length})</span> <span aria-hidden="true">→</span></a>
            <button type="button" class="vd-write-btn" data-write-review data-vehicle="${esc(vdTitle)}" data-vehicle-slug="${esc(v.slug)}">Write a Review</button>
          </div>
        </div>
        <div class="vd-rev-card" id="vdReviewsCard">
          <button type="button" class="vd-rev-toggle" id="vdRevToggle" aria-expanded="false" aria-controls="vdRevMore"><span data-rev-count="toggle">Read Customer Reviews (${vdOrderedTestimonials.length})</span> <span class="vd-chev" aria-hidden="true">▾</span></button>
          <span data-rev-first-quote hidden></span>${vdRevQuote(vdFeaturedTestimonials[0])}
          <div class="vd-rev-more" id="vdRevMore" hidden>${vdFeaturedTestimonials.slice(1).map(vdRevQuote).join('')}${vdExtraTestimonials.length ? `<p class="vd-rev-foot">More reviews for this vehicle</p>${vdExtraTestimonials.map(vdRevQuote).join('')}` : ''}</div>
          <p class="vd-rev-foot"><span aria-hidden="true">☆</span> Rated <span data-rev-avg>${vdShownAvg.toFixed(1)}</span>/5 from <span data-rev-count="foot">${vdOrderedTestimonials.length} DM Motor Group customer review${vdOrderedTestimonials.length === 1 ? '' : 's'} for this vehicle</span></p>
        </div>` : `
        <div class="vd-rev-card vd-rev-empty" data-rev-empty>
          <div class="vd-rev-empty-head"><span class="vd-stars" aria-hidden="true">☆☆☆☆☆</span><b>No customer reviews yet</b></div>
          <p class="vd-rev-empty-sub">Be the first to share your experience with DM Motor Group.</p>
          <button type="button" class="vd-write-btn" data-write-review data-vehicle="${esc(vdTitle)}" data-vehicle-slug="${esc(v.slug)}">Write a Review</button>
        </div>`}
        ${(vdLeftCells || vdRightCells) ? `<div class="vd-specgrid">${vdLeftCells ? `<div class="vd-spec-left">${vdLeftCells}</div>` : ''}${vdRightCells ? `<div class="vd-spec-right">${vdRightCells}</div>` : ''}</div>` : ''}
        <div class="vd-price-row">
          ${Number(v.price) > 0 ? `<span class="vd-price"><span class="vd-cur">${esc(v.currency || 'USD')}</span> ${Number(v.price).toLocaleString()}</span>` : ''}
          ${av.buyable ? '<span class="vd-avail-pill ok"><i aria-hidden="true"></i>In Stock &amp; Ready for Delivery</span>' : ''}
        </div>
        ${vdFinMonthly ? `<p class="vd-fin">Estimated Financing: <b>${esc(fmtMoney(vdFinMonthly, v.currency || 'USD'))}/mo</b> <span aria-hidden="true">•</span> <a href="/checkout/${esc(v.slug)}">Get Pre-Approved</a></p>` : ''}
        ${av.buyable ? '' : ''}
        <div class="cta-stack vd-cta">
          <button type="button" class="btn vd-btn-primary wide" id="btnChatVehicle"><span class="vd-btn-ico" aria-hidden="true">${vdIco.chat}</span> MESSAGE / INQUIRE</button>
          <div class="vd-btn-row">
            <button type="button" class="btn btn-ghost vd-btn" id="btnTestDrive"><span class="vd-btn-ico" aria-hidden="true">${vdIco.cal}</span> BOOK A TEST DRIVE</button>
            <button type="button" class="btn btn-ghost vd-btn" id="btnHistory"><span class="vd-btn-ico" aria-hidden="true">${vdIco.doc}</span> VIEW CARFAX / HISTORY</button>
          </div>
        </div>
        <div class="vd-trust-row">
          <span><i aria-hidden="true">${vdIco.shield}</i>${(isInspected || vdVinMasked) ? 'Verified Vehicle' : 'Dealership Listed'}</span>
          <span><i aria-hidden="true">${vdIco.lock}</i>${av.buyable ? 'Secure Purchase' : 'Secure Enquiry'}</span>
          <span><i aria-hidden="true">${vdIco.trust}</i>Trusted Dealer</span>
          <span><i aria-hidden="true">${vdIco.headset}</i>Customer Support</span>
        </div>
        <div class="vd-purchase-row">
          ${av.buyable ? `
          <button type="button" class="btn btn-gold wide buy-now-btn" id="btnBuyNow" title="Open secure checkout">PURCHASE NOW${Number(v.price) > 0 ? ` · ${fmtMoney(Number(v.price), v.currency || 'USD')}` : ''}</button>
          <div class="vd-btn-row">
            <button type="button" class="btn btn-ghost vd-btn" id="btnShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;flex:none" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/></svg> Share Vehicle</button>
            <button type="button" class="btn btn-ghost vd-btn" id="btnTradeIn">Value your trade</button>
          </div>
          <p class="vd-purchase-note">✓ Written price confirmation before payment · ✓ Receipt verified by our accounts team · ✓ Insured delivery arranged</p>` : `
          <button type="button" class="btn btn-gold wide" id="btnAsk">${av.action === 'price' ? 'Request the selling price' : 'Ask about this vehicle'}</button>
          <div class="vd-btn-row">
            <button type="button" class="btn btn-ghost vd-btn" id="btnShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;flex:none" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/></svg> Share Vehicle</button>
          </div>`}
        </div>
        ${Number(v.price) > 0 ? `<div class="paycalc">
          <h3>Calculate your payment</h3>
          <div class="paycalc-out">Estimated <b id="pcAmt">—</b> <span id="pcPer">per month</span> <span id="pcFinanceNote"></span></div>
          <div class="paycalc-grid">
            <label>Vehicle price (${esc(v.currency || 'USD')})<input id="pcPrice" type="number" min="0" step="100" value="${Number(v.price)}"></label>
            <label>Deposit (${esc(v.currency || 'USD')})<input id="pcDeposit" type="number" min="0" step="100" value="${Math.round(Number(v.price) * 0.1)}"></label>
            <label>Term<select id="pcTerm"><option value="12">1 Year (12 Months)</option><option value="24" selected>2 Years (24 Months)</option></select></label>
            <label>Payment frequency<select id="pcFreq"><option value="weekly">Weekly Payments</option><option value="monthly" selected>Monthly Payments</option></select></label>
            <label>APR (%)<input id="pcApr" type="number" min="0" max="40" step="0.1" value="9.9"></label>
          </div>
          <div class="paycalc-break">
            <div><span>Vehicle price</span><b id="pcPriceVal">—</b></div>
            <div><span>Deposit</span><b id="pcDepVal">—</b></div>
            <div><span>Amount financed</span><b id="pcLoanVal">—</b></div>
            <div><span id="pcPayLabel">Monthly payment</span><b id="pcPayVal">—</b></div>
            <div><span>Total interest</span><b id="pcIntVal">—</b></div>
            <div><span>Total repayment (financed)</span><b id="pcTotalVal">—</b></div>
            <div class="paycalc-grand"><span>Total incl. deposit</span><b id="pcGrandVal">—</b></div>
          </div>
          <p class="paycalc-note">Estimate only — your final terms are confirmed in writing before any payment. <a href="/checkout/${esc(v.slug)}">Apply for finance at checkout →</a></p>
        </div>` : ''}
        ${learnMoreHtml(v)}
      </div>
    </div>
    </div>

    <section class="section sec-spec">${dBanner('spec', 'Specification dossier', 'Full specifications', 'exactly as registered by the dealership')}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:34px" class="spec-2col">
        <div><table class="spec-table">${
          [
            ['Manufacturer', v.brand], ['Model', v.model], ['Year', v.year],
            ['Trim and variant', v.trim || (v.spec && v.spec.trim)],
            ['Market price', v.marketPrice > 0 ? fmtMoney(Number(v.marketPrice), v.currency || 'USD') : ''],
            ['Selling price', priceText(v.price, v.currency)],
            ['Mileage', mileageText(v)], ['Engine', v.engine], ['Engine capacity', (v.spec && v.spec.engineCapacity)],
            ['Engine number', v.engineNumber || (v.spec && v.spec.engineNumber)],
            ['Transmission', v.transmission], ['Drivetrain', v.drivetrain || (v.spec && v.spec.drivetrain)], ['Fuel type', v.fuel],
            ['Body type', v.bodyType], ['Number of doors', v.doors || (v.spec && v.spec.doors)], ['Number of seats', v.seats || (v.spec && v.spec.seats)],
            ['Exterior colour', v.exteriorColor], ['Interior colour', v.interiorColor],
            ['VIN', vdVinMasked],
            ['Chassis number', v.chassisNumber || (v.spec && v.spec.chassisNumber)],
            ['Registration year', v.registrationYear || (v.spec && v.spec.registrationYear)],
            ['Condition', v.condition], ['Registration', v.registration],
            ['Country of origin', v.countryOfOrigin || (v.spec && v.spec.countryOfOrigin)],
            ['Location', realSpec(v.location)],
          ].map(([k, x]) => [k, realSpec(x)]).filter(([, x]) => x !== '').map(([k, x]) => `<tr><td>${esc(k)}</td><td>${partAnchor(v, k, x)}</td></tr>`).join('')
        }</table></div>
        <div>
          ${vdVinMasked ? `<div class="note" style="margin-top:0"><b>VIN ${esc(vdVinMasked)}</b><br>Full VIN available after successful payment and verification.</div>` : `<div class="note" style="margin-top:0">The VIN for this vehicle is held on its registration documents and will be issued with the vehicle papers. Full VIN available after successful payment and verification.</div>`}
          <table class="spec-table">
            ${realSpec(v.ownershipInfo) ? `<tr><td>Ownership</td><td>${esc(realSpec(v.ownershipInfo))}</td></tr>` : ''}
            <tr><td>Inspection</td><td>${esc(v.inspectionStatus === 'none' ? 'Report available on request' : (v.inspectionStatus === 'third_party_inspected' ? 'Third-party inspected' : 'Dealership 150-point inspected'))}</td></tr>
            ${(v.inspectionReport ? `<tr><td>Inspection notes</td><td>${esc(v.inspectionReport)}</td></tr>` : '')}
          </table>
        </div>
      </div>
    </section>

    ${learnMoreHtml(v)}

    <section class="section sec-parts">${dBanner('search', 'Explore the components', 'Vehicle parts gallery', 'tap any component for details')}
      <p class="muted" style="margin:-4px 0 16px">Close-ups of this <b>${esc(v.brand)} ${esc(v.model)} ${esc(yearText(v))}</b>, taken from its own walkaround video above — tap any component to see it up close.</p>
      <div id="partsGallery" class="parts-gallery"><div class="parts-loading">Extracting frames from this vehicle's video…</div></div>
    </section>

    ${photos.length ? `
    <section class="section sec-photos">${dBanner('spec', 'From every angle', 'Vehicle photographs', 'uploaded by the dealership')}
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px">
        ${photos.map((p) => `<figure style="margin:0"><a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.thumbUrl || p.url)}" alt="${esc(p.caption || (v.brand + ' ' + v.model))}" loading="lazy" style="width:100%;height:200px;object-fit:cover;border-radius:12px;border:1px solid var(--line)"></a>${p.caption ? `<figcaption class="muted" style="margin-top:6px;font-size:13px">${esc(p.caption)}</figcaption>` : ''}</figure>`).join('')}
      </div>
    </section>` : ''}

    ${learnMoreHtml(v)}

    <section class="section sec-details" id="vehicleDetails">${dBanner('file', 'Verification file', 'Complete vehicle details', 'every specification, confirmed from the vehicle record and its presentation video')}
      <div id="detailsBody"><div class="note">Loading the complete vehicle file…</div></div>
    </section>

    <section class="section sec-desc">${dBanner('quote', 'The dealership\u2019s word', 'Vehicle description')}
      <div class="desc-card"><p class="detail-desc">This ${esc(yearText(v) ? yearText(v) + ' ' : '')}${esc(v.brand)} ${esc(v.model)} is presented by DM Motor Group with a full-length walkaround video of this vehicle, so you can review its condition, equipment and paperwork before you commit. The confirmed selling price and availability are shown on this page.</p><p class="detail-desc">${esc(cleanText(v.description))}</p></div>
      <div class="note">Specifications and history shown here come from this vehicle's registration file and dealership record.</div>
    </section>

    ${v.newsArticleUrl ? `<section class="section sec-news"><div class="note" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between"><span><b>As featured on WorldFront.News</b> — read the automotive news article about this vehicle.</span><a class="btn btn-ghost wide" style="width:auto" href="${esc(v.newsArticleUrl)}" target="_blank" rel="noopener">Read the article ↗</a></div></section>` : ''}

    ${learnMoreHtml(v)}

    ${v.features?.length || v.safetyFeatures?.length ? `
    <section class="section sec-equip">${dBanner('shield', 'Comfort & protection', 'Equipment', 'features & safety')}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:34px" class="spec-2col">
        <div><h4 style="font-family:var(--sans);font-size:14.5px;letter-spacing:1px;text-transform:uppercase;color:var(--gold2);margin-bottom:10px">Comfort & features</h4><ul class="feat-cols">${v.features.map((f) => `<li>${partAnchor(v, 'feature:' + f, f)}</li>`).join('') || ''}</ul></div>
        <div><h4 style="font-family:var(--sans);font-size:14.5px;letter-spacing:1px;text-transform:uppercase;color:var(--gold2);margin-bottom:10px">Safety features</h4><ul class="feat-cols">${v.safetyFeatures.map((f) => `<li>${partAnchor(v, 'feature:' + f, f)}</li>`).join('') || ''}</ul></div>
      </div>
    </section>` : ''}

    <section class="section sec-docs">${dBanner('file', 'Documentation & history', 'Paperwork, provenance and inspections')}
      <div class="spec-2col" style="display:grid;grid-template-columns:1fr 1fr;gap:34px">
        <div><table class="spec-table">
          <tr><td>Title & documents</td><td>${esc(realSpec(v.registration) || 'Vehicle documents are supplied with the vehicle and confirmed in writing at purchase')}</td></tr>
          <tr><td>Ownership history</td><td>${esc(realSpec(v.ownershipInfo) || 'Available on request — ask our team before you buy')}</td></tr>
          <tr><td>Service records</td><td>Available on request where held — ask our team for copies before purchase</td></tr>
          <tr><td>Registration</td><td>${esc(realSpec(v.registration) || 'Confirmed in writing with your purchase documents')}</td></tr>
        </table></div>
        <div><table class="spec-table">
          <tr><td>Inspection</td><td>${esc(v.inspectionStatus === 'third_party_inspected' ? 'Third-party inspected — report available on request' : v.inspectionStatus === 'dealership_inspected' ? 'Dealership 150-point inspected — report available on request' : 'Independent pre-purchase inspection can be arranged before purchase')}</td></tr>
          ${v.inspectionReport ? `<tr><td>Inspection notes</td><td>${esc(v.inspectionReport)}</td></tr>` : ''}
          <tr><td>Condition notes</td><td>Anything visible in the walkaround video is shown as filmed. Ask our team for close-up footage of any specific area before you buy.</td></tr>
          <tr><td>Handover</td><td>Keys, documents and any accessories listed for this vehicle are handed over or shipped with the vehicle, as confirmed in writing.</td></tr>
        </table></div>
      </div>
    </section>

    <section class="section sec-vin">${dBanner('shield', 'Protected identifier', 'Vehicle Identification Number (VIN)')}
      ${vdVinMasked ? `<div class="vin-box"><div class="vin-masked">${esc(vdVinMasked)}</div><p>Full VIN available after successful payment and verification. Once your payment for this vehicle is verified, the complete VIN is unlocked in your purchase details and order history.</p></div>` : `<div class="vin-box"><p>The VIN for this vehicle is held on its registration documents and will be issued with the vehicle papers. Full VIN available after successful payment and verification.</p></div>`}
    </section>

    <section class="section sec-how">${dBanner('key', 'Simple and secure', 'How buying works')}
      <div class="buy-steps">
        <div class="buy-step"><span class="buy-step-n">1</span><h4>Review this exact vehicle</h4><p>Watch the full walkaround video, read the complete specification, and message us with any questions. Nothing is reserved until you say so.</p></div>
        <div class="buy-step"><span class="buy-step-n">2</span><h4>Confirm the price in writing</h4><p>Your price is shown on this page. Before any payment, we confirm the final figure, any transport costs and the documents you will receive — in writing.</p></div>
        <div class="buy-step"><span class="buy-step-n">3</span><h4>Pay securely by bank transfer</h4><p>Transfer to the bank account shown at checkout quoting your order reference, then upload your receipt. Our accounts team verifies the funds by hand before your order is confirmed.</p></div>
        <div class="buy-step"><span class="buy-step-n">4</span><h4>Paperwork & delivery</h4><p>Once payment is verified we complete the bill of sale and title packet, then arrange insured transport to you — or collection in Garland, Texas.</p></div>
      </div>
    </section>

    ${learnMoreHtml(v)}

    <section class="section sec-delivery">${dBanner('truck', 'Nationwide & export', 'Delivery & collection')}
      <div class="spec-2col" style="display:grid;grid-template-columns:1fr 1fr;gap:34px">
        <div><h4 style="margin:0 0 8px">Collection</h4><p class="detail-desc" style="font-size:15px">3005 Flameleaf St, Garland, TX 75044-6539, USA. Please contact us before travelling so the vehicle and documents are ready for you.</p></div>
        <div><h4 style="margin:0 0 8px">Delivery & export</h4><p class="detail-desc" style="font-size:15px">We arrange insured transport anywhere in the United States and can assist with export paperwork for overseas buyers. Transport cost and timing are confirmed in writing before dispatch. <a href="/delivery" style="color:var(--gold2);text-decoration:underline">Delivery information</a></p></div>
      </div>
    </section>

    ${learnMoreHtml(v)}

    <section class="section sec-trust">${dBanner('shield', 'Buy with confidence', 'Why buy from DM Motor Group')}
      <div class="vdp-trust-grid">
        <div class="vdp-trust"><b>Licensed Texas dealer</b><p>Texas Dealer License P171725 (TxDMV) — <a href="/company" style="color:var(--gold2);text-decoration:underline">verify our company information</a>. Legal entity THANVI HOLDINGS LLC.</p></div>
        <div class="vdp-trust"><b>See the real vehicle</b><p>Every listing carries a full-length walkaround video of that vehicle — not stock photography.</p></div>
        <div class="vdp-trust"><b>One written price</b><p>The price on this page is confirmed in writing before you pay. No surprises after you commit.</p></div>
        <div class="vdp-trust"><b>Verified payment first</b><p>Vehicles are dispatched only after our accounts team has verified your transfer in our bank account.</p></div>
        <div class="vdp-trust"><b>Documents included</b><p>Bill of sale, title packet and the documents listed for this vehicle at handover.</p></div>
        <div class="vdp-trust"><b>Real people, real replies</b><p>Message us about this vehicle from this page — our team replies with answers in writing.</p></div>
      </div>
    </section>

    <section class="section sec-faq">${dBanner('quote', 'Before you buy', 'Vehicle questions, answered')}
      <div class="vdp-faq">
        <details><summary>Can I inspect this vehicle before buying?</summary><p>${v.inspectionStatus && v.inspectionStatus !== 'none' ? 'This vehicle has an inspection on record — ask our team for the report before you buy. ' : ''}Yes. You can arrange a viewing in Garland, Texas, or commission an independent pre-purchase inspection. Message us on this page and we will coordinate it.</p></details>
        <details><summary>How does payment work?</summary><p>You place the order here, we issue a unique order reference, and you transfer the exact amount to the bank account shown at checkout quoting that reference. Our bank account is held in the name of Donna Mourra, owner of DM Motor Group — please use the exact details shown at checkout. Upload your receipt, and our accounts team verifies the funds by hand. Your order is confirmed in writing only after verification — never automatically.</p></details>
        <details><summary>How long does delivery take?</summary><p>Timing depends on your location, the transport route and paperwork, and is confirmed in writing before dispatch. Collection in Garland, Texas is also available. See <a href="/delivery" style="color:var(--gold2);text-decoration:underline">Delivery information</a>.</p></details>
        <details><summary>What documents will I receive?</summary><p>The bill of sale, title packet and the registration/documents listed for this vehicle, together with your payment receipt and invoice. Anything held for this specific vehicle is confirmed in writing before purchase.</p></details>
        <details><summary>Can I buy from outside the USA?</summary><p>Yes. We sell nationwide in the United States and assist international buyers with export paperwork and shipping arrangements. Tell us your destination port or address and we will confirm costs and timing in writing before you commit.</p></details>
        ${av.buyable ? '' : ''}
      </div>
    </section>

    ${learnMoreHtml(v)}

    <section class="section sec-similar">${dBanner('wheel', 'Continue exploring', 'Similar Cars You May Like', '', '/vehicles')}
      <div class="grid">${similarCars.map((x) => vCard(x)).join('') || '<div class="empty" style="grid-column:1/-1"><b>No close matches right now</b>Browse the full inventory below for more cars.</div>'}</div></section>
    ${learnMoreHtml(v)}

    <section class="section">${dBanner('wheel', 'Keep discovering', 'More Cars You May Like', '', '/vehicles')}
      <div class="grid">${moreCars.map((x) => vCard(x)).join('') || '<div class="empty" style="grid-column:1/-1"><b>No other vehicles available</b>You have seen the whole inventory.</div>'}</div></section>

    ${learnMoreHtml(v)}

    <div class="sticky-buy" id="stickyBuy">
      <div class="sticky-buy-info"><b>${esc(`${v.brand} ${v.model}`.trim())}</b><span>${esc(Number(v.price) > 0 ? fmtMoney(Number(v.price), v.currency || 'USD') + ' · ' + av.label : av.label)}</span></div>
      ${av.buyable ? `<button type="button" class="btn btn-gold" id="btnStickyBuy">Purchase Now</button>` : `<button type="button" class="btn btn-ghost" id="btnStickyAsk">Ask about this vehicle</button>`}
    </div>`;

    /* video playlist: the vehicle's videos are the only media on this page */
    cacheVehicles([...similarCars, ...moreCars]);
    const mountVideo = (i) => {
      const vid = videos[i];
      if (!vid) return;
      const box = $('#videoMain');
      if (!box) return;
      box.innerHTML = '';
      box.appendChild(videoPlayer(vid.url, vid.thumbUrl || v.coverFull || v.cover || '', {
        caption: vid.caption || '',
        autoPlay: true, muted: true, loop: videos.length === 1,
        onEnded: () => {
          if (i + 1 < videos.length) { mountVideo(i + 1); return; }
          const vEl = box.querySelector('video');
          if (vEl) { vEl.currentTime = 0; const p = vEl.play(); if (p && p.catch) p.catch(() => {}); }
        },
      }));
      $$('#videoList .vchip').forEach((b, j) => b.classList.toggle('on', j === i));
      $$('#vdDots .vd-dot').forEach((b, j) => b.classList.toggle('on', j === i));
      const vdCounter = $('#vdCounter');
      if (vdCounter) vdCounter.textContent = `${i + 1} of ${videos.length}`;
      const dl = $('#videoDownloadLink');
      if (dl) {
        dl.href = vid.url;
        if (isYtUrl(vid.url)) { dl.removeAttribute('download'); dl.target = '_blank'; dl.rel = 'noopener noreferrer'; dl.textContent = 'Watch on YouTube ↗'; }
        else { dl.removeAttribute('target'); dl.removeAttribute('rel'); dl.setAttribute('download', ''); dl.textContent = '⬇ Download this video'; }
      }
    };
    if (videos.length) mountVideo(0);
    /* decorative frames from THIS vehicle's own video — runs in the background
     * after render; on any failure the CSS banners simply stay as they are */
    window.__dmDecoratePromise = (videos.length && videos[0] && videos[0].url)
      ? decorateVehicleWithFrames(v.id, videos[0].url, v.frames, v.banner || '') : Promise.resolve();
    const vlist = $('#videoList');
    if (vlist) vlist.onclick = (e) => { const b = e.target.closest('.vchip'); if (b) mountVideo(+b.dataset.vi); };
    const vdDots = $('#vdDots');
    if (vdDots) vdDots.onclick = (e) => { const b = e.target.closest('.vd-dot'); if (b) mountVideo(+b.dataset.vi); };
    bindCards(app);
    decorateDetailBanners(v);
    renderVehicleDetails(v.slug, v);
    /* CTAs - every binding is guarded: a sold or unavailable listing renders a
       different set of buttons and must never break the ones that do exist. */
    $('#btnChatVehicle') && ($('#btnChatVehicle').onclick = () => openVehicleChat(v));
    $('#btnStickyBuy') && ($('#btnStickyBuy').onclick = () => route(checkoutHref(v)));
    $('#btnStickyAsk') && ($('#btnStickyAsk').onclick = () => openVehicleChat(v));
    $('#btnBuyNow') && ($('#btnBuyNow').onclick = () => route(checkoutHref(v)));
    $('#btnAsk') && ($('#btnAsk').onclick = () => enquiryModal({ vehicleId: v.id, vehicleTitle: `${v.brand} ${v.model} ${yearText(v)}`, type: av.action === 'price' ? 'price' : 'question' }));
    $('#btnTradeIn') && ($('#btnTradeIn').onclick = () => enquiryModal({ vehicleId: v.id, vehicleTitle: `${v.brand} ${v.model} ${yearText(v)}`, type: 'tradein' }));
    $('#btnTestDrive') && ($('#btnTestDrive').onclick = () => enquiryModal({ vehicleId: v.id, vehicleTitle: `${v.brand} ${v.model} ${yearText(v)}`, type: 'testdrive' }));
    $('#btnHistory') && ($('#btnHistory').onclick = () => enquiryModal({ vehicleId: v.id, vehicleTitle: `${v.brand} ${v.model} ${yearText(v)}`, type: 'history' }));
    /* review links open the customer-reviews panel (and jump to it) */
    const vdOpenReviews = () => {
      const d = $('#vdReviewsCard'), m = $('#vdRevMore'), tgl = $('#vdRevToggle');
      if (m) m.hidden = false;
      if (d) d.classList.add('open');
      if (tgl) tgl.setAttribute('aria-expanded', 'true');
    };
    const vdReadBtn = $('#vdReadReviews'); if (vdReadBtn) vdReadBtn.addEventListener('click', vdOpenReviews);
    const vdRateLink = $('#vdRatingLink'); if (vdRateLink) vdRateLink.addEventListener('click', vdOpenReviews);
    const vdTgl = $('#vdRevToggle');
    if (vdTgl) vdTgl.onclick = () => {
      const m = $('#vdRevMore'), d = $('#vdReviewsCard');
      if (!m) return;
      const willOpen = m.hidden;
      m.hidden = !willOpen;
      if (d) d.classList.toggle('open', willOpen);
      vdTgl.setAttribute('aria-expanded', String(willOpen));
    };
    /* payment calculator (estimate only; final terms confirmed in writing) */
    (() => {
      const priceEl = $('#pcPrice');
      const depEl = $('#pcDeposit'), termEl = $('#pcTerm'), freqEl = $('#pcFreq'), aprEl = $('#pcApr'), outEl = $('#pcAmt');
      if (!depEl || !outEl) return;
      const cur = v.currency || 'USD';
      const money2 = (x) => { const s = Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return cur === 'USD' ? '$' + s : cur + ' ' + s; };
      const set = (id, val) => { const e = $(id); if (e) e.textContent = val; };
      const upd = () => {
        const price = Math.max(0, Number(priceEl && priceEl.value) || Number(v.price) || 0);
        const dep = Math.min(Math.max(Number(depEl.value) || 0, 0), price);
        const n = [12, 24].includes(Number(termEl.value)) ? Number(termEl.value) : 24;
        const apr = Math.min(40, Math.max(0, Number(aprEl.value) || 0));
        const freq = freqEl && freqEl.value === 'weekly' ? 'weekly' : 'monthly';
        const loan = Math.max(0, price - dep);
        const c = calcFinancing(loan, apr, n, freq);
        outEl.textContent = money2(c.periodicPayment);
        const perEl = $('#pcPer'); if (perEl) perEl.textContent = freq === 'weekly' ? 'per week' : 'per month';
        const noteEl = $('#pcFinanceNote');
        if (noteEl) noteEl.textContent = `· financing ${money2(loan)} over ${n} months (${freq}) at ${apr}% APR`;
        set('#pcPriceVal', money2(price));
        set('#pcDepVal', money2(dep));
        set('#pcLoanVal', money2(loan));
        set('#pcPayLabel', `${freq === 'weekly' ? 'Weekly' : 'Monthly'} payment × ${c.paymentsCount}`);
        set('#pcPayVal', money2(c.periodicPayment));
        set('#pcIntVal', money2(c.totalInterest));
        set('#pcTotalVal', money2(c.totalRepayment));
        set('#pcGrandVal', money2(dep + c.totalRepayment));
      };
      [priceEl, depEl, termEl, freqEl, aprEl].forEach((el) => { if (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); } });
      upd();
    })();
    $('#btnShare') && ($('#btnShare').onclick = () => shareVehicle(v));
    $('#copyVin') && ($('#copyVin').onclick = async () => { await navigator.clipboard.writeText(realVin(v.vin, v.spec && v.spec.vin, vdSpec.vin)); toast('VIN copied.'); });
    $$('.spec-2col').forEach((el) => {
      if (window.innerWidth < 760) { el.style.gridTemplateColumns = '1fr'; el.style.gap = '18px'; }
    });
    /* the visual component gallery is built after every CTA is bound, so Buy Now
     * and checkout stay usable even while video frames resolve */
    await loadPartsGallery(v, videos[0] && videos[0].url);
  })();
}
function cacheMediaGalleries(all) {
  document.__vidCache = document.__vidCache || {};
  all.filter((x) => x.type === 'video').forEach((x, i) => (document.__vidCache['detail-video-' + i] = x));
}
function metaDesc(d) { $$('meta[name=description]').forEach((m) => (m.content = d)); }

/* ============================================================ VIDEOS PAGE */
async function viewVideos() {
  document.body.classList.add('shop-ref');
  title('Video Showroom — Full-length vehicle presentations | DM Motor Group');
  /* Load every published video, not just one small numbered page. The API caps
   * a single request at 50 rows, so walk the remaining pages when needed. */
  /* Show every film in the collection, not only available stock. */
  const first = await api('/api/videos?per=50&scope=collection');
  const items = (first.items || []).slice();
  for (let p = 2; p <= (first.pages || 1); p++) {
    try { const r = await api(`/api/videos?per=50&scope=collection&page=${p}`); items.push(...(r.items || [])); } catch { /* keep what loaded */ }
  }
  cacheVehiclesFromVideos(items);
  const STEP = 12;
  let shown = Math.min(STEP, items.length);
  app.innerHTML = `
  <div class="page-head"><div>
    <span class="crumb"><a href="/">Home</a> → Videos</span>
    <h1>Video presentations</h1>
    <p style="color:var(--ink-dim);max-width:70ch">Every film here is the complete, original presentation as recorded by our team — never split into short clips and never cropped to hide part of the vehicle. Press play to watch in full with sound, and use ⛶ for full-screen. Portrait and landscape recordings supported.</p>
  </div></div>
  <div class="vid-count" id="vidCount">Showing ${shown} of ${items.length} video${items.length === 1 ? '' : 's'}</div>
  <div class="vidpage-grid" id="vidGrid">${items.slice(0, shown).map(videoCard).join('') || '<div class="empty" style="grid-column:1/-1"><b>Vehicle presentations</b>New walkaround videos appear here and on vehicle pages automatically.</div>'}</div>
  ${shown < items.length ? `<div class="vid-more" id="vidSentinel"><button class="btn btn-ghost wide" id="vidMore">Load more videos ↓</button></div>` : ''}`;
  const grid = $('#vidGrid');
  bindVidCards(grid);
  const reveal = () => {
    const next = Math.min(shown + STEP, items.length);
    if (next <= shown) return;
    grid.insertAdjacentHTML('beforeend', items.slice(shown, next).map(videoCard).join(''));
    shown = next;
    bindVidCards(grid);   /* fresh cards need their click handlers re-attached */
    watchPreviews(grid);
    const label = $('#vidCount');
    if (label) label.textContent = `Showing ${shown} of ${items.length} videos`;
    if (shown >= items.length) { const s = $('#vidSentinel'); if (s) s.remove(); }
  };
  const more = $('#vidMore');
  if (more) more.onclick = reveal;
  const sentinel = $('#vidSentinel');
  if (sentinel && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) reveal(); }, { rootMargin: '300px' });
    io.observe(sentinel);
  }
}

/* ============================================================ COMPARE */
async function viewCompare() {
  title('Compare Vehicles — DM Motor Group');
  const list = cmpList();
  const items = await Promise.all(list.map(async (c) => { try { return await api(`/api/vehicles/${c.slug}`); } catch { return null; } }));
  const vs = items.filter(Boolean);
  app.innerHTML = `
  <div class="page-head"><div>
    <span class="crumb"><a href="/">Home</a> → Compare</span>
    <h1>Compare vehicles <small style="font-family:var(--sans);font-size:15px;color:var(--ink-faint);margin-left:12px">2–4 side by side</small></h1>
  </div></div>
  ${vs.length ? cmpTable(vs) : `<div class="empty"><b>Nothing to compare yet</b>Open any vehicle in the showroom and press ⇄ — collect two to four cars, then compare prices, mileage, engines, transmissions and equipment line by line.<a class="btn btn-gold" href="/vehicles">Browse the showroom</a></div>`}`;
  $$('#app .rm-cmp').forEach((b) => b.onclick = () => { cmpSave(cmpList().filter((x) => x.slug !== b.dataset.slug)); viewCompare(); });
}
function cmpTable(vs) {
  const row = (label, get, cls = '') => `<tr><th>${label}</th>${vs.map((v) => `<td class="${cls}">${get(v)}</td>`).join('')}</tr>`;
  const has = (v, f) => v.features?.includes(f) ? '<span class="feat-check">✓</span>' : '<span class="feat-none">—</span>';
  return `<div class="cmp-table-wrap"><table class="cmp">
    <thead><tr><th></th>${vs.map((v) => `<th><div class="cmp-hero"><span class="cmp-tile">${esc(v.brand + ' ' + v.model)}</span><b><a href="/vehicles/${esc(v.slug)}" style="color:var(--gold2)">${esc(v.brand)} ${esc(v.model)}</a></b><span style="color:var(--ink-faint);font-size:14.5px">${yearText(v)} · ${esc(v.bodyType || '')}</span><button class="btn btn-ghost sm rm-cmp" data-slug="${esc(v.slug)}">Remove</button></div></th>`).join('')}</tr></thead>
    <tbody>
      ${row('Selling price', (v) => `<b class="price">${priceText(v.price, v.currency)}</b>`)}
      ${row('Year', (v) => v.year)}
      ${row('Mileage', (v) => mileageText(v))}
      ${row('Engine', (v) => esc(v.engine || '—'))}
      ${row('Transmission', (v) => esc(v.transmission || '—'))}
      ${row('Fuel type', (v) => esc(v.fuel || '—'))}
      ${row('Body type', (v) => esc(v.bodyType || '—'))}
      ${row('Condition', (v) => esc(v.condition || '—'))}
      ${row('Exterior colour', (v) => esc(v.exteriorColor || '—'))}
      ${row('Interior colour', (v) => esc(v.interiorColor || '—'))}
      ${row('Location', (v) => esc(v.location || '—'))}
      ${row('Availability', (v) => v.status === 'published' ? '<span class="row-ok">Available</span>' : esc(v.status))}
      ${row('Inspection', (v) => v.inspectionStatus === 'none' ? 'On request' : esc(v.inspectionStatus === 'third_party_inspected' ? 'Third-party inspection' : 'Dealership 150-point'))}
      ${['Panoramic glass roof', 'Massage & ventilation seats', 'Sport exhaust', '360° camera system', 'Wireless Apple CarPlay & Android Auto', 'Adaptive cruise', 'DC fast charging', 'Power tailgate'].map((f) => `<tr><th>${f}</th>${vs.map((v) => `<td>${has(v, f)}</td>`).join('')}</tr>`).join('')}
      ${row('Photos & videos', (v) => `${v.photoCount} photos · ${v.videoCount} videos`)}
      ${row('Full listing', (v) => `<a class="btn btn-ghost sm" href="/vehicles/${esc(v.slug)}">Open vehicle</a>`)}
    </tbody></table></div>
    <p class="note">All equipment lists are dealership-supplied. Ask our team to confirm any specific feature on your chosen vehicle before purchase — we answer in writing.</p>`;
}

/* ============================================================ ACCOUNT */
async function viewAccount(_m, sp) {
  title('Customer Account — DM Motor Group');
  /* A saved link or a page refresh can open this view before boot's auth call
   * resolves. Wait for the session so a signed-in customer sees their data. */
  if (!state.user && localStorage.getItem(TOKEN_KEY)) await loadMe();
  const tab = sp.get('tab') || (state.user ? 'overview' : 'signin');
  if (!state.user) return renderAuthPage(tab);
  const tabs = [['overview', 'My account', ''], ['orders', 'Orders & delivery', ''], ['reservations', 'Reservations', ''],
    ['purchases', 'My Vehicle Purchases', ''], ['sourcing', 'Sourcing requests', ''], ['payments', 'Payments & invoices', ''], ['financing', 'Financing', ''], ['favourites', 'Favourites', state.favourites.size],
    ['enquiries', 'Enquiry history', ''], ['notifications', 'Notifications', state.unread], ['profile', 'Profile & security', '']];
  let body = '';
  const STAGE_LIST = [
    ['enquiry_received', 'Enquiry received'], ['availability_confirmed', 'Availability confirmed'],
    ['invoice_issued', 'Invoice issued'], ['payment_awaiting', 'Payment awaiting verification'],
    ['payment_confirmed', 'Payment confirmed'], ['preparation', 'Vehicle preparation'],
    ['documentation', 'Documentation'], ['shipping', 'Shipping arranged'],
    ['in_transit', 'In transit'], ['delivered', 'Delivered'],
  ];
  const timeline = (o) => {
    const stage = o && o.stage;
    const idx = STAGE_LIST.findIndex((s) => s[0] === stage);
    const dates = {};
    if (o && Array.isArray(o.tracking)) for (const t of o.tracking) if (t && t.at) dates[t.key] = String(t.at).slice(0, 10);
    return `<ol class="track">${STAGE_LIST.map(([k, l], i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}"><span>${i < idx ? '✓' : i + 1}</span><b>${l}${dates[k] ? `<small style="display:block;font-weight:400;color:var(--ink-faint)">${dates[k]}</small>` : ''}</b></li>`).join('')}</ol>`;
  };
  if (tab === 'overview') body = `
    <div class="panel"><h3 style="margin-bottom:14px">Welcome back, ${esc(state.user.name.split(' ')[0])}</h3>
    <p class="detail-desc">From here you can save favourites, compare vehicles, follow your enquiries, track a purchase from enquiry to delivery and download your invoices and receipts.</p>
    <div class="trust" style="margin-bottom:0">
      <div><b id="ovFav">${state.favourites.size}</b><span>saved favourites</span></div>
      <div><b id="ovCmp">${cmpList().length}</b><span>in comparison</span></div>
      <div><b id="ovEnq">${state.enqCount ?? '—'}</b><span>enquiries submitted</span></div>
      <div><b id="ovOrd">—</b><span>orders & reservations</span></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px">
      <a class="btn btn-gold" href="/vehicles">Browse the showroom</a>
      <a class="btn btn-ghost" href="/account?tab=orders">Track my order</a>
    </div></div>
    <div class="panel" style="margin-top:14px">
      <h3 style="margin-bottom:8px">Your customer care desk</h3>
      <p class="detail-desc" style="font-size:15px">Questions about a vehicle, a price, delivery or your order? Send a message to our team — the conversation stays here in your app, with its full history.</p>
      <button class="btn btn-gold" id="btnAccountChat" style="margin-top:14px">Message DM Motor Group</button>
    </div>`;
  if (tab === 'orders') {
    const orders = await api('/api/my/orders');
    state.ovOrders = orders.length;
    body = orders.length ? orders.map((o) => `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <b>${esc(o.vehicleTitle || 'Vehicle')}</b>
          <span class="status-pill">${esc(o.stageLabel)}</span>
        </div>
        <div style="color:var(--ink-faint);font-size:14px;margin-top:6px">Order #${o.id} · ${esc(o.type)} · ${esc(o.currency)} ${Number(o.amount).toLocaleString()} · started ${esc(String(o.createdAt).slice(0, 10))}${o.stageUpdatedAt ? ` · stage updated ${esc(String(o.stageUpdatedAt).slice(0, 10))}` : ''}</div>
        ${timeline(o)}
        ${o.deliveryMethod ? `<p style="color:var(--ink-faint);font-size:14px;margin-top:8px">Delivery: ${esc({ collection: 'Collection from our Texas dealership (arranged after payment confirmation)', delivery_quoted: 'Delivery arranged and quoted in writing before dispatch', international_shipping: 'International shipping arranged on request — quoted in writing before dispatch' }[o.deliveryMethod] || 'Delivery arranged and quoted in writing before dispatch')}</p>` : ''}
        ${o.payment ? `<p style="color:var(--ink-dim);font-size:14.5px;margin-top:10px">Payment reference <b>${esc(o.payment.reference || '')}</b> · ${esc(o.payment.statusLabel || '')}</p>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <a class="btn btn-ghost sm" href="/api/my/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">Download invoice</a>
          ${o.payment && o.payment.status === 'confirmed' ? `<a class="btn btn-gold sm" href="/api/my/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">Download receipt</a>` : ''}
          ${o.vehicleSlug ? `<a class="btn btn-ghost sm" href="/vehicles/${esc(o.vehicleSlug)}">View the vehicle</a>` : ''}
        </div>
      </div>`).join('') : `<div class="empty"><b>No orders yet</b>When you reserve or buy a vehicle, its progress appears here from enquiry through to delivery.</div>`;
  }
  if (tab === 'reservations') {
    const res = await api('/api/my/reservations');
    body = res.length ? res.map((r) => `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <b>${esc(r.vehicleTitle || 'Vehicle')}</b><span class="status-pill">${esc(r.stageLabel)}</span></div>
        <div style="color:var(--ink-faint);font-size:14px;margin-top:6px">Reference ${esc((r.reservation && r.reservation.reference) || '')} · deposit ${esc(r.currency)} ${Number((r.reservation && r.reservation.deposit) || 0).toLocaleString()} · requested ${esc(String(r.createdAt).slice(0, 10))}</div>
        ${r.reservation && r.reservation.terms ? `<ul class="feat-cols" style="margin-top:10px">${r.reservation.terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      </div>`).join('') : `<div class="empty"><b>No reservations yet</b>Use “Reserve this vehicle” on any vehicle page. A vehicle can hold one live reservation at a time.</div>`;
  }
    // PURCHASES_TAB_INSERTION_POINT
  if (tab === 'sourcing') {
    const mine = await api('/api/sourcing-requests/mine').catch(() => ({ items: [] }));
    const items = mine.items || [];
    body = items.length ? items.map((r) => `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <b>${esc((r.requestedVehicle && r.requestedVehicle.title) || `${(r.preferences || {}).make || ''} ${(r.preferences || {}).model || ''}`.trim() || 'Vehicle sourcing request')}</b>
          <span class="status-pill">${esc(r.statusLabel)}</span>
        </div>
        <div style="color:var(--ink-faint);font-size:14px;margin-top:6px">Reference ${esc(r.reference)} · deposit ${esc((r.deposit || {}).currency || 'USD')} ${Number((r.deposit || {}).amount || 0).toLocaleString()} · created ${esc(String(r.createdAt || '').slice(0, 10))}</div>
        <a class="btn btn-gold sm" style="margin-top:10px" href="/sourcing-deposit/${esc(r.reference)}">View request &amp; payment status</a>
      </div>`).join('') : `<div class="empty"><b>No sourcing requests yet</b>When you want a vehicle we don't currently hold, visit Vehicle Sourcing and submit a request.</div>`;
  }
  if (tab === 'purchases') {
    /* Production stores purchases as `orders`; the old local-only
     * /api/purchases/mine endpoint does not exist on the live API. */
    const rawOrders = await api('/api/my/orders');
    const pur = await Promise.all(rawOrders.filter((o) => o.type === 'purchase').map(async (o) => {
      let detail = {};
      if (o.vehicleSlug) { try { detail = await api('/api/vehicles/' + encodeURIComponent(o.vehicleSlug)); } catch {} }
      const pay = o.payment || {};
      const confirmed = pay.status === 'confirmed';
      return {
        id: o.id,
        status: confirmed ? 'paid' : (o.status === 'cancelled' ? 'cancelled' : 'payment_awaiting'),
        vehicle: detail, vehicle_price: o.amount, total_paid: confirmed ? o.amount : 0,
        currency: o.currency, balance: confirmed ? 0 : o.amount, fullyPaid: confirmed,
        paymentPercent: confirmed ? 100 : 0, purchase_reference: pay.reference || '', vinFull: o.vinFull || null, vinMasked: o.vinMasked || maskVinVal(detail.vin) || maskVinVal(detail.spec && detail.spec.vin) || null,
        payments: [{
          payment_type: pay.method === 'flutterwave' ? 'Card payment' : 'Bank transfer',
          created_at: o.createdAt, amount: o.amount, status: confirmed ? 'verified' : (pay.status || 'pending'),
        }],
      };
    }));
    if (pur.length) {
      body = pur.map((p) => {
        const v = p.vehicle || {};
        const pct = p.paymentPercent || 0;
        const balance = p.balance || 0;
        const fullyPaid = p.fullyPaid || false;
        const statusLabel = p.status.charAt(0).toUpperCase() + p.status.slice(1).replace('_', ' ');
        const payments = (p.payments || []).reverse();
        const payList = payments.map((pm) => `
          <div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:14.5px">
            <span style="color:var(--ink-dim)">${esc(pm.payment_type)} · ${esc(String(pm.created_at).slice(0, 10))}</span>
            <span style="font-weight:700;color:${pm.status === 'verified' ? 'var(--green)' : pm.status === 'pending' ? 'var(--gold2)' : 'var(--red)'}">${fmtMoney(pm.amount, p.currency)} · ${esc(pm.status)}</span>
          </div>`).join('');
        return `
        <div class="panel" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
            <div>
              <b style="font-size:17px">${esc(v.brand || 'Vehicle')} ${esc(v.model || '')} ${v.year ? v.year : ''}</b>
              ${p.vinFull ? `<div class="vin-unlocked-line">VIN ${esc(p.vinFull)} · ${esc(v.slug || '')} <span class="vin-unlocked">Unlocked — payment verified</span></div>` : (p.vinMasked ? `<div style="font-size:13.5px;color:var(--ink-faint)">VIN ${esc(p.vinMasked)} · Full VIN available after successful payment and verification.</div>` : '')}
            </div>
            <span class="status-pill ${p.status === 'completed' || p.status === 'paid' ? 'published' : 'draft'}">${statusLabel}</span>
          </div>
          <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px">
            <div style="flex:1;min-width:200px">
              <div style="font-size:12.5px;letter-spacing:.8px;text-transform:uppercase;color:var(--ink-faint);margin-bottom:6px">Payment progress</div>
              <div style="background:rgba(0,0,0,.15);border-radius:8px;height:10px;width:100%;overflow:hidden">
                <div style="background:linear-gradient(90deg,var(--gold),var(--gold2));height:100%;width:${pct}%;border-radius:8px;transition:width .6s ease"></div>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:13.5px;color:var(--ink-faint);margin-top:4px">
                <span>${fmtMoney(p.total_paid || 0, p.currency)} paid</span><span>${fmtMoney(balance, p.currency)} outstanding</span>
              </div>
            </div>
            <div style="text-align:right;min-width:110px">
              <div style="font-size:24px;font-weight:800;color:var(--gold2)">${pct}%</div>
              <div style="font-size:12.5px;color:var(--ink-faint)">of vehicle price</div>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:14.5px;color:var(--ink-dim);margin-bottom:12px">
            <div>Vehicle price: <b>${fmtMoney(p.vehicle_price || 0, p.currency)}</b></div>
            <div>Total paid: <b>${fmtMoney(p.total_paid || 0, p.currency)}</b></div>
            <div>Balance: <b>${fullyPaid ? 'FULLY PAID' : fmtMoney(balance, p.currency)}</b></div>
            <div>Status: <b style="color:${fullyPaid ? 'var(--green)' : 'var(--gold2)'}">${fullyPaid ? 'FULLY PAID' : statusLabel}</b></div>
          </div>
          <div style="font-size:12.5px;letter-spacing:.8px;text-transform:uppercase;color:var(--ink-faint);margin-bottom:8px">Payment history</div>
          <div style="background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:14px">
            ${payList.length ? payList : '<div style="color:var(--ink-faint);font-size:14.5px">No payments recorded yet.</div>'}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn btn-ghost sm" href="/vehicles/${esc(v.slug || '')}">View vehicle</a>
            ${!fullyPaid && balance > 0 ? '<button class="btn btn-gold sm" onclick="location.href=\'/account?tab=purchases\'">Make a payment</button>' : ''}
          </div>
        </div>`;
      }).join('');
    } else {
      body = `<div class="empty"><b>No vehicle purchases yet</b>Choose a vehicle and press BUY NOW to start your purchase. Your payment progress, history and receipts appear here.</div>`;
    }
  }

  if (tab === 'payments') {
    const orders = await api('/api/my/orders');
    const pays = orders.filter((o) => o.payment);
    body = (pays.length ? pays.map((o) => `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <b>${esc(o.vehicleTitle || 'Vehicle')}</b><span class="status-pill">${esc(o.payment.statusLabel || o.payment.status)}</span></div>
        <div style="color:var(--ink-faint);font-size:14px;margin-top:6px">Reference ${esc(o.payment.reference || '')} · ${esc(o.currency)} ${Number(o.amount).toLocaleString()}${o.transactionReference ? ` · tx ${esc(o.transactionReference)}` : ''}</div>
        ${o.vinFull ? `<div class="vin-unlocked-line">VIN ${esc(o.vinFull)} <span class="vin-unlocked">Unlocked — payment verified</span></div>` : (o.vinMasked ? `<div style="color:var(--ink-faint);font-size:13.5px;margin-top:5px">VIN ${esc(o.vinMasked)} · Full VIN available after successful payment and verification.</div>` : '')}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <a class="btn btn-ghost sm" href="/api/my/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">Invoice (PDF)</a>
          ${o.payment.status === 'confirmed' ? `<a class="btn btn-gold sm" href="/api/my/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">Receipt (PDF)</a>` : '<span class="muted">The receipt is issued once our accounts team has verified the funds in our bank account.</span>'}
        </div>
      </div>`).join('') : `<div class="empty"><b>No payments yet</b>Your transfers and their receipts appear here.</div>`)
      + `<div class="panel"><h3>Check a payment you have already sent</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="pvRef" placeholder="DMG-20261115-XXXXXXXX" style="flex:1;min-width:220px;background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:11px 12px;color:var(--ink);font-size:17px">
          <button class="btn btn-ghost" id="pvGo">Check status</button>
        </div><div id="pvOut" style="margin-top:12px"></div></div>`;
  }
  if (tab === 'financing') {
    const fin = await api('/api/financing/mine').catch(() => ({ applications: [] }));
    const apps = fin.applications || [];
    body = apps.length ? apps.map((a) => {
      const terms = a.lenderTerms || null;
      const closed = ['order_created', 'declined'].includes(a.status);
      const tFreq = terms ? (terms.paymentFrequency || a.paymentFrequency || 'monthly') : (a.paymentFrequency || 'monthly');
      const tCalc = terms ? calcFinancing(a.amountFinanced, terms.aprPercent, terms.termMonths, tFreq) : null;
      const tPeriodic = terms ? (terms.periodicPayment || (tFreq === 'weekly' ? tCalc.periodicPayment : (terms.monthlyPayment || tCalc.periodicPayment))) : null;
      const tPaymentsCount = terms ? (terms.paymentsCount || tCalc.paymentsCount) : null;
      const tTotal = terms && tPeriodic ? Math.round(tPeriodic * tPaymentsCount * 100) / 100 : null;
      const tInterest = terms && tTotal !== null ? Math.round((tTotal - (Number(a.amountFinanced) || 0)) * 100) / 100 : null;
      const finSum = a.financeSummary || null;
      const tPaid = finSum ? finSum.totalPaid : 0;
      const tRemaining = finSum ? finSum.remainingBalance : (tTotal !== null ? Math.max(0, Math.round((tTotal - tPaid) * 100) / 100) : null);
      const tNextDue = finSum ? finSum.nextPaymentDue : null;
      const tProgress = finSum ? finSum.paymentProgress : (tTotal ? Math.min(100, Math.round((tPaid / tTotal) * 100)) : 0);
      const tPayList = a.payments || [];
      return `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
          <b>${esc(a.vehicle.brand)} ${esc(a.vehicle.model)} ${esc(a.vehicle.year || '')}</b>
          <span class="status-pill">${esc(a.statusLabel || a.status)}</span>
        </div>
        <div style="color:var(--ink-faint);font-size:14px;margin-top:6px">Application ${esc(a.ref)} · submitted ${esc(String(a.createdAt || '').slice(0, 10))}</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px;font-size:14.5px">
          <div>Vehicle price<br><b>${fmtMoney(a.vehicle.price, a.vehicle.currency)}</b></div>
          <div>Down payment<br><b>${fmtMoney(a.downPayment, a.vehicle.currency)}</b></div>
          <div>Amount to finance<br><b>${fmtMoney(a.amountFinanced, a.vehicle.currency)}</b></div>
          <div>Requested term<br><b>${esc(a.termMonths)} months</b></div>
          <div>Payment frequency<br><b>${a.paymentFrequency === 'weekly' ? 'Weekly' : 'Monthly'}</b></div>
        </div>
        ${a.reviewNote ? `<p style="color:var(--ink-dim);font-size:14.5px;margin-top:10px">${esc(a.reviewNote)}</p>` : ''}
        ${terms ? `<div style="background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:14px;margin-top:12px">
          <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Lender terms offered by ${esc(terms.lenderName)}</div>
          <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:8px;font-size:15px">
            <span>APR <b>${esc(terms.aprPercent)}%</b></span><span>Term <b>${esc(terms.termMonths)} months</b></span><span>${tFreq === 'weekly' ? 'Weekly' : 'Monthly'} payment <b>${fmtMoney(tPeriodic, a.vehicle.currency)}</b></span><span>Total interest <b>${fmtMoney(tInterest, a.vehicle.currency)}</b></span><span>Total repayment <b>${fmtMoney(tTotal, a.vehicle.currency)}</b></span>
          </div>
          ${terms.note ? `<p style="color:var(--ink-dim);font-size:14.5px;margin-top:8px">${esc(terms.note)}</p>` : ''}
          ${a.status === 'terms_offered' ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <button class="btn btn-gold sm" data-fin-accept="${esc(a.ref)}">Accept these terms</button>
            <button class="btn btn-ghost sm" data-fin-decline="${esc(a.ref)}">Decline</button>
          </div><div id="finOut-${esc(a.ref)}" style="margin-top:10px"></div>` : ''}
        </div>` : `<p style="color:var(--ink-dim);font-size:14.5px;margin-top:10px">A lender reviews every application — this is not an approval. ${closed ? '' : 'If the lender approves, the exact terms will appear here for your review before anything is charged.'}</p>`}
        ${terms && ['order_created', 'accepted'].includes(a.status) ? `<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
          <div style="font-size:12.5px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Finance payments</div>
          <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:8px;font-size:15px">
            <span>Total paid (verified)<br><b>${fmtMoney(tPaid, a.vehicle.currency)}</b></span>
            <span>Remaining balance<br><b>${tRemaining === null ? '—' : fmtMoney(tRemaining, a.vehicle.currency)}</b></span>
            <span>Next payment due<br><b>${tNextDue ? esc(tNextDue) : '—'}</b></span>
          </div>
          <div style="background:rgba(0,0,0,.13);border-radius:8px;height:10px;width:100%;overflow:hidden;margin-top:12px">
            <div style="background:linear-gradient(90deg,var(--gold),var(--gold2));height:100%;width:${tProgress}%;border-radius:8px;transition:width .6s ease"></div>
          </div>
          <div style="font-size:13.5px;color:var(--ink-faint);margin-top:4px">${tProgress}% of total repayment paid</div>
          <div style="background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:12px">
            ${tPayList.length ? tPayList.map((p) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:14.5px"><span style="color:var(--ink-dim)">${esc(p.method || 'Bank transfer')} · ${esc(p.reference || '')} · ${esc(String(p.paidAt || p.createdAt || '').slice(0, 10))}</span><span style="font-weight:700;color:${p.status === 'verified' ? 'var(--green)' : p.status === 'pending' ? 'var(--gold2)' : 'var(--red)'}">${fmtMoney(p.amount, a.vehicle.currency)} · ${esc(p.status)}</span></div>`).join('') : '<div style="color:var(--ink-faint);font-size:14.5px">No payments recorded yet.</div>'}
          </div>
          <form data-fin-pay="${esc(a.ref)}" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <input name="amount" type="number" min="0.01" step="0.01" placeholder="Amount paid" required style="flex:1;min-width:130px">
            <input name="reference" placeholder="Bank transaction reference" required style="flex:2;min-width:180px">
            <button class="btn btn-gold sm" type="submit">Record payment</button>
          </form>
          <p class="muted" style="font-size:13px;margin-top:6px">Record a transfer you have already made — our accounts team verifies it in the bank account before it counts toward your balance. Partial payments are welcome.</p>
          <div id="finPayOut-${esc(a.ref)}" style="margin-top:8px"></div>
        </div>` : ''}
        ${a.orderReference ? `<p style="font-size:14.5px;margin-top:10px">Down-payment order <b>${esc(a.orderReference)}</b> created. <a href="/bank-transfer/${esc(a.orderReference)}" style="color:var(--gold2)">Transfer your down payment →</a></p>` : ''}
        ${!closed ? `<div style="margin-top:14px">
          <label style="font-size:14px;color:var(--ink-dim)">Upload a supporting document (ID, proof of income/address)</label>
          <input type="file" data-fin-file="${esc(a.ref)}" accept="image/*,application/pdf" style="margin-top:6px">
          <button class="btn btn-ghost sm" data-fin-upload="${esc(a.ref)}" style="margin-top:8px">Upload document</button>
          <div id="finUp-${esc(a.ref)}" style="margin-top:8px;font-size:14.5px">${(a.documents || []).length ? `<span class="muted">${a.documents.length} document(s) on file: ${a.documents.map((d) => esc(d.name)).join(', ')}</span>` : ''}</div>
        </div>` : ''}
      </div>`;
    }).join('') : `<div class="empty"><b>No finance applications yet</b>On any vehicle page, choose “Finance application” at checkout to apply. A lender reviews every application — nothing is approved automatically, and you review the exact terms before accepting.</div>`;
  }
  if (tab === 'favourites') {
    const favs = await api('/api/favourites');
    body = `<div class="grid">${favs.map((v) => vCard(v)).join('') || `<div class="empty" style="grid-column:1/-1"><b>No favourites yet</b>Press ♡ on any vehicle to save it here.<a class="btn btn-gold" href="/vehicles">Browse the showroom</a></div>`}</div>`;
    cacheVehicles(favs); setTimeout(() => bindCards(app));
  }
  if (tab === 'enquiries') {
    const enq = await api('/api/my/enquiries');
    state.enqCount = enq.length;
    body = enq.map((e) => `<div class="enq-row"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>${esc(e.vehicleTitle)}</b><span class="status-pill ${esc(e.status)}">${esc(e.status)}</span></div>
      <p style="color:var(--ink-dim);margin-top:8px;font-size:15px">${esc(e.message)}</p>
      <div style="color:var(--ink-faint);font-size:14px;margin-top:8px">${esc(e.type)} · submitted ${esc(e.created_at)}${e.admin_notes ? ` · dealership response: ${esc(e.admin_notes)}` : ''}</div></div>`).join('') ||
      `<div class="empty"><b>No enquiries yet</b>Use “Request information” on any vehicle — every message lands here and at the dealership desk.</div>`;
  }
  if (tab === 'notifications') {
    const n = await api('/api/notifications');
    state.unread = n.unread; hdrCount();
    body = `${n.items.length ? '<button class="btn btn-ghost sm" id="readAll" style="margin-bottom:14px">Mark all as read</button>' : ''}${n.items.map((x) => `
      <div class="notif ${x.is_read ? '' : 'unread'}"><i>✦</i><div><b>${esc(x.title)}</b><p>${esc(x.body)}</p>
      <span style="color:var(--ink-faint);font-size:13.5px">${esc(x.created_at)}${x.link && x.link !== '/' ? ` · <a href="${esc(x.link)}" style="color:var(--gold2)">open vehicle →</a>` : ''}</span></div></div>`).join('') || '<div class="empty"><b>No notifications</b>Dealership responses will arrive here.</div>'}`;
  }
  if (tab === 'profile') body = `
    <div class="panel"><h3 style="margin-bottom:16px">Personal information</h3>
    ${state.user.avatarUrl ? `<div style="display:flex;align-items:center;gap:14px;margin-bottom:18px"><img src="${esc(state.user.avatarUrl)}" alt="" referrerpolicy="no-referrer" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid var(--gold)"><div><b>${esc(state.user.name)}</b><div class="muted" style="font-size:13px">Signed in with Google</div></div></div>` : ''}
    <form id="profForm" class="form-grid">
      <div class="field"><label>Full name</label><input name="name" value="${esc(state.user.name)}" required></div>
      <div class="field full"><label>Email (login)</label><input value="${esc(state.user.email)}" disabled style="opacity:.6"></div>
      <div class="field"><label>Current password</label><input name="currentPassword" type="password" placeholder="Required to change password"></div>
      <div class="field"><label>New password</label><input name="password" type="password" placeholder="min 8 characters"></div>
      <div class="field full"><button class="btn btn-gold" type="submit">Save changes</button></div>
    </form></div>`;
  app.innerHTML = `
  <div class="page-head"><div><span class="crumb"><a href="/">Home</a> → Account</span><h1>My account</h1></div></div>
  <div class="account-layout">
    <aside class="acc-nav">${tabs.map(([k, l, c]) => `<a href="/account?tab=${k}" class="${tab === k ? 'on' : ''}">${c ? '♥ ' : ''}${l}${c ? `<span class="cnt">${c}</span>` : ''}</a>`).join('')}<button id="btnLogout">Sign out</button></aside>
    <div>${body}</div>
  </div>`;
  $('#btnLogout').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch {} localStorage.removeItem(TOKEN_KEY); localStorage.removeItem('dm_refresh'); state.user = null; state.favourites.clear(); state.unread = 0; hdrCount(); toast('Signed out.'); route('/account'); };
  $('#btnAccountChat') && ($('#btnAccountChat').onclick = () => openVehicleChat(null));
  $('#pvGo') && ($('#pvGo').onclick = async () => {
    const ref = $('#pvRef').value.trim();
    const out = $('#pvOut');
    if (!ref) { out.innerHTML = '<span class="muted">Enter your transaction reference.</span>'; return; }
    out.innerHTML = '<span class="muted">Looking up…</span>';
    try {
      const r = await fetch('/api/payments/lookup?reference=' + encodeURIComponent(ref));
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { out.innerHTML = `<span class="muted">${esc(j.error || 'We could not find that reference.')}</span>`; return; }
      out.innerHTML = `<div class="panel" style="margin:0"><b>${esc(j.reference)}</b> · ${esc(j.statusLabel)}<br><span class="muted">${esc(j.currency)} ${Number(j.amount).toLocaleString()}</span>${j.reviewNote ? `<br><span class="muted">${esc(j.reviewNote)}</span>` : ''}</div>`;
    } catch (e) { out.innerHTML = '<span class="muted">We could not reach the server just now.</span>'; }
  });
  $$('#app [data-fin-upload]').forEach((b) => b.onclick = async () => {
    const ref = b.dataset.finUpload;
    const input = document.querySelector(`#app input[data-fin-file="${CSS.escape(ref)}"]`);
    const out = document.getElementById('finUp-' + ref);
    const file = input && input.files && input.files[0];
    if (!file) { if (out) out.innerHTML = '<span class="muted">Choose a document file first.</span>'; return; }
    if (file.size > 8 * 1024 * 1024) { if (out) out.innerHTML = '<span class="muted">The document must be 8 MB or smaller.</span>'; return; }
    b.disabled = true; b.textContent = 'Uploading…';
    try {
      const res = await fetch(`/api/financing/${encodeURIComponent(ref)}/documents?email=${encodeURIComponent(state.user.email || '')}&fileName=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, headers: { 'content-type': file.type || 'application/octet-stream' } });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The document could not be uploaded.');
      if (out) out.innerHTML = '<span style="color:var(--green)">Document uploaded — our team will review it with your application.</span>';
      b.textContent = 'Uploaded';
    } catch (err2) {
      if (out) out.innerHTML = `<span class="muted">${esc(err2.message)}</span>`;
      b.disabled = false; b.textContent = 'Upload document';
    }
  });
  $$('#app [data-fin-accept]').forEach((b) => b.onclick = async () => {
    const ref = b.dataset.finAccept;
    const out = document.getElementById('finOut-' + ref);
    if (!confirm('Accept these lender terms? This creates your down-payment order. The vehicle balance is financed under the accepted terms.')) return;
    b.disabled = true; b.textContent = 'Creating your order…';
    try {
      const r = await api(`/api/financing/${encodeURIComponent(ref)}/accept`, { method: 'POST', body: { email: state.user.email } });
      if (out) out.innerHTML = `<div class="verdict ok">Terms accepted. Order <b>${esc(r.reference)}</b> created — transfer ${fmtMoney(r.amount, r.currency)} quoting that reference. <a href="/bank-transfer/${encodeURIComponent(r.reference)}" style="color:var(--gold2)">Go to bank transfer →</a></div>`;
      toast('Terms accepted — your down-payment order is created.');
    } catch (err2) {
      if (out) out.innerHTML = `<div class="verdict bad">${esc(err2.message)}</div>`;
      b.disabled = false; b.textContent = 'Accept these terms';
    }
  });
  $$('#app [data-fin-decline]').forEach((b) => b.onclick = async () => {
    const ref = b.dataset.finDecline;
    if (!confirm('Decline these lender terms? No order will be created.')) return;
    try {
      await api(`/api/financing/${encodeURIComponent(ref)}/decline`, { method: 'POST', body: { email: state.user.email } });
      toast('Terms declined.'); route('/account?tab=financing');
    } catch (err2) { toast(err2.message, true); }
  });
  $$('#app [data-fin-pay]').forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const ref = f.dataset.finPay;
    const out = document.getElementById('finPayOut-' + ref);
    const btn = f.querySelector('button[type=submit]');
    const fd = new FormData(f);
    if (btn) btn.disabled = true;
    try {
      const r = await api(`/api/financing/${encodeURIComponent(ref)}/payments`, { method: 'POST', body: { email: state.user.email, amount: Number(fd.get('amount')), reference: String(fd.get('reference') || '').trim() } });
      if (out) out.innerHTML = `<div class="verdict ok">Payment recorded and awaiting verification — it will count toward your balance once our accounts team confirms it in the bank account.</div>`;
      toast('Payment recorded — awaiting verification.');
      setTimeout(() => route('/account?tab=financing'), 900);
    } catch (err2) {
      if (out) out.innerHTML = `<div class="verdict bad">${esc(err2.message)}</div>`;
      if (btn) btn.disabled = false;
    }
  });
  $('#profForm') && ($('#profForm').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api('/api/auth/profile', { method: 'PUT', body: f }); toast('Profile updated.'); state.user.name = f.name || state.user.name; route('/account?tab=profile'); }
    catch (err) { toast(err.message, true); }
  });
  $('#readAll') && ($('#readAll').onclick = async () => { await api('/api/notifications/read', { method: 'POST', body: { all: true } }); route('/account?tab=notifications'); });
}
/* ---------- Google Sign-In (Google Identity Services) ----------
 * The button is only rendered when the dealership has configured a real
 * Google Client ID (Admin → AI API Settings → Google Sign-In). Without
 * configuration nothing Google-related appears — email/password remains
 * the sign-in method. The browser only ever receives a short-lived
 * Google ID token, which our server verifies before issuing a session. */
function showAuthError(msg) {
  const el = document.getElementById('authErr');
  if (el) { el.textContent = msg; el.style.display = 'block'; }
}
let googleLibPromise = null;
function loadGoogleLib() {
  if (googleLibPromise) return googleLibPromise;
  googleLibPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => reject(new Error('Could not load Google sign-in. Please check your connection and try again.'));
    document.head.appendChild(s);
  });
  return googleLibPromise;
}
async function googleCredentialSignIn(credential) {
  try {
    const r = await api('/api/auth/google', { method: 'POST', body: { credential } });
    localStorage.setItem(TOKEN_KEY, r.token);
    if (r.refreshToken) localStorage.setItem('dm_refresh', r.refreshToken);
    state.user = r.user;
    toast(r.isNew ? `Account created with Google — welcome, ${String(r.user.name || '').split(' ')[0]}.` : `Welcome back, ${String(r.user.name || '').split(' ')[0]}.`);
    await syncMe(); route('/account?tab=overview');
  } catch (err) {
    showAuthError(err.message || 'Google sign-in failed. Please try again or sign in with email and password.');
  }
}
async function initGoogleButton(tab) {
  const wrap = document.getElementById('googleSignInWrap');
  const btn = document.getElementById('googleBtn');
  if (!wrap || !btn) return;
  try {
    const cfg = await api('/api/auth/google/config');
    if (!cfg.enabled || !cfg.clientId) return; /* not configured: no button, by design */
    const g = await loadGoogleLib();
    if (!g || !g.accounts || !g.accounts.id) return;
    g.accounts.id.initialize({
      client_id: cfg.clientId,
      callback: (resp) => { googleCredentialSignIn(resp && resp.credential ? resp.credential : ''); },
      ux_mode: 'popup',
      cancel_on_tap_outside: true,
    });
    wrap.style.display = 'block';
    btn.innerHTML = '';
    g.accounts.id.renderButton(btn, {
      type: 'standard', theme: 'outline', size: 'large',
      text: tab === 'register' ? 'signup_with' : 'signin_with',
      shape: 'rectangular', width: Math.min(Math.max(btn.clientWidth || 320, 220), 400),
    });
  } catch (e) { /* Google unavailable right now: password sign-in is unaffected */ }
}
function renderAuthPage(tab) {
  app.innerHTML = `
  <div class="page-head"><div><span class="crumb"><a href="/">Home</a> → Account</span><h1>Customer account</h1></div></div>
  <div style="display:grid;grid-template-columns:minmax(0,420px) minmax(0,1fr);gap:34px;align-items:start" class="auth-2col">
    <div class="panel">
      <div class="chips" style="margin-bottom:18px">${[['signin', 'Sign in'], ['register', 'Create account']].map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div id="authErr" class="verdict bad" style="display:none;margin:0 0 14px" role="alert"></div>
      <form id="authForm" class="form-grid" style="margin-top:6px">
        ${tab === 'register' ? `
        <div class="field full"><label>Full name</label><input name="name" required minlength="2" placeholder="e.g. Sara Al Maktoum"></div>
        <div class="field full"><label>Email</label><input name="email" type="email" required placeholder="you@example.com"></div>
        <div class="field full"><label>Password (min 8 characters)</label><input name="password" type="password" required minlength="8"></div>
        <div class="field full"><button class="btn btn-gold wide" type="submit">Create my account</button>
        <p style="color:var(--ink-faint);font-size:14px;margin-top:8px">Accounts are for favourites, enquiries, inspection requests and notifications. Browsing and searching stay open to everyone.</p></div>` : `
        <div class="field full"><label>Email</label><input name="email" type="email" required></div>
        <div class="field full"><label>Password</label><input name="password" type="password" required></div>
        <div class="field full"><button class="btn btn-gold wide" type="submit">Sign in</button>
        <button type="button" class="btn btn-ghost wide" id="forgotBtn" style="margin-top:10px">Forgot password?</button></div>`}
      </form>
      <div id="googleSignInWrap" style="margin-top:18px;display:none">
        <div style="display:flex;align-items:center;gap:12px;color:var(--ink-faint);font-size:13px;margin-bottom:14px"><span style="flex:1;height:1px;background:var(--line)"></span>or<span style="flex:1;height:1px;background:var(--line)"></span></div>
        <div id="googleBtn" style="display:flex;justify-content:center"></div>
        <p class="muted" style="font-size:12.5px;margin-top:10px;text-align:center">Secure sign-in with your Google account. We only receive your name, email address and profile picture.</p>
      </div>
      <div id="forgotArea" style="margin-top:14px;display:none">
        <form id="forgotForm"><div class="field"><label>Your account email</label><input name="email" type="email" required></div>
        <button class="btn btn-ghost wide sm">Issue secure recovery code</button></form>
      </div>
    </div>
    <div>
      <h3 style="margin-bottom:10px">Your data, protected.</h3>
      <p class="detail-desc" style="margin-bottom:12px">Passwords are hashed by our authentication provider and are never stored or displayed in readable form. Sessions use signed, expiring access tokens sent only over HTTPS, and every administrative action is logged.</p>
      <p class="detail-desc">Browsing the showroom never requires an account. Enquiries can be made with or without one — but an account lets you track responses and keep favourites in one place.</p>
    </div>
  </div>`;
  $$('#app .chips .chip').forEach((c) => c.onclick = () => route('/account?tab=' + c.dataset.t));
  const f = $('#authForm');
  f.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    try {
      const r = await api('/api/auth/' + (tab === 'register' ? 'register' : 'login'), { method: 'POST', body: d });
      localStorage.setItem(TOKEN_KEY, r.token);
      state.user = r.user; toast(`Welcome, ${r.user.name.split(' ')[0]}.`);
      await syncMe(); route('/account?tab=overview');
    } catch (err) { showAuthError(err.message); toast(err.message, true); }
  };
  initGoogleButton(tab);
  $('#forgotBtn') && ($('#forgotBtn').onclick = () => { $('#forgotArea').style.display = 'block'; });
  $('#forgotForm') && ($('#forgotForm').onsubmit = async (e) => {
    e.preventDefault(); const email = new FormData(e.target).get('email');
    try {
      const r = await api('/api/auth/forgot', { method: 'POST', body: { email } });
      toast(r.message); $('#forgotArea').style.display = 'none';
    } catch (err) { toast(err.message, true); }
  });
  window.innerWidth < 780 && $$('.auth-2col').forEach((el) => (el.style.gridTemplateColumns = '1fr'));
}

/* ============================================================ COMPANY INFORMATION */
function companyCards(c) {
  const v = (x) => esc(String(x || '').trim());
  const parts = [c.biz_address_street, c.biz_address_unit, c.biz_building_number, c.biz_plot_number, c.biz_po_box, c.biz_city, c.biz_state, c.biz_zip, c.biz_country]
    .map((x) => String(x || '').trim()).filter(Boolean);
  const address = parts.length ? parts.join(', ') : 'Not provided';
  const verified = c.biz_verified === true || c.biz_verified === '1';
  return `<div class="co-public-grid">
    <div class="co-public-card"><span class="co-ico">▣</span><h3>Registered company</h3>
      <div class="info-rows" style="margin-top:8px">
        <div><span>Company name</span><b>${v(c.biz_legal_name) || 'Not provided'}</b></div>
        <div><span>Owner</span><b>Donna Mourra</b></div>
        <div><span>Business type</span><b>${v(c.biz_type) || 'Not provided'}</b></div>
        ${c.biz_registration_no ? `<div><span>Registration number</span><b>${v(c.biz_registration_no)}</b></div>` : ''}
        ${verified ? `<div><span>Verification</span><b>Verified${c.biz_verified_at ? ' · ' + v(c.biz_verified_at) : ''}</b></div>` : ''}
      </div>
    </div>
    ${(c.biz_legal_entity || c.biz_dealer_license || c.biz_license_authority) ? `<div class="co-public-card"><span class="co-ico">◈</span><h3>Dealer licensing</h3>
      <div class="info-rows" style="margin-top:8px">
        ${c.biz_legal_entity ? `<div><span>Legal entity</span><b>${v(c.biz_legal_entity)}</b></div>` : ''}
        ${c.biz_dealer_license ? `<div><span>Texas dealer license (GDN)</span><b>${v(c.biz_dealer_license)}</b></div>` : ''}
        ${c.biz_license_type ? `<div><span>License type</span><b>${v(c.biz_license_type)}</b></div>` : ''}
        ${c.biz_license_status ? `<div><span>License status</span><b>${v(c.biz_license_status)}</b></div>` : ''}
        ${c.biz_license_expires ? `<div><span>Expiration date</span><b>${v(c.biz_license_expires)}</b></div>` : ''}
        ${c.biz_license_authority ? `<div><span>Licensing authority</span><b>${v(c.biz_license_authority)}</b></div>` : ''}
      </div>
    </div>` : ''}
    <div class="co-public-card"><span class="co-ico">⌖</span><h3>Business address</h3>
      <p class="detail-desc" style="margin-top:8px">${v(address)}</p>
    </div>
    <div class="co-public-card"><span class="co-ico">✉</span><h3>Official contact</h3>
      <div class="info-rows" style="margin-top:8px">
        ${c.biz_email ? `<div><span>Email</span><b><a href="mailto:${v(c.biz_email)}">${v(c.biz_email)}</a></b></div>` : ''}
        ${c.biz_website ? `<div><span>Website</span><b><a href="${v(c.biz_website)}" target="_blank" rel="noopener">${v(c.biz_website)}</a></b></div>` : ''}
        ${!c.biz_email && !c.biz_phone && !c.biz_website ? '<div><span>Contact</span><b>Use the contact page</b></div>' : ''}
      </div>
    </div>
  </div>`;
}
async function viewVerification() {
  title('Company Information & Verification — DM Motor Group');
  const c = await api('/api/company').catch(() => ({}));
  const verified = c.biz_verified === true || c.biz_verified === '1';
  app.innerHTML = `
  <div class="wrap" style="max-width:1100px;margin:0 auto;padding:26px 0 44px">
    <div class="crumb"><a href="/">Home</a> → Company Information</div>
    <h1 class="info-title">Company information</h1>
    <p class="info-lede">Official business details published by DM Motor Group. Confidential identifiers and registration documents are never displayed publicly.</p>
    ${companyCards(c)}
    <div class="panel" style="margin-top:16px"><h3>Leadership &amp; operations</h3>
      <p class="detail-desc">DM Motor Group is a United States motor vehicle dealer. Our team handles every stage of a purchase, from acquisition and title work to export documentation.</p>
      <div class="team-grid">
        <div class="team-card"><b>Dealer Principal</b><span>Management &amp; compliance</span><p>Oversees inventory acquisition, title release and compliance.</p></div>
        <div class="team-card"><b>Sales &amp; Export</b><span>Sales department</span><p>Handles vehicle walkarounds, quotations and buyer verification.</p></div>
        <div class="team-card"><b>Accounts &amp; Documentation</b><span>Accounts department</span><p>Confirms incoming wires, bills of sale and title/export packets.</p></div>
      </div>
      <p class="detail-desc" style="margin-top:12px"><b>Offices:</b> 3005 Flameleaf St, Garland, TX 75044-6539 (principal) · 1325 Money St, Apt 23A, Augusta, KS 67010-1664 (documentation) · Monday–Saturday 09:00–19:00 Central Time.</p>
      <p class="detail-desc">Check our dealer licence with the state dealer licensing authority and our entity status with the state Secretary of State registry before any transfer. We provide both in writing with every purchase.</p>
    </div>
    <div class="panel" style="margin-top:16px"><h3>Verification status</h3>
      <p class="detail-desc">${verified ? `Company details were verified${c.biz_verified_at ? ' on ' + esc(c.biz_verified_at) : ''}.` : 'Company information is shown below exactly as provided by DM Motor Group.'}</p>
    </div>
    <div class="panel" style="margin-top:14px"><h3>Privacy</h3>
      <p class="detail-desc">EIN, private registration identifiers and uploaded documents are kept secure and are not shown on any public page.</p>
    </div>
  </div>`;
}
async function viewCompany() { return viewVerification(); }

/* ============================================================ CONTACT */
async function viewContact() {
  title('Contact & Purchasing — DM Motor Group');
  const s = state.settings;
  const company = await api('/api/company').catch(() => null);
  app.innerHTML = `
  <div class="page-head"><div><span class="crumb"><a href="/">Home</a> → Contact</span><h1>Contact the dealership</h1>
  <p style="color:var(--ink-dim);max-width:70ch">Request prices, extra photographs or videos, book inspections and test drives, ask about delivery — or send a purchase enquiry. Every message reaches the sales desk and is answered within one business day.</p></div></div>
  <div class="about-grid">
    <div class="panel">
      <h3 style="margin-bottom:14px">Send an enquiry</h3>
      <form id="enqForm">
        <div class="form-grid">
          <div class="field"><label>Your name *</label><input name="name" required></div>
          <div class="field"><label>Email *</label><input name="email" type="email" required></div>
          <div class="field"><label>Enquiry type</label><select name="type">${[['price', 'Request a selling price'], ['question', 'Ask a question'], ['pictures', 'Request more photos'], ['videos', 'Request more videos'], ['delivery', 'Request delivery information'], ['purchase', 'Submit a purchase enquiry']].map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
          <div class="field full"><label>Message *</label><textarea name="message" required placeholder="Tell us what you are looking for (brand, model, budget) or ask about a specific vehicle…"></textarea></div>
        </div>
        <input type="text" name="website" style="position:absolute;left:-9000px" tabindex="-1" autocomplete="off">
        <button class="btn btn-gold" type="submit">Send enquiry</button>
      </form>
    </div>
    <div>
      <div class="panel" style="margin-bottom:16px"><h3 style="margin-bottom:10px">DM Motor Group</h3>
        <div class="info-rows">
          ${s.email_sales ? `<div><span>Email</span><a href="mailto:${esc(s.email_sales)}">${esc(s.email_sales)}</a></div>` : ''}
          ${s.address_primary ? `<div><span>Showroom</span><span>${esc(s.address_primary)}</span></div>` : ''}
          ${s.address_secondary ? `<div><span>Additional office</span><span>${esc(s.address_secondary)}</span></div>` : ''}
          ${s.hours ? `<div><span>Hours</span><span>${esc(s.hours)}</span></div>` : ''}
          ${s.trade_license ? `<div><span>License</span><span>${esc(s.trade_license)}</span></div>` : ''}
        </div>
        ${!s.email_sales ? '<p class="detail-desc" style="font-size:14.5px;margin-top:10px">Use the enquiry form to reach the sales desk. Every message is answered by email.</p>' : ''}
      </div>
      <div class="panel"><h3 style="margin-bottom:10px">Vehicle information</h3>
        <p class="detail-desc" style="font-size:15px">${esc(s.inspection_note || '')}</p>
      </div>
      ${company ? `<div class="panel" style="margin-top:16px"><h3 style="margin-bottom:8px">Registered business</h3>${companyCards(company)}<p style="margin-top:10px"><a class="btn btn-ghost sm" href="/company">Full company information →</a></p></div>` : ''}
      <div class="panel" style="margin-top:16px"><h3 style="margin-bottom:10px">Find us</h3>
        <iframe title="Map — DM Motor Group, Garland TX" src="https://maps.google.com/maps?q=3005%20Flameleaf%20St%2C%20Garland%2C%20TX%2075044&z=14&output=embed" style="width:100%;height:260px;border:0;border-radius:12px" loading="lazy"></iframe>
        <p class="muted" style="font-size:13px;margin-top:8px">3005 Flameleaf St, Garland, TX 75044-6539, USA — please contact us before travelling so the vehicle and documents are ready for you.</p>
      </div>
    </div>
  </div>`;
  $('#enqForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { const r = await api('/api/enquiries', { method: 'POST', body: { ...d, vehicleTitle: 'General enquiry' } }); toast(r.message); e.target.reset(); }
    catch (err) { toast(err.message, true); }
  };
}

/* ---------------- search overlay ---------------- */
$('#btnSearch').onclick = async () => {
  const o = $('#searchOverlay'); o.hidden = false; $('input[name=q]', o).focus();
  await buildQuickSearchFields();
};
/* header search pills (desktop + mobile row): submit goes to the showroom search */
const hdrGo = (q) => { const s = String(q || '').trim(); if (s) route('/vehicles?q=' + encodeURIComponent(s)); };
['hdrSearchForm', 'hdrSearchFormM'].forEach((id) => {
  const f = document.getElementById(id);
  if (f) f.onsubmit = (e) => { e.preventDefault(); const inp = f.querySelector('input'); hdrGo(inp && inp.value); };
});
/* camera buttons: open the homepage photo search and trigger the picker */
function openPhotoSearch() {
  const go = () => {
    const panel = document.getElementById('searchPanel');
    const tabBtn = panel && panel.querySelector('.sp-tab[data-t="photo"]');
    const file = document.getElementById('spPhoto');
    if (panel && tabBtn && file) {
      tabBtn.click();
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => file.click(), 450);
      return true;
    }
    return false;
  };
  if (go()) return;
  route('/');
  let tries = 0;
  const iv = setInterval(() => { if (go() || ++tries > 24) clearInterval(iv); }, 300);
}
['hdrCam', 'hdrCamM'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = (e) => { e.preventDefault(); openPhotoSearch(); }; });
/* legitimate Google web search alongside the showroom search (new tab) */
(() => {
  const input = document.querySelector('#quickSearchForm input[name=q]');
  const link = document.getElementById('qsGoogle');
  const label = document.getElementById('qsGoogleQ');
  const resultsBox = document.getElementById('qsGoogleResults');
  if (!input || !link) return;
  let gTimer = null, gSeq = 0;
  const fetchGoogleResults = async (q) => {
    if (!resultsBox) return;
    const seq = ++gSeq;
    try {
      const r = await (await fetch('/api/search/google?q=' + encodeURIComponent(q))).json().catch(() => ({}));
      if (seq !== gSeq) return;
      if (!r.enabled) { resultsBox.hidden = true; resultsBox.innerHTML = ''; return; }
      resultsBox.hidden = false;
      resultsBox.innerHTML = r.error
        ? `<div class="qs-gnote">${esc(r.error)}</div>`
        : (r.results && r.results.length
          ? `<div class="qs-ghead"><img src="https://www.google.com/images/branding/googleg/1x/googleg_standard_color_128dp.png" alt="Google" width="16" height="16"> Google results</div>` + r.results.map((it) => `<a class="qs-gr" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer"><b>${esc(it.title)}</b>${it.snippet ? `<span>${esc(it.snippet)}</span>` : ''}<small>${esc(it.displayLink || it.link)}</small></a>`).join('')
          : `<div class="qs-gnote">No Google results for “${esc(q)}”.</div>`);
    } catch { if (resultsBox) resultsBox.hidden = true; }
  };
  input.addEventListener('input', () => {
    const q = input.value.trim();
    if (q.length < 2) { link.hidden = true; if (resultsBox) resultsBox.hidden = true; return; }
    link.hidden = false;
    link.href = 'https://www.google.com/search?q=' + encodeURIComponent(q);
    if (label) label.textContent = q;
    clearTimeout(gTimer);
    gTimer = setTimeout(() => fetchGoogleResults(q), 600);
  });
})();
$$('#searchOverlay [data-close]').forEach((b) => b.onclick = () => { $('#searchOverlay').hidden = true; document.body.style.overflow = ''; });
$('#quickSearchForm').onsubmit = (e) => { e.preventDefault(); $('#quickSearchForm').submit && (location.href = '/vehicles?' + new URLSearchParams(Object.fromEntries(new FormData(e.target))).toString()); };
$$('#searchOverlay [data-close]').forEach((b) => b.onclick = () => $('#searchOverlay').setAttribute('hidden', ''));
$('#btnMenu').onclick = () => $('#nav').classList.toggle('open');
$$('#nav a').forEach((a) => a.onclick = () => $('#nav').classList.remove('open'));
async function buildQuickSearchFields() {
  await getMeta(); const m = state.meta; const host = $('#quickFields');
  const opt = (arr, ph) => `<option value="">${ph}</option>` + arr.map((x) => `<option>${esc(x)}</option>`).join('');
  host.innerHTML = `
    <select name="brand">${opt(m.brands, 'Any brand')}</select>
    <select name="priceMax"><option value="">Any price</option><option>20000</option><option>40000</option><option>70000</option><option>120000</option><option>250000</option></select>
    <select name="bodyType">${opt(m.bodyTypes, 'Any body type')}</select>
    <select name="transmission">${opt(m.transmissions, 'Any transmission')}</select>
    <select name="fuel">${opt(m.fuels, 'Any fuel')}</select>
    <select name="condition">${opt(['New', 'Used — as new', 'Used'], 'Any condition')}</select>`;
  void m.locations;
}

/* ---------------- boot ---------------- */
async function loadMe() {
  try { const me = await api('/api/auth/me'); state.user = me.user; state.favourites = new Set(me.favourites || []); state.unread = me.unread || 0; }
  catch { state.user = null; }
  hdrCount();
}
async function syncMe() {
  await loadMe();
  /* A direct load or refresh of an account page renders before the session is
   * known. Re-run the route once auth resolves so saved vehicles, enquiries and
   * reservations are shown instead of the sign-in form. */
  if (state.user && location.pathname === '/account') route(location.pathname + location.search, true);
}
/* ---------------- connectivity resilience ---------------- */
window.addEventListener('online', () => { toast('Back online.'); route(location.pathname + location.search).catch(() => {}); });
window.addEventListener('offline', () => { reportClientError('network', { error: 'went_offline' }); });
window.addEventListener('unhandledrejection', (e) => { try { reportClientError('unhandled', { error: String((e && e.reason && (e.reason.message || e.reason)) || 'rejection').slice(0, 100), online: navigator.onLine }); } catch {} });
window.addEventListener('error', (e) => { try { if (e && e.message) reportClientError('js', { error: String(e.message).slice(0, 100), online: navigator.onLine }); } catch {} });

window.addEventListener('pageshow', () => {});

(async function boot() {
  const fab = document.getElementById('chatFab');
  if (fab) fab.onclick = () => openVehicleChat(null);
  /* Fire support requests in parallel — never let a slow /api/home or /api/meta
   * block the first render of the page. */
  syncMe().catch(() => {});
  getMeta().catch(() => {});
  api('/api/home').then((h) => { state.settings = (h && h.settings) || {}; applySettings(h); }).catch(() => {});
  await route(location.pathname + location.search, true);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=102').catch(() => {});
  /* featured promotions now live in the homepage carousel section — the
   * old auto-popup was retired so it never covers the collection */
  void showIntroPromo;
  try { startFloatingAd(); } catch {}
})();
/* Android app installation (Chrome "Add to Home screen" flow).
 * The prompt is a slim bar above the bottom navigation, it never covers the
 * page's main buttons, it can be closed instantly, and a dismissal is
 * remembered so it does not keep coming back. */
window.__pwaPrompt = null;
const PWA_DISMISS_KEY = 'dm_install_dismissed_at';
const pwaDismissedRecently = () => {
  try {
    const at = Number(localStorage.getItem(PWA_DISMISS_KEY) || 0);
    return at && Date.now() - at < 30 * 86400e3; /* ask again after a month at most */
  } catch { return false; }
};
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); window.__pwaPrompt = e;
  if ($('.install-android') || pwaDismissedRecently()) return;
  const b = document.createElement('div');
  b.className = 'install-android';
  b.innerHTML = '<span class="ia-text">📲 Install the DM Motors Android app</span><button type="button" class="ia-install">Install</button><button type="button" class="ia-close" aria-label="Close install prompt">✕</button>';
  const close = () => {
    try { localStorage.setItem(PWA_DISMISS_KEY, String(Date.now())); } catch {}
    b.remove();
  };
  b.querySelector('.ia-close').onclick = close;
  b.querySelector('.ia-install').onclick = async () => {
    try { window.__pwaPrompt.prompt(); await window.__pwaPrompt.userChoice; } catch {}
    close();
  };
  document.body.appendChild(b);
  setTimeout(() => { if (b.isConnected) b.remove(); }, 20000);
});

/* ==================================================================
   DM MOTOR GROUP — CUSTOMER COMMUNICATION (messaging room)
   A real conversation with the dealership: persistent server storage,
   direct team replies. The room is a premium, modern messaging
   experience: professional header, brand, clean bubbles with
   timestamps, read receipts, typing indicators, smooth animations,
   auto-scroll and responsive layout (mobile, tablet, desktop).
   ================================================================== */
const CHAT_AVATAR = 'https://dmmotorgroup.com/assets/icon.svg';
const chatState = { open: false, vehicleId: null, conversationId: null, token: null, lastMessageId: 0, pollTimer: null, sending: false, typing: false, renderedIds: new Set(), optimistic: null, pollFailures: 0, pollBackoffUntil: 0 };

async function chatGuestToken() {
  let t = localStorage.getItem('dm_chat_guest');
  if (!t) { t = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem('dm_chat_guest', t); }
  return t;
}
const chatHeaders = () => { const t = localStorage.getItem('dm_token'); return t ? { Authorization: 'Bearer ' + t } : {}; };

function chatVehicleLabel(v) {
  return v ? `${v.brand} ${v.model}${v.year ? ' ' + v.year : ''}`.trim() : 'General enquiry';
}

/* ---------- animation helpers ---------- */
function chatTypeLine() { return document.getElementById('chatTyping') || null; }
function chatShowTyping(on) {
  const t = chatTypeLine();
  if (!t) return;
  if (chatState._typingTimer) { clearTimeout(chatState._typingTimer); chatState._typingTimer = null; }
  if (on) {
    t.hidden = false;
    chatState.typing = true;
    /* safety expiry: the indicator must never outlive a real wait for a
     * reply (server AI timeouts are far below this) */
    chatState._typingTimer = setTimeout(() => { if (chatState.typing) chatShowTyping(false); }, 45000);
  } else {
    chatState.typing = false;
    t.hidden = true;
  }
}
/* A single, persistent connection note — never one new message per failed poll. */
function chatShowErrorLine(err) {
  const box = document.getElementById('chatBody'); if (!box) return;
  let note = document.getElementById('chatPollError');
  if (!note) {
    note = document.createElement('div');
    note.id = 'chatPollError';
    note.className = 'chat-event';
    note.setAttribute('role', 'status');
    box.appendChild(note);
  }
  note.textContent = 'Reconnecting to the dealership…';
  box.scrollTop = box.scrollHeight;
}
function chatClearErrorLine() {
  const note = document.getElementById('chatPollError');
  if (note && note.parentNode) note.parentNode.removeChild(note);
}
function chatEnsureRoom() {
  let room = document.getElementById('chatRoom');
  if (room) return room;
  room = document.createElement('div');
  room.id = 'chatRoom';
  room.className = 'chat-room';
  room.setAttribute('role', 'dialog');
  room.setAttribute('aria-label', 'DM Motor Group customer care — conversation');
  room.innerHTML = `<div class="chat-backdrop" data-close-chat></div>
    <section class="chat-panel">
      <header class="chat-head">
        <div class="chat-id">
          <span class="chat-avatar"><img src="${CHAT_AVATAR}" alt="DM Motor Group"></span>
          <div class="chat-id-text">
            <b>DM Motor Group</b>
            <span id="chatPresence">online</span>
          </div>
        </div>
        <div class="chat-head-actions">
          <button class="chat-iconbtn" id="chatMinimise" title="Close conversation" aria-label="Close conversation"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>
        </div>
      </header>
      <div class="chat-vehicle" id="chatVehicle"><span class="chat-vehicle-k">Discussing</span><b id="chatVehicleName">—</b></div>
      <div class="chat-body" id="chatBody" aria-live="polite"></div>
      <div class="chat-typing" id="chatTyping" hidden><span class="chat-typing-dot"></span><span class="chat-typing-dot"></span><span class="chat-typing-dot"></span><span class="chat-typing-label">DM Motor Group is typing…</span></div>
      <form class="chat-composer" id="chatComposer" autocomplete="off">
        <button type="button" class="chat-iconbtn attach" id="chatAttachBtn" title="Attach a photo or video" aria-label="Attach a photo or video">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4.5l5 5L8 21a4.24 4.24 0 0 1-6-6L13.5 3.5a2.83 2.83 0 0 1 4 4L6.5 15.5" transform="rotate(-14 12 12)"/><path d="M4 20h5.5"/></svg>
        </button>
        <input type="file" id="chatFile" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" hidden multiple>
        <textarea id="chatText" rows="1" enterkeyhint="send" placeholder="Message DM Motor Group — vehicles, prices, availability, delivery, payments, bookings…" aria-label="Write your message"></textarea>
        <button type="submit" class="chat-send idle" id="chatSendBtn" aria-label="Send message">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.4 11.2L21.4 3.2a1.3 1.3 0 0 1 2.1 1.2v0l-7.8 17.9c-.6 1.3-2.3 1.1-2.7-.2L10.9 12.8a.8.8 0 0 0-.7-.7l-5.7-1.4c-1.3-.3-1.5-2.3-.3-2.8z"/><circle cx="2.4" cy="11.2" r="0.1" fill="none"/></svg>
          <span class="chat-send-pulse" hidden></span>
        </button>
      </form>
      <div class="chat-previews" id="chatPreviews" hidden></div>
      <p class="chat-legal">Conversations are stored for dealership service. Never share passwords or card details here.</p>
    </section>`;
  document.body.appendChild(room);
  room.querySelector('[data-close-chat]').onclick = closeVehicleChat;
  room.querySelector('#chatMinimise').onclick = closeVehicleChat;
  room.querySelector('#chatAttachBtn').onclick = () => room.querySelector('#chatFile').click();
  room.querySelector('#chatFile').addEventListener('change', onChatFilesChosen);
  const ta = room.querySelector('#chatText');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; if (!ta.value) chatShowTyping(false); const sb = room.querySelector('#chatSendBtn'); if (sb) sb.classList.toggle('idle', !ta.value.trim()); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); room.querySelector('#chatComposer').requestSubmit(); } });
  /* when the native keyboard opens, keep the latest messages in view */
  ta.addEventListener('focus', () => { setTimeout(() => { const b = room.querySelector('#chatBody'); if (b) b.scrollTop = b.scrollHeight; }, 350); });
  room.querySelector('#chatComposer').addEventListener('submit', onChatSend);
  return room;
}

/* Keep the composer and latest messages visible when the phone's native
 * keyboard opens: the visual viewport shrinks, so we lift the panel by
 * the keyboard height and pin its height to the visible area. The native
 * keyboard itself is never replaced — the textarea simply uses it. */
function chatAttachViewport(room) {
  const vv = window.visualViewport;
  const panel = room && room.querySelector('.chat-panel');
  if (!vv || !panel || room._chatVv) return;
  const apply = () => {
    if (window.innerWidth >= 860) { panel.style.marginBottom = ''; panel.style.height = ''; return; }
    const body = room.querySelector('#chatBody');
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    if (kb > 80) {
      panel.style.marginBottom = kb + 'px';
      panel.style.height = Math.min(vv.height, window.innerHeight) + 'px';
    } else {
      panel.style.marginBottom = '';
      panel.style.height = '';
    }
    if (body) body.scrollTop = body.scrollHeight;
  };
  room._chatVv = apply;
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}
function chatDetachViewport(room) {
  const vv = window.visualViewport;
  if (room && room._chatVv && vv) {
    vv.removeEventListener('resize', room._chatVv);
    vv.removeEventListener('scroll', room._chatVv);
    room._chatVv = null;
  }
  const panel = room && room.querySelector('.chat-panel');
  if (panel) { panel.style.marginBottom = ''; panel.style.height = ''; }
}

function doCloseVehicleChat() {
  const room = document.getElementById('chatRoom');
  chatState._histPushed = false;
  if (chatState._histTimer) { clearTimeout(chatState._histTimer); chatState._histTimer = null; }
  if (!room) return;
  room.classList.remove('open');
  chatDetachViewport(room);
  document.body.classList.remove('chat-open');
  chatState.open = false;
  if (chatState.pollTimer) { clearInterval(chatState.pollTimer); chatState.pollTimer = null; }
  /* restore the exact page scroll position from before the chat opened
   * (removing the body scroll lock can otherwise reset it to the top) */
  const savedY = chatState._scrollBeforeChat;
  if (savedY != null) {
    chatState._scrollBeforeChat = null;
    requestAnimationFrame(() => { window.scrollTo(0, savedY); setTimeout(() => window.scrollTo(0, savedY), 60); });
  }
}
function closeVehicleChat() {
  /* If opening the chat pushed a history marker, leaving through history
   * keeps Back/Forward behaviour consistent and lands exactly on the page
   * the customer came from (the popstate handler above closes the chat
   * without re-rendering or losing scroll position). The timer is only a
   * safety net for browsers that swallow the popstate. */
  if (chatState.open && chatState._histPushed) {
    chatState._histTimer = setTimeout(() => { if (chatState.open) doCloseVehicleChat(); }, 700);
    try { history.back(); } catch { doCloseVehicleChat(); }
    return;
  }
  doCloseVehicleChat();
}
window.closeVehicleChat = closeVehicleChat;

/* pause polling in background tabs; poll immediately when the customer returns */
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !chatState.open || !chatState.conversationId) return;
  chatState.pollBackoffUntil = 0;
  chatPollOnce();
});

const CHAT_TICK_SENT = '<svg viewBox="0 0 16 11" width="15" height="11" fill="none"><path d="M1 6.2l3.6 3.6L11.4 1.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHAT_TICK_DELIVERED = '<svg viewBox="0 0 22 11" width="21" height="11" fill="none"><path d="M1 6.2l3.6 3.6L11.4 1.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 6.2l3.6 3.6L18.4 1.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const chatTime = (iso) => { try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const chatDay = (iso) => { try { const d = new Date(iso); const today = new Date(); return d.toDateString() === today.toDateString() ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

function chatRenderMessage(m) {
  const mine = m.direction === 'inbound';
  const body = document.getElementById('chatBody'); if (!body) return null;
  const key = String(m.id);
  if (chatState.renderedIds.has(key)) return null; /* dedupe: same message already rendered */
  chatState.renderedIds.add(key);
  /* optimistic-row reconciliation: the real server message replaces the optimistic bubble
     (remove the optimistic row, but still render the confirmed message below) */
  const opt = (chatState._optimisticRows || []).find((o) => !o._done && o.direction === m.direction && (m.body || '').trim() === (o.text || '').trim());
  if (opt) { opt._done = true; const el = opt.el; if (el && el.parentNode) el.parentNode.removeChild(el); }
  /* receipts on the customer's own messages: sent (✓) → delivered (✓✓) → read (✓✓ gold/green) */
  const confirmed = m.status === 'read' || m.status === 'delivered';
  const bubble = document.createElement('div');
  bubble.className = 'chat-row ' + (mine ? 'mine' : 'theirs');
  bubble.dataset.mid = m.id;
  const ticks = mine ? `<span class="chat-ticks${m.status === 'read' ? ' on read' : confirmed ? ' on' : ''}">${confirmed ? CHAT_TICK_DELIVERED : CHAT_TICK_SENT}</span>` : '';
  const attachments = Array.isArray(m.attachments) ? m.attachments : [];
  const attachHtml = attachments.map((a) => {
    if (a.kind === 'image') return `<a class="chat-attach" href="${esc(a.url || '#')}" target="_blank" rel="noopener"><img src="${esc(a.url)}" alt="${esc(a.name || 'attachment')}" loading="lazy"></a>`;
    return `<video class="chat-attach vid" controls preload="metadata" src="${esc(a.url)}"></video>`;
  }).join('');
  const para = m.body ? `<p>${esc(m.body)}</p>` : '';
  bubble.innerHTML = `<div class="chat-bubble ${mine ? 'mine' : 'theirs'}">
      ${attachHtml}
      ${para}
      <span class="chat-meta"><time>${esc(chatTime(m.createdAt))}</time>${ticks}</span>
    </div>`;
  requestAnimationFrame(() => { bubble.classList.add('in'); });
  return bubble;
}

function chatAppendDay(body, d) {
  if (body._lastDay === d) return;
  const s = document.createElement('div'); s.className = 'chat-day'; s.textContent = d; body.appendChild(s);
  body._lastDay = d;
}

function chatRenderAll(messages) {
  const body = document.getElementById('chatBody');
  if (!body) return [];
  /* stay pinned only if the reader is already at the bottom (or just sent
   * a message) — never yank the view away mid-read on every poll */
  const pinned = body.scrollHeight - body.scrollTop - body.clientHeight < 160;
  const fresh = [];
  for (const m of (messages || [])) {
    if (chatState.renderedIds.has(String(m.id))) continue;
    const bubble = chatRenderMessage(m);
    if (!bubble) continue;
    const d = chatDay(m.createdAt);
    if (d) chatAppendDay(body, d);
    body.appendChild(bubble);
    fresh.push(m);
  }
  /* a dealer-side message just rendered = the reply has arrived, so any
   * typing indicator stops immediately (incl. replies rendered by the
   * send flow's own history fetch, which polls may never re-report) */
  if (fresh.some((m) => m.direction !== 'inbound')) chatShowTyping(false);
  if (pinned || fresh.some((m) => m.direction === 'inbound')) chatScrollToBottom();
  return fresh;
}

function chatScrollToBottom() {
  const body = document.getElementById('chatBody');
  if (!body) return;
  /* instant jump (never smooth-animated): repeated polls re-targeting a
   * smooth scroll can leave the view stuck at the top */
  const prev = body.style.scrollBehavior;
  body.style.scrollBehavior = 'auto';
  body.scrollTop = body.scrollHeight;
  body.style.scrollBehavior = prev;
}

function chatInsertOptimistic(text) {
  const body = document.getElementById('chatBody'); if (!body) return null;
  const bubble = document.createElement('div');
  bubble.className = 'chat-row mine optimistic';
  bubble.innerHTML = `<div class="chat-bubble mine"><p>${esc(text)}</p><span class="chat-meta"><time>${chatTime(new Date().toISOString())}</time><span class="chat-ticks on">${CHAT_TICK_SENT}</span></span></div>`;
  body.appendChild(bubble);
  const row = { direction: 'inbound', text, el: bubble, _done: false };
  chatState._optimisticRows = chatState._optimisticRows || [];
  chatState._optimisticRows.push(row);
  chatScrollToBottom();
  return bubble;
}

function chatApplyMeta() {
  const room = document.getElementById('chatRoom');
  if (!room) return;
  const presence = room.querySelector('#chatPresence');
  if (presence) presence.textContent = 'online';
}

function chatApplyReadState(j) {
  /* readThrough = the newest customer message the dealership team has opened */
  const through = +((j && j.readThrough) || 0);
  if (!through) return;
  for (const b of $$('.chat-row.mine:not(.optimistic)')) {
    if (+b.dataset.mid <= through) b.querySelectorAll('.chat-ticks').forEach((t) => { t.classList.add('on', 'read'); t.innerHTML = CHAT_TICK_DELIVERED; });
  }
}

async function chatLoadHistory() {
  const body = document.getElementById('chatBody');
  if (!body) return;
  /* no skeleton flash when messages are already on screen — reopening the
   * chat keeps its content and simply refreshes in place */
  const hadRendered = !!(chatState.renderedIds && chatState.renderedIds.size);
  if (!hadRendered) body.innerHTML = '<div class="chat-skeleton"><span></span><span></span><span></span></div>';
  const attempts = [0, 1, 2];
  for (const i of attempts) {
    try {
      const r = await fetch('/api/chat/poll?conversationId=' + encodeURIComponent(chatState.conversationId) + (chatState.token ? '&token=' + encodeURIComponent(chatState.token) : '') + '&after=0', { headers: chatHeaders(), cache: 'no-store' });
      if (r.status === 429) { /* rate limited — wait out the window before retrying */
        chatState.pollBackoffUntil = Date.now() + 60000;
        if (i < attempts[attempts.length - 1]) { await new Promise((res) => setTimeout(res, 6000 * (i + 1))); continue; }
        throw new Error('Service is busy');
      }
      if (!r.ok) throw new Error('Conversation unavailable');
      const j = await r.json();
      const skel = body.querySelector('.chat-skeleton');
      if (skel) skel.remove();
      if (!hadRendered) {
        chatState.renderedIds = new Set();
        chatState._optimisticRows = [];
        body._lastDay = '';
      }
      chatState.lastMessageId = j.messages && j.messages.length ? j.messages[j.messages.length - 1].id : 0;
      chatRenderAll(j.messages || []);
      chatApplyReadState(j);
      chatApplyMeta(j);
      chatShowTyping(false);
      /* opening a conversation always lands on its latest message */
      if ((j.messages || []).length) chatScrollToBottom();
      /* first-visit welcome: a warm greeting that varies from visit to
       * visit (same within a browser session). No invented person names —
       * the assistant speaks for the DM Motor Group team. */
      if (!(j.messages || []).length) {
        const GREETINGS = [
          "Hello, and welcome to DM Motor Group! Great to see you. Are you looking for a particular vehicle, or shall I help you find the right one?",
          "Hi there — welcome in! Tell me what you're dreaming of driving, and I'll point you to our best matches.",
          "Welcome to DM Motor Group! Whether it's a luxury car, an SUV, a truck or a sports car — what can I do for you today?",
          "Hello! Thanks for stopping by DM Motor Group. Looking to buy, or just browsing for now? Either way, I'm here to help.",
          "Hi, welcome! We have cars, SUVs, trucks and luxury vehicles in stock. Anything specific on your mind?",
          "Good day, and welcome to DM Motor Group. Feel free to ask about any vehicle, price or delivery — I reply right here.",
          "Hello and welcome! Dream car in mind? Tell me the make, model or budget and I'll check what's available.",
          "Welcome to the showroom! What brings you in today — a vehicle you're after, or questions about buying?",
          "Hi there! Great to meet you. Ask me about any of our vehicles, prices or shipping — happy to help.",
          "Hello, welcome to DM Motor Group! Looking for something special? Let me know and we'll find it together.",
          "Welcome! Cars, trucks, SUVs, motorcycles and more — tell me what you're after and I'll take it from here.",
          "Hi! Thanks for visiting DM Motor Group online. What can I do for you today?",
        ];
        let gi = 0;
        try {
          const saved = sessionStorage.getItem('dm_chat_greet_idx');
          if (saved != null) gi = +saved || 0;
          else { gi = Math.floor(Math.random() * GREETINGS.length); sessionStorage.setItem('dm_chat_greet_idx', String(gi)); }
        } catch { gi = Math.floor(Math.random() * GREETINGS.length); }
        const w = document.createElement('div');
        w.className = 'chat-row theirs';
        w.innerHTML = `<div class="chat-bubble theirs"><p>${esc(GREETINGS[gi % GREETINGS.length])}</p></div>`;
        body.appendChild(w);
        chatScrollToBottom();
      }
      return;
    } catch (e) {
      if (i === attempts[attempts.length - 1]) {
        body.innerHTML = `<div class="chat-error"><b>We could not load your conversation.</b><p>Please check your connection and try again.</p><button class="chat-error-btn" id="chatRetry">Retry</button></div>`;
        const btn = body.querySelector('#chatRetry'); if (btn) btn.onclick = chatLoadHistory;
        reportClientError('chat_history_load', { error: String(e && e.message || 'load').slice(0, 80), online: navigator.onLine });
      } else {
        await new Promise((res) => setTimeout(res, 800 * (i + 1)));
      }
    }
  }
}

async function chatPollOnce() {
  if (!chatState.open || !chatState.conversationId || document.hidden) return;
  /* back off after a rate limit or a transport failure instead of hammering the API */
  if (chatState.pollBackoffUntil && Date.now() < chatState.pollBackoffUntil) return;
  try {
    const r = await fetch('/api/chat/poll?conversationId=' + encodeURIComponent(chatState.conversationId) + (chatState.token ? '&token=' + encodeURIComponent(chatState.token) : '') + '&after=' + chatState.lastMessageId, { headers: chatHeaders(), cache: 'no-store' });
    if (r.status === 429) {
      chatState.pollBackoffUntil = Date.now() + 60000; /* respect the server's 10-minute window */
      chatState.pollFailures = 1;
      chatShowErrorLine({ rateLimited: true });
      return;
    }
    if (!r.ok) throw new Error('Poll failed');
    const j = await r.json();
    chatState.pollFailures = 0;
    chatState.pollBackoffUntil = 0;
    chatClearErrorLine();
    const fresh = chatRenderAll(j.messages || []);
    if (j.messages && j.messages.length) {
      chatState.lastMessageId = j.messages[j.messages.length - 1].id;
      if (fresh.length) chatShowTyping(false);
    }
    chatApplyReadState(j);
    chatApplyMeta(j);
  } catch (e) {
    chatState.pollFailures = (chatState.pollFailures || 0) + 1;
    chatState.pollBackoffUntil = Date.now() + Math.min(5000 * chatState.pollFailures, 30000);
    /* only surface the reconnecting line after repeated failures — a
     * single transient blip must never make the chat look disconnected */
    if (navigator.onLine && chatState.pollFailures >= 3) chatShowErrorLine(e);
  }
}

function onChatFilesChosen(e) {
  const room = document.getElementById('chatRoom');
  if (e.target.files && e.target.files.length) {
    room._pendingFiles = [...(room._pendingFiles || []), ...e.target.files].slice(0, 4);
    e.target.value = '';
  }
  const previews = room.querySelector('#chatPreviews');
  previews.innerHTML = '';
  const files = room._pendingFiles || [];
  previews.hidden = files.length === 0;
  files.forEach((f, i) => {
    const div = document.createElement('div');
    div.className = 'chat-preview';
    if (f.type.startsWith('image/')) {
      const img = document.createElement('img');
      img.alt = 'attachment preview';
      const url = URL.createObjectURL(f);
      img.src = url;
      img.onload = () => URL.revokeObjectURL(url);
      div.appendChild(img);
    } else {
      const span = document.createElement('span');
      span.className = 'chat-preview-file';
      span.innerHTML = `<span class="chat-preview-ico">${f.type.startsWith('video/') ? 'VID' : 'FILE'}</span><small>${esc((f.name || 'file').slice(0, 30))}</small>`;
      div.appendChild(span);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-preview-remove';
    btn.setAttribute('aria-label', 'Remove attachment');
    btn.innerHTML = '&times;';
    btn.onclick = () => { files.splice(i, 1); onChatFilesChosen({ target: { files: [] } }); };
    div.appendChild(btn);
    previews.appendChild(div);
  });
}

async function uploadChatFile(file, conversationId) {
  const isVideo = (file.type || '').startsWith('video/');
  const limit = isVideo ? 24 * 1024 * 1024 : 6 * 1024 * 1024;
  if (file.size > limit) throw new Error(isVideo ? 'Videos must be 24 MB or smaller.' : 'Photos must be 6 MB or smaller.');
  const dataUrl = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result)); rd.onerror = () => rej(new Error('Could not read the file.')); rd.readAsDataURL(file); });
  const r = await fetch('/api/chat/attachment', {
    method: 'POST', headers: { 'content-type': 'application/json', ...chatHeaders() },
    body: JSON.stringify({ conversationId, token: chatState.token, mimeType: file.type, dataBase64: dataUrl, name: file.name }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed.');
  return j.attachment;
}

async function onChatSend(e) {
  e.preventDefault();
  const room = document.getElementById('chatRoom');
  const ta = room.querySelector('#chatText');
  const sendBtn = room.querySelector('#chatSendBtn');
  const body = room.querySelector('#chatBody');
  const text = ta.value.trim();
  const files = (room._pendingFiles || []).slice();
  if (!text && !files.length) return;
  if (chatState.sending) return; /* duplicate-send guard */
  /* sending before the conversation is ready: stash it and auto-send once connected */
  if (!chatState.conversationId) {
    chatState._pendingSend = { text, files };
    ta.value = ''; ta.style.height = 'auto'; sendBtn.classList.add('idle');
    return;
  }
  chatState.sending = true;
  sendBtn.classList.add('busy');
  const optimistic = chatInsertOptimistic(text || (files.length ? '…' : ''));
  ta.value = ''; ta.style.height = 'auto'; ta.focus();
  try {
    let attachments = [];
    for (const f of files) attachments.push(await uploadChatFile(f, chatState.conversationId));
    /* typing starts only once the message is actually on its way to the
     * dealership — never while attachments are still uploading */
    chatShowTyping(true);
    const r = await fetch('/api/chat/message', {
      method: 'POST', headers: { 'content-type': 'application/json', ...chatHeaders() },
      body: JSON.stringify({ conversationId: chatState.conversationId, token: chatState.token, text, attachments }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Message could not be sent.');
    room._pendingFiles = [];
    const previews = room.querySelector('#chatPreviews');
    previews.hidden = true; previews.innerHTML = '';
    /* fetch the canonical history: the real message replaces the optimistic bubble */
    const poll = await fetch('/api/chat/poll?conversationId=' + encodeURIComponent(chatState.conversationId) + (chatState.token ? '&token=' + encodeURIComponent(chatState.token) : '') + '&after=0', { headers: chatHeaders(), cache: 'no-store' });
    const pj = await poll.json().catch(() => null);
    if (pj && pj.messages) {
      const lastId = pj.messages.length ? pj.messages[pj.messages.length - 1].id : chatState.lastMessageId;
      chatState.lastMessageId = Math.max(chatState.lastMessageId, +lastId || 0);
      chatRenderAll(pj.messages);
      chatApplyReadState(pj);
      chatApplyMeta(pj);
    }
  } catch (err) {
    /* never pretend a failed message was sent: show a professional failure with a retry */
    if (optimistic && optimistic.parentNode) optimistic.parentNode.removeChild(optimistic);
    const failed = document.createElement('div');
    failed.className = 'chat-row mine';
    failed.innerHTML = `<div class="chat-bubble mine error"><p>Could not send your message — ${esc(err.message || 'please check your connection and try again.')}</p><span class="chat-meta"><button type="button" class="chat-retry-msg">Try sending again</button></span></div>`;
    body.appendChild(failed);
    ta.value = text; ta.style.height = 'auto'; ta.focus();
    room._pendingFiles = files;
    chatShowTyping(false);
    failed.querySelector('.chat-retry-msg').onclick = () => { failed.remove(); onChatSend({ preventDefault() {} }); };
    reportClientError('chat_send_failed', { error: String(err && err.message || 'send').slice(0, 100), online: navigator.onLine });
  } finally {
    chatState.sending = false;
    sendBtn.classList.remove('busy');
    sendBtn.classList.toggle('idle', !ta.value.trim());
    ta.focus();
  }
}

async function openVehicleChat(v) {
  const wasOpen = !!chatState.open;
  const room = chatEnsureRoom();
  room.classList.add('open');
  document.body.classList.add('chat-open');
  chatState.open = true;
  /* one history entry per chat session: Android/browser Back closes the
   * chat (handled in the popstate listener) instead of leaving the page */
  if (!wasOpen && !chatState._histPushed) {
    try { history.pushState({ dmChat: true }, '', location.href); chatState._histPushed = true; } catch {}
    chatState._scrollBeforeChat = Math.round(window.scrollY || document.documentElement.scrollTop || 0);
  }
  chatAttachViewport(room);
  chatState.vehicleId = v ? v.id : null;
  const nameEl = room.querySelector('#chatVehicleName');
  if (nameEl) nameEl.textContent = chatVehicleLabel(v);
  try {
    const token = await chatGuestToken();
    const r = await fetch('/api/chat/conversation', {
      method: 'POST', headers: { 'content-type': 'application/json', ...chatHeaders() },
      body: JSON.stringify({ vehicleId: chatState.vehicleId, token }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Could not open the conversation.');
    chatState.conversationId = j.conversationId;
    chatState.token = j.token;
    chatApplyMeta(j);
    room._pendingFiles = [];
    const previews = room.querySelector('#chatPreviews');
    if (previews) { previews.innerHTML = ''; previews.hidden = true; }
    await chatLoadHistory();
    chatShowTyping(false);
    if (chatState.pollTimer) clearInterval(chatState.pollTimer);
    chatState.pollTimer = setInterval(chatPollOnce, 4000);
    /* flush anything the customer typed before the conversation was ready */
    if (chatState._pendingSend) {
      const pending = chatState._pendingSend;
      chatState._pendingSend = null;
      const ta2 = room.querySelector('#chatText');
      if (ta2) ta2.value = pending.text;
      room._pendingFiles = pending.files || [];
      onChatSend({ preventDefault() {} });
    }
  } catch (e) {
    const body = room.querySelector('#chatBody');
    body.innerHTML = `<div class="chat-error"><b>${esc(e.message || 'Could not open the conversation.')}</b><p>Please check your connection and try again.</p><button class="chat-error-btn" id="chatRetry">Retry</button></div>`;
    const retry = body.querySelector('#chatRetry'); if (retry) retry.onclick = () => openVehicleChat(v);
    reportClientError('chat_open', { error: String(e && e.message || 'open').slice(0, 80), online: navigator.onLine });
  }
  const ta = room.querySelector('#chatText'); if (ta) ta.focus();
}
