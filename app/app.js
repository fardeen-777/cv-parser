{
'use strict';
// ================================================================ basics
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const abs = (p) => new URL(p, document.baseURI).href;
// Set by local-store.js in the download (zip) version: browser storage instead of claude.ai, and OCR files loaded from disk.
const LOCAL = window.CV_LOCAL || null;
async function assetBlob(id) {
  if (LOCAL) return LOCAL.assetBlob(id);
  const r = await fetch('/_blob/' + id); return r.ok ? r.blob() : null;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const nowStr = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STATUS = { fully_completed: 'Fully completed', partially_completed: 'Partially completed', difficult_to_read: 'Difficult to read' };
const FIELDS = { name: 'Name', father: "Father's name", email: 'Email', phone: 'Phone', address: 'Address', dob: 'Date of birth / age', experience: 'Work experience', education: 'Education', skills: 'Skills', nid: 'NID number', district: 'District (permanent)', thana: 'Thana (permanent)', upazila: 'Upazila (permanent)', training: 'Training' };
// Not every CV gives these, so they can be filtered on but do not stop a record counting as fully completed.
const OPTIONAL_FIELDS = ['father', 'skills', 'nid', 'district', 'thana', 'upazila', 'training'];
const IMG_EXT = ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif', 'jfif'];
const SUPPORTED = ['pdf', 'docx', 'txt', ...IMG_EXT];
const extOf = (n) => (n.split('.').pop() || '').toLowerCase();
const MAX_RAW = 40000;

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
}
function confirmBox(text, okLabel = 'Yes') {
  return new Promise((res) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal"><div class="box"><p>${esc(text)}</p><div class="actions"><button id="mNo">Cancel</button><button class="primary" id="mOk">${esc(okLabel)}</button></div></div></div>`;
    $('#mNo').onclick = () => { m.innerHTML = ''; res(false); };
    $('#mOk').onclick = () => { m.innerHTML = ''; res(true); };
    $('#mOk').focus();
  });
}

// ================================================================ formatting & status
function fmtDob(iso) { if (!iso) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); return m ? `${m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : iso; }
const isoToDmy = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || ''); };
// Accepts DD/MM/YYYY (also with - or .), YYYY-MM-DD, or "1 July 1993"; returns YYYY-MM-DD or null
function parseDobInput(v) {
  v = (v || '').trim(); if (!v) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v); let y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(v))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})$/.exec(v))) { d = +m[1]; mo = MONTHS.findIndex((x) => x.toLowerCase() === m[2].slice(0, 3).toLowerCase()) + 1; y = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (!mo || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1930 || dt > new Date()) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// Age in years and months from the date of birth ('29 years and 4 months'), else the age typed in.
function ageOf(c) {
  const a = CVRules.ageYm(c.dob || '');
  if (a) return a;
  const t = (c.age || '').trim();
  return /^\d{1,2}$/.test(t) ? t + ' years' : t;
}
const period = (e) => { const s = (e.start || '').trim(), n = (e.end || '').trim(); return s && n ? `${s} – ${n}` : (s || n); };
const jobLength = (e) => { const [n, exact] = CVRules.jobMonths(e.start, e.end); return n ? CVRules.ymText(n, !exact) : ''; };
const totalExp = (c) => { const [n, exact] = CVRules.totalMonths(c.experience || []); return n ? CVRules.ymText(n, !exact) : ''; };
const undatedJobs = (jobs) => (jobs || []).filter((e) => (e.organisation || e.position) && !CVRules.jobMonths(e.start, e.end)[0]).length;
const totalExpLine = (c) => { const t = totalExp(c), u = undatedJobs(c.experience); return (t ? `· ${t} in total` : '') + (u ? ` (${u} job${u === 1 ? '' : 's'} without full dates not counted)` : ''); };
const trainingLines = (c) => (c.training || []).map((e) => { let l = [e.title, e.institute, period(e), e.duration].filter(Boolean).join(', '); if (e.topic && !(e.title || '').includes(e.topic)) l += ' — ' + e.topic; return l; }).filter(Boolean);
function expLines(c) {
  // User rule 2026-12-29: only the job's length goes in the brackets, not its dates.
  const out = (c.experience || []).map((e) => { let l = [e.position, e.organisation].filter(Boolean).join(', ') || '(details missing)'; const ln = jobLength(e); if (ln) l += ` (${ln})`; return l; });
  if (!out.length && c.noExperience) out.push('No work experience (fresher)');
  return out;
}
// Records saved before the major had its own box keep it inside the degree name: split it out for showing.
// Results are written without their scale (user rule 2026-12-28): "CGPA 3.45 out of 4.00" -> "CGPA 3.45".
const cleanResult = (r) => { const t = (r || '').replace(/^\s*result\s*[:\-]?\s*/i, '').trim(); const m = t.match(/^(\d\.\d{1,2})\s*(?:out\s*of|\/)\s*([45])(?:\.0+)?$/i); return m ? `${m[2] === '4' ? 'CGPA' : 'GPA'} ${m[1]}` : t.replace(/\s*(?:out\s*of|\/)\s*\d(?:\.\d+)?\s*$/i, '').trim(); };
const eduOf = (e) => { const x = e.major !== undefined ? { ...e } : { ...e, ...CVRules.splitMajor(e.degree, e.institution) }; x.result = cleanResult(x.result); return x; };
// User rule 2026-12-28: "Degree (Major), CGPA 3.45 or First Class, Board/institute, years".
const eduLines = (c) => (c.education || []).map(eduOf).map((e) => [[e.degree, e.major ? `(${e.major})` : ''].filter(Boolean).join(' '), e.result, e.institution, period(e)].filter(Boolean).join(', '));
function missingFields(c) {
  const m = [];
  for (const f of ['name', 'email', 'phone', 'address']) if (!(c[f] || '').trim()) m.push(f);
  if (!(c.dob || '').trim() && !(c.age || '').trim()) m.push('dob');
  if (!(c.experience || []).length && !c.noExperience) m.push('experience');
  if (!(c.education || []).length) m.push('education');
  if (!(c.father || '').trim()) m.push('father');
  if (!(c.skills || []).length) m.push('skills');
  for (const f of ['nid', 'district', 'thana', 'upazila']) if (!(c[f] || '').trim()) m.push(f);
  if (!(c.training || []).length) m.push('training');
  return m;
}
function incomplete(c) {
  const o = [];
  if ((c.experience || []).some((e) => !e.organisation || !(e.start || e.end))) o.push('experience');
  if ((c.education || []).some((e) => !e.degree || !e.institution)) o.push('education');
  return o;
}
function questions(c) {
  const q = [];
  for (const [f, it] of Object.entries(c.review || {})) q.push(['top', f, it]);
  for (const s of ['experience', 'education', 'training']) (c[s] || []).forEach((e, i) => { for (const [f, it] of Object.entries(e.review || {})) q.push([`${s}${i}`, f, it]); });
  return q;
}
// User rule 2026-12-27: the address is never left as a question. Whatever was suggested for the address,
// district, thana and upazila goes straight into the boxes; the admin corrects it later if needed.
const ADDRESS_KEYS = ['address', 'district', 'thana', 'upazila'];
function takeAddress(c) {
  if (!c || !c.review) return c;
  for (const k of ADDRESS_KEYS) {
    const it = c.review[k];
    if (!it) continue;
    if (!c[k] && it.suggestion) c[k] = it.suggestion;
    if (c[k]) delete c.review[k];
  }
  return c;
}
function computeStatus(doc) {
  const c = doc.cand || {};
  if (doc.error) return 'difficult_to_read';
  if (!missingFields(c).filter((m) => !OPTIONAL_FIELDS.includes(m)).length && !questions(c).length && !incomplete(c).length) return 'fully_completed';
  if (doc.poor) return 'difficult_to_read';
  return 'partially_completed';
}
const badge = (s) => s ? `<span class="badge b-${esc(s)}">${esc(STATUS[s] || s)}</span>` : '<span class="badge">–</span>';
const methodLabel = (d) => d.method === 'text' ? 'Text' : d.method ? `${d.method === 'ocr' ? 'OCR' : 'Text + OCR'}${d.ocrConf != null ? ' · ' + Math.round(d.ocrConf) + '%' : ''}` : '–';

// ================================================================ storage
const S = { cvs: new Map(), batches: new Map(), db: null, assets: null, downloads: null, ready: false, saved: false, blobs: new Map(), pend: new Map(), unsaved: new Map(), conn: '' };
function sortedCvs(batchId) {
  return [...S.cvs.values()].filter((d) => !batchId || d.batchId === batchId).sort((a, b) => (a.seq || 0) - (b.seq || 0) || a.uploadedAt.localeCompare(b.uploadedAt));
}
async function putCv(doc) {
  doc.status = computeStatus(doc);
  S.cvs.set(doc.id, doc);
  if (S.db) {
    try { await S.db.doc('cvs/' + doc.id).set(JSON.parse(JSON.stringify(doc))); S.unsaved.delete(doc.id); connOk(); }
    catch (e) {
      if (e.code === 'quota_exceeded') toast('Storage is full. Delete old batches to save more.');
      else { S.unsaved.set(doc.id, doc); connLost(); }
    }
  }
}
// Saves that failed (for example while the claude.ai sign-in had expired) are tried again every 30 seconds.
async function retryUnsaved() {
  if (!S.db || !S.unsaved.size) return;
  for (const doc of [...S.unsaved.values()]) {
    try { await S.db.doc('cvs/' + doc.id).set(JSON.parse(JSON.stringify(doc))); S.unsaved.delete(doc.id); }
    catch (_) { connLost(); return; }
  }
  connOk();
}
setInterval(retryUnsaved, 30000);
window.addEventListener('online', retryUnsaved);
function connLost() { if (S.conn !== 'lost') { S.conn = 'lost'; notice(); } }
function connOk() { if (S.conn === 'lost') { S.conn = ''; notice(); if (!S.unsaved.size) toast('Connection back. Everything is saved.'); } }
// Files waiting to be read are kept in the batch record (with a saved copy of the file), so a reload can continue them.
function pendOf(batchId) { if (!S.pend.has(batchId)) S.pend.set(batchId, new Map()); return S.pend.get(batchId); }
let pendTimer = new Map();
function savePending(batchId, now) {
  clearTimeout(pendTimer.get(batchId));
  const go = async () => {
    const b = S.batches.get(batchId); if (!b || !S.db) return;
    const pending = [...pendOf(batchId).values()].filter((x) => !S.cvs.has(x.id));
    const nb = { ...b, pending, workingAt: Q.running ? Date.now() : 0, workingBy: TAB_ID };
    try { await S.db.doc('batches/' + batchId).set(nb); S.batches.set(batchId, nb); } catch (_) {}
  };
  if (now) return go();
  pendTimer.set(batchId, setTimeout(go, 1500));
}
// Unfinished files of a batch: saved as pending but not read yet, and not in this page's queue.
function unfinished(batchId) {
  const b = S.batches.get(batchId) || {};
  const inQ = new Set(Q.items.map((x) => x.id)); if (Q.current) inQ.add(Q.current.id);
  return (b.pending || []).filter((x) => !inQ.has(x.id) && !S.cvs.has(x.id));
}
// This tab keeps its id across a reload, so a reload doesn't look like another computer.
const TAB_ID = (() => { let id = ''; try { id = sessionStorage.getItem('cvTab') || ''; if (!id) { id = uid(); sessionStorage.setItem('cvTab', id); } } catch (_) { id = uid(); } return id; })();
// Another computer (or tab) is reading this batch if it reported in during the last 3 minutes.
const busyElsewhere = (batchId) => { const b = S.batches.get(batchId) || {}; const mine = Q.running && (Q.current && Q.current.batchId === batchId || Q.items.some((x) => x.batchId === batchId)); return !mine && b.workingBy !== TAB_ID && b.workingAt && Date.now() - b.workingAt < 3 * 60 * 1000; };
setInterval(() => { if (Q.running && Q.current) savePending(Q.current.batchId, true); }, 60000);
async function resumeBatch(batchId) {
  const list = unfinished(batchId);
  let ok = 0, lost = [];
  toast('Getting the unfinished files…');
  for (const x of list) {
    let blob = null;
    if (x.assetId) { try { blob = await assetBlob(x.assetId); } catch (_) {} }
    if (!blob) { lost.push(x); continue; }
    pendOf(batchId).set(x.id, x);
    Q.items.push({ id: x.id, batchId, blob, name: x.name, size: x.size, seq: x.seq, assetId: x.assetId });
    ok++;
  }
  if (lost.length) {
    for (const x of lost) pendOf(batchId).delete(x.id);
    const b = S.batches.get(batchId); if (b) b.lostFiles = (b.lostFiles || []).concat(lost.map((x) => x.name)).slice(-200);
    await savePending(batchId, true);
  }
  toast(ok ? `Continuing ${ok} file(s).` + (lost.length ? ` ${lost.length} could not be found and need to be uploaded again.` : '') : 'These files could not be found. Please upload them again.');
  runQueue(); render();
}
function resumeBox(batchId) {
  const b = S.batches.get(batchId) || {};
  const list = unfinished(batchId);
  const s = batchStats(batchId);
  const gone = Math.max(0, s.total - s.done - s.queued - list.length);
  let h = '';
  if (busyElsewhere(batchId)) return (list.length || s.total > s.done) ? `<div class="banner" style="margin:8px 0">“${esc(b.name)}” is being read on another computer or tab (${s.done} of ${s.total} done).</div>` : '';
  if (list.length) h += `<div class="banner" style="margin:8px 0"><b>${list.length} file(s) in “${esc(b.name)}” were not finished</b>, probably because the page was closed, reloaded or lost its connection. <button class="tiny primary" data-resume="${esc(batchId)}">Continue reading them</button></div>`;
  else if (gone && !Q.running && S.ready) h += `<div class="banner" style="margin:8px 0">${gone} file(s) in “${esc(b.name)}” were not finished and no copy was kept${(b.lostFiles || []).length ? ': ' + esc(b.lostFiles.slice(0, 10).join(', ')) + (b.lostFiles.length > 10 ? '…' : '') : ''}. Please upload them again.</div>`;
  return h;
}
document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-resume]'); if (t) { t.disabled = true; resumeBatch(t.dataset.resume); } });
async function putBatch(b) {
  S.batches.set(b.id, b);
  if (S.db) { try { await S.db.doc('batches/' + b.id).set({ ...b }); } catch (e) { toast('Could not save the batch: ' + (e.message || e.code)); } }
}
async function deleteBatch(id) {
  const docs = sortedCvs(id);
  for (const d of docs) {
    S.cvs.delete(d.id);
    if (S.db) { try { await S.db.doc('cvs/' + d.id).delete(); } catch (_) {} }
    if (S.assets && d.assetId) { try { await S.assets.delete(d.assetId); } catch (_) {} }
  }
  S.batches.delete(id);
  Q.items = Q.items.filter((x) => x.batchId !== id);
  if (S.db) { try { await S.db.doc('batches/' + id).delete(); } catch (_) {} }
}
async function initStorage() {
  if (!window.claude || !window.claude.use) { S.ready = true; notice(); return; }
  const timer = setTimeout(() => { if (!S.ready) { S.ready = true; notice('Saved records can\'t be reached yet. New results are kept on this page until it closes.'); render(); } }, 10000);
  window.claude.use('downloads').then((d) => { S.downloads = d; }).catch(() => {});
  window.claude.use('assets').then((a) => { S.assets = a; }).catch(() => {});
  let db = null;
  try { db = await window.claude.use('db'); } catch (_) { db = null; }
  if (!db) { clearTimeout(timer); S.ready = true; notice(); render(); return; }
  S.db = db; S.saved = true;
  let gotCv = false, gotB = false;
  const done = () => { if (gotCv && gotB && !S.ready) { clearTimeout(timer); S.ready = true; notice(); } };
  db.collection('batches').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') S.batches.delete(ch.doc.id); else S.batches.set(ch.doc.id, { ...ch.doc.data(), id: ch.doc.id });
    }
    if (!snap.metadata.fromCache) { gotB = true; connOk(); } done(); softRender();
  }, () => { gotB = true; done(); connLost(); });
  db.collection('cvs').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') S.cvs.delete(ch.doc.id);
      else { const d = JSON.parse(JSON.stringify({ ...ch.doc.data(), id: ch.doc.id })); if (d.cand && d.cand.review && ADDRESS_KEYS.some((k) => d.cand.review[k])) { takeAddress(d.cand); d.status = computeStatus(d); } S.cvs.set(ch.doc.id, d); }
    }
    if (!snap.metadata.fromCache) { gotCv = true; connOk(); } done(); softRender();
  }, () => { gotCv = true; done(); connLost(); });
}
function notice(extra) {
  const n = $('#notice');
  const msgs = [];
  if (S.conn === 'lost') msgs.push(`The connection to saved records was lost${S.unsaved.size ? ` (${S.unsaved.size} result(s) are waiting to be saved)` : ''}. ${LOCAL ? 'The browser refused to save (its storage may be full or blocked). Keep this page open; saving is retried every 30 seconds. Download an Excel copy now to be safe.' : 'Your claude.ai sign-in may have expired. Keep this page open, sign in to claude.ai in another tab, and saving will start again by itself within a minute. If it doesn\'t, reload this page: files that were not finished can be continued from the dashboard.'}`);
  if (extra) msgs.push(extra);
  else if (!S.saved) msgs.push('Records are not being saved in this view. Results stay on this page until you close it. Open the page from claude.ai, signed in, to keep them.');
  n.innerHTML = msgs.map((m) => `<div class="banner" style="margin:0;border-radius:0">${esc(m)}</div>`).join('');
}

// ================================================================ readers
let pdfReady = false;
function pdfLib() { if (!pdfReady) { if (!LOCAL) pdfjsLib.GlobalWorkerOptions.workerSrc = abs('vendor/pdf.worker.min.js'); pdfReady = true; } return pdfjsLib; }
const ocrWorkers = {};
async function getOcr(progress, lang = 'eng') {
  if (ocrWorkers[lang]) return ocrWorkers[lang];
  ocrWorkers[lang] = (async () => {
    progress(lang === 'eng' ? 'Loading the free OCR reader (about 7 MB, first time only)' : 'Loading the Bangla reader (about 2 MB, first time only)');
    const opts = LOCAL ? await LOCAL.ocrOptions(lang) : {
      workerPath: abs('vendor/ocr-worker.js'), corePath: abs('vendor/core'), langPath: abs('vendor/lang'),
      workerBlobURL: false, gzip: true, cacheMethod: 'none',
    };
    const w = await Tesseract.createWorker(lang, 1, opts);
    await w.setParameters({ tessedit_pageseg_mode: '3' });   // automatic page layout, as in the offline app
    return w;
  })();
  try { return await ocrWorkers[lang]; } catch (e) { delete ocrWorkers[lang]; throw e; }
}
function prepCanvas(src, w, h, rot = 0, force = null) {
  let scale = 1;
  if (force) scale = force; else if (w < 2000) scale = Math.min(3, 2400 / Math.max(w, 1)); else if (w > 4000) scale = 3500 / w;
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const c = document.createElement('canvas');
  const swap = rot === 90 || rot === 270;
  c.width = swap ? H : W; c.height = swap ? W : H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(src, -W / 2, -H / 2, W, H);
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  const gray = new Float32Array(c.width * c.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
  // shadows, uneven light, underlines, table rules, grain (vendor-free, see imgprep.js)
  CVImg.clean(gray, c.width, c.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = gray[j]; d[i] = d[i + 1] = d[i + 2] = v; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(img, 0, 0);
  c.scale = scale;
  return c;
}
const OCR_OUT = { text: true, tsv: true, blocks: false, hocr: false };
// One page: English first; if many words come back unclear, read again as English + Bangla and keep that
// when it finds real Bangla text and is clearer. Then re-read lines that came out as one tall line of nonsense.
async function ocrCanvas(c, progress, langIn) {
  let lang = langIn || 'eng';
  let { data } = await (await getOcr(progress, lang)).recognize(c, { rotateAuto: true }, OCR_OUT);
  let words = CVLayout.parseTsv(data.tsv, 1);
  if (!langIn && words.length && CVLayout.lowShare(words) >= 0.10) {
    progress('Some text may be Bangla, reading it again with Bangla');
    try {
      const d2 = (await (await getOcr(progress, 'eng+ben')).recognize(c, { rotateAuto: true }, OCR_OUT)).data;
      const w2 = CVLayout.parseTsv(d2.tsv, 1);
      if (w2.length && CVLayout.realBanglaWords(w2) >= 3 && CVLayout.meanConf(w2) >= CVLayout.meanConf(words) + 3) { data = d2; words = w2; lang = 'eng+ben'; }
    } catch (e) { console.warn('Bangla reader unavailable', e); }
  }
  if (words.length && !(Math.abs(data.rotateRadians || 0) > 0.01)) {
    const bad = CVLayout.mergedLines(words);
    if (bad.length) {
      const wk = await getOcr(progress, lang);
      await wk.setParameters({ tessedit_pageseg_mode: '6' });
      try {
        for (const b of bad) {
          const rect = { left: Math.round(b.x0), top: Math.round(b.y0), width: Math.round(Math.min(c.width, b.x1) - b.x0), height: Math.round(Math.min(c.height, b.y1) - b.y0) };
          const r = await wk.recognize(c, { rectangle: rect }, OCR_OUT);
          const nw = CVLayout.parseTsv(r.data.tsv, 1).map((w) => ({ ...w, key: 'r' + b.key + '.' + w.key }));
          if (nw.length && CVLayout.meanConf(nw) >= b.conf + 20) words = words.filter((w) => w.key !== b.key).concat(nw);
        }
      } finally { await wk.setParameters({ tessedit_pageseg_mode: '3' }); }
    }
  }
  return { words, lang, conf: Math.round(CVLayout.meanConf(words) * 10) / 10 };
}
async function ocrSource(src, w, h, progress) {
  await getOcr(progress);
  const run = async (rot, force, lang) => {
    const c = prepCanvas(src, w, h, rot, force);
    const r = await ocrCanvas(c, progress, lang);
    const words = r.words.map((x) => ({ ...x, x0: x.x0 / c.scale, x1: x.x1 / c.scale, y0: x.y0 / c.scale, y1: x.y1 / c.scale }));
    return { segs: CVLayout.segments(words), W: c.width / c.scale, conf: r.conf, text: words.map((x) => x.text).join(' '), rot, lang: r.lang };
  };
  let best = await run(0);
  if (best.conf < 60 || best.text.replace(/\s/g, '').length < 80) {
    for (const r of [90, 270, 180]) {
      progress('Text unclear, trying the page turned ' + r + '°');
      const t = await run(r);
      if (t.conf > best.conf + 5) best = t;
      if (best.conf >= 75) break;
    }
  }
  let segs = best.segs;
  if (w < 1400 && w * 1.0 >= 300) {
    // Small images are enlarged for OCR; large headings (often the name) can be missed that way, so read once more at real size.
    progress('Checking large headings');
    const extra = await run(best.rot, 1, best.lang);
    segs = CVLayout.mergeSegs(segs, extra.segs);
  }
  const lay = CVLayout.order(segs, best.W);
  return { text: lay.text, conf: best.conf, columns: lay.columns };
}
// Footers and watermarks added by phone scanner apps ("Scanned with CamScanner"). They are not part of the CV.
const WATERMARK_RE = /camscanner|cam\s*scanner|adobe\s+scan|genius\s+scan|tap\s*scanner|microsoft\s+lens|office\s+lens|doc\s*scanner|clear\s*scan|notebloc|tiny\s*scanner|smallpdf|ilovepdf/i;
const stripWatermarks = (t) => t.split('\n').filter((l) => !(l.trim().length <= 40 && WATERMARK_RE.test(l))).join('\n');
function pageLines(items) {
  const lines = []; let cur = '', lastY = null, lastEnd = null;
  for (const it of items) {
    if (!('str' in it)) continue;
    const y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || 10;
    if (lastY !== null && Math.abs(y - lastY) > h * 0.5) { lines.push(cur); cur = ''; lastEnd = null; }
    if (it.str && !it.str.trim()) {
      if (cur && !cur.endsWith(' ')) cur += (it.width || 0) > h * 1.2 ? '  ' : ' ';
      lastEnd = x + (it.width || 0);
    } else if (it.str) {
      if (cur && lastEnd !== null) cur += (x - lastEnd > h * 1.2) ? '  ' : ((x - lastEnd > h * 0.15 && !cur.endsWith(' ') && !it.str.startsWith(' ')) ? ' ' : '');
      cur += it.str; lastEnd = x + (it.width || 0);
    }
    lastY = y;
    if (it.hasEOL) { lines.push(cur); cur = ''; lastEnd = null; lastY = null; }
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}
async function readPdf(buf, progress) {
  const pdf = await pdfLib().getDocument({ data: buf, isEvalSupported: false }).promise;
  const texts = [], confs = []; let usedOcr = false, usedText = false;
  for (let n = 1; n <= pdf.numPages; n++) {
    progress(`Reading page ${n} of ${pdf.numPages}`);
    const page = await pdf.getPage(n);
    const tc = await page.getTextContent();
    const t = stripWatermarks(pageLines(tc.items));
    if (t.replace(/\s/g, '').length >= 40) { texts.push(t); usedText = true; continue; }
    progress(`Scanning page ${n} of ${pdf.numPages} with OCR`);
    const vp = page.getViewport({ scale: 300 / 72 });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const r = await ocrSource(c, c.width, c.height, progress);
    texts.push(r.text); confs.push(r.conf); usedOcr = true;
  }
  return { text: texts.join('\n\n'), method: usedOcr && usedText ? 'mixed' : usedOcr ? 'ocr' : 'text', ocrConf: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length * 10) / 10 : null, pages: pdf.numPages };
}
async function readImage(blob, progress) {
  progress('Scanning image with OCR');
  const bmp = await createImageBitmap(blob);
  const r = await ocrSource(bmp, bmp.width, bmp.height, progress);
  return { text: r.text, method: 'ocr', ocrConf: Math.round(r.conf * 10) / 10, pages: 1 };
}
async function readDocx(buf, progress) {
  progress('Reading Word document');
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file('word/document.xml').async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const lines = [];
  const paraText = (p) => { let s = ''; for (const n of p.getElementsByTagNameNS(W, '*')) { if (n.localName === 't') s += n.textContent; else if (n.localName === 'tab') s += '\t'; else if (n.localName === 'br' || n.localName === 'cr') s += '\n'; } return s; };
  const walk = (el) => {
    for (const ch of el.children) {
      if (ch.localName === 'p') lines.push(paraText(ch));
      else if (ch.localName === 'tbl') {
        for (const tr of ch.getElementsByTagNameNS(W, 'tr')) {
          const cells = [...tr.children].filter((x) => x.localName === 'tc').map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(paraText).join(' ').trim()).filter(Boolean);
          lines.push(cells.join(' | '));
        }
      } else if (ch.localName === 'sdt') { const sc = [...ch.children].find((x) => x.localName === 'sdtContent'); if (sc) walk(sc); }
    }
  };
  walk(doc.getElementsByTagNameNS(W, 'body')[0]);
  return { text: lines.join('\n'), method: 'text', ocrConf: null, pages: 1 };
}
async function readFile(blob, name, progress) {
  const ext = extOf(name);
  let r;
  if (ext === 'pdf') r = await readPdf(new Uint8Array(await blob.arrayBuffer()), progress);
  else if (IMG_EXT.includes(ext)) r = await readImage(blob, progress);
  else if (ext === 'docx') r = await readDocx(await blob.arrayBuffer(), progress);
  else if (ext === 'txt') r = { text: await blob.text(), method: 'text', ocrConf: null, pages: 1 };
  else throw new Error(`Files of type .${ext} can't be read here. Save it as PDF or JPG first.`);
  let t = stripWatermarks(r.text).replace(/\r/g, '').replace(/ /g, ' ').replace(//g, '•').replace(/[ \t]*\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  r.text = t;
  r.poor = t.length < 120 || (r.ocrConf != null && r.ocrConf < 55);
  return r;
}
function buildCand(res) {
  const c = { review: {}, notes: [...res.notes] };
  c.skills = (res.fields.skills || {}).value || [];
  for (const k of ['name', 'father', 'email', 'phone', 'address', 'dob', 'age', 'nid', 'district', 'thana', 'upazila']) {
    const it = res.fields[k] || {};
    c[k] = it.value || '';
    if (!c[k] && it.reason) c.review[k] = { suggestion: it.suggestion || '', reason: it.reason };
  }
  if (c.dob || c.review.dob) delete c.review.age;
  takeAddress(c);
  c.experience = res.experience; c.education = res.education; c.training = res.training || [];
  for (const [k, v] of Object.entries(res.sectionReview)) c.review[k] = v;
  c.noExperience = false;
  return c;
}

// ================================================================ queue
const Q = { items: [], current: null, stage: '', started: 0, running: false };
async function addFiles(fileList, batchName) {
  const batch = { id: uid(), name: (batchName || '').trim().slice(0, 120) || 'Batch ' + nowStr(), createdAt: nowStr() };
  const added = [], skipped = [];
  const push = (blob, name) => { added.push({ id: uid(), batchId: batch.id, blob, name, size: blob.size }); };
  async function expandZip(blob, prefix, depth) {
    let zip;
    try { zip = await JSZip.loadAsync(blob); } catch (_) { skipped.push(prefix + ' (not a valid zip)'); return; }
    const entries = Object.values(zip.files).filter((f) => !f.dir);
    if (entries.length > 3000) { skipped.push(prefix + ' (too many files)'); return; }
    for (const f of entries) {
      const parts = f.name.split('/');
      const base = parts[parts.length - 1];
      if (parts.includes('__MACOSX') || base.startsWith('.') || base.startsWith('~$') || base.toLowerCase() === 'thumbs.db') continue;
      const display = prefix + '/' + f.name;
      const ext = extOf(base);
      if (ext === 'zip' && depth < 2) await expandZip(await f.async('blob'), display, depth + 1);
      else if (SUPPORTED.includes(ext)) push(await f.async('blob'), display);
      else skipped.push(display);
    }
  }
  for (const f of fileList) {
    const ext = extOf(f.name);
    if (ext === 'zip') await expandZip(f, f.name, 0);
    else if (SUPPORTED.includes(ext)) push(f, f.name);
    else skipped.push(f.name + (['tif', 'tiff'].includes(ext) ? ' (TIFF: save as JPG or PDF first)' : ''));
  }
  if (!added.length) return { added: 0, skipped };
  batch.total = added.length;
  added.forEach((a, i) => { a.seq = i; pendOf(batch.id).set(a.id, { id: a.id, name: a.name, size: a.size, seq: a.seq, assetId: null }); });
  batch.pending = [...pendOf(batch.id).values()];
  await putBatch(batch);
  Q.items.push(...added);
  stashOriginals(batch.id, added);
  runQueue();
  return { added: added.length, skipped, batchId: batch.id };
}
// Save a copy of each file right away, so the batch can be continued after a reload.
async function stashOriginals(batchId, items) {
  if (!S.assets || !S.db) return;
  for (const it of items) {
    if (it.assetId || S.cvs.has(it.id) || !S.batches.has(batchId)) continue;
    try { const a = await S.assets.upload(it.blob); it.assetId = a.id; const p = pendOf(batchId).get(it.id); if (p) p.assetId = a.id; savePending(batchId); }
    catch (_) {}
  }
  savePending(batchId);
}
const FILE_LIMIT_MS = 6 * 60 * 1000;
function withTimeout(p, ms) {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('Reading this file took more than ' + Math.round(ms / 60000) + ' minutes and was stopped. Try "Read again", or enter the details by hand.')), ms); })]).finally(() => clearTimeout(t));
}
async function resetOcr() {
  for (const k of Object.keys(ocrWorkers)) { const w = ocrWorkers[k]; delete ocrWorkers[k]; try { (await w).terminate(); } catch (_) {} }
}
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (_) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Q.running) keepAwake(true); });
async function processItem(it) {
  Q.current = it; Q.stage = 'Starting'; Q.started = Date.now(); softRender();
  const progress = (m) => { Q.stage = m; updateNow(); };
  const doc = { id: it.id, batchId: it.batchId, fileName: it.name, size: it.size, seq: it.seq, uploadedAt: nowStr(), processedAt: '', method: null, ocrConf: null, pages: null, poor: false, error: null, rawText: '', assetId: null, cand: null };
  if (it.existing) Object.assign(doc, { uploadedAt: it.existing.uploadedAt, assetId: it.existing.assetId, seq: it.existing.seq });
  if (it.assetId && !doc.assetId) doc.assetId = it.assetId;
  S.blobs.set(it.id, it.blob);
  try {
    let r;
    try { r = await withTimeout(readFile(it.blob, it.name, progress), FILE_LIMIT_MS); }
    catch (e) { if (/took more than/.test(e.message)) await resetOcr(); throw e; }
    progress('Finding candidate details');
    const res = CVRules.extract(r.text, { method: r.method, ocrConfidence: r.ocrConf });
    Object.assign(doc, { method: r.method, ocrConf: r.ocrConf, pages: r.pages, poor: r.poor, rawText: r.text.slice(0, MAX_RAW) });
    doc.cand = buildCand(res);
    if (r.poor) doc.cand.notes.push('Very little readable text was found. The file may be blurred, handwritten or low resolution.');
  } catch (e) {
    console.error(e);
    doc.error = String(e && e.message || e).slice(0, 300); doc.poor = true;
    doc.cand = { review: {}, notes: ['The file could not be read automatically. Please enter details by hand.'], experience: [], education: [] };
  }
  const ext = extOf(it.name);
  if (S.assets && !doc.assetId && (ext === 'pdf' || IMG_EXT.includes(ext))) {
    progress('Saving a copy of the original');
    try { const a = await S.assets.upload(it.blob); doc.assetId = a.id; } catch (_) {}
  }
  doc.processedAt = nowStr();
  await putCv(doc);
  const p = S.pend.get(it.batchId); if (p) { p.delete(it.id); savePending(it.batchId); }
}
async function runQueue() {
  if (Q.running) return;
  if (!S.ready) { setTimeout(runQueue, 500); return; }
  Q.running = true;
  keepAwake(true);
  while (Q.items.length) {
    const it = Q.items.shift();
    try { await processItem(it); } catch (e) { console.error(e); }
  }
  Q.running = false; Q.current = null; Q.stage = '';
  keepAwake(false);
  softRender();
}
window.addEventListener('beforeunload', (e) => { if (Q.running || Q.items.length) { e.preventDefault(); e.returnValue = ''; } });

// ================================================================ exports
async function save(filename, data) {
  if (!S.downloads) { toast(LOCAL ? 'Downloads are not available in this browser.' : 'Downloads are not available in this view. Open the page in claude.ai.'); return; }
  try { await S.downloads.save({ filename, data }); }
  catch (e) { if (e && e.code !== 'declined') toast('Could not save the file' + (e.message ? ': ' + e.message : '.')); }
}
// Excel/CSV columns, in the order the user asked for (2026-12-28): name, father, education, age, district,
// upazila/thana, professional experience, mobile, email, then everything else, with the admin's remark.
const EXPORT_COLS = [
  ['Candidate name', 26, (d, c) => c.name || ''],
  ["Father's name", 22, (d, c) => c.father || ''],
  ['Education', 60, (d, c) => eduLines(c).join('\n')],
  ['Age', 22, (d, c) => ageOf(c)],
  ['District', 16, (d, c) => c.district || ''],
  ['Upazila / Thana', 22, (d, c) => upazilaThana(c)],
  ['Total experience', 22, (d, c) => totalExp(c)],
  ['Work experience', 70, (d, c) => expLines(c).join('\n')],
  ['Mobile number', 16, (d, c) => (c.phone || '').replace(/\D/g, '')],
  ['Email', 28, (d, c) => c.email || ''],
  ['Address', 36, (d, c) => exportAddress(c.address)],
  ['Date of birth', 14, (d, c) => fmtDob(c.dob)],
  ['NID number', 18, (d, c) => c.nid || ''],
  ['Training', 50, (d, c) => trainingLines(c).join('\n')],
  ['Skills', 36, (d, c) => (c.skills || []).join('\n')],
  ['Remark', 30, (d, c) => c.remark || ''],
  ['Status', 20, (d) => STATUS[d.status] || ''],
  ['Missing fields', 28, (d, c) => missingFields(c).map((m) => FIELDS[m]).join(', ')],
  ['Open questions', 10, (d, c) => questions(c).length],
  ['Source file', 28, (d) => d.fileName],
  ['Batch', 18, (d) => (S.batches.get(d.batchId) || {}).name || ''],
];
const COLS = EXPORT_COLS.map((x) => x[0]);
// User rules 2026-12-29 for the downloads: upazila and thana share one cell; the word "permanent" never appears;
// phone numbers are digits only.
function upazilaThana(c) {
  const u = (c.upazila || '').trim(), t = (c.thana || '').trim();
  if (!u || !t || u.toLowerCase() === t.toLowerCase()) return u || t;
  return `${u} / ${t}`;
}
function exportAddress(a) {
  a = (a || '').trim();
  const lab = a.match(/\(?\s*permanent(?:\s+address)?\s*\)?\s*[:;\-]\s*/i);
  if (lab) {
    const pres = a.slice(0, lab.index).replace(/^\s*present(?:\s+address)?\s*[:;\-]\s*/i, '').replace(/[\s|;,]+$/, '').trim();
    const perm = a.slice(lab.index + lab[0].length).trim();
    if (!perm || /^same(\s+as)?(\s+(the|above|present))*(\s+address)?\.?$/i.test(perm)) return pres;
    return pres ? `${perm}; Present: ${pres}` : perm;
  }
  return a.replace(/\bpermanent\b\s*/gi, '').trim();
}
function rowsFor(docs) {
  return docs.map((d) => { const c = d.cand || {}; return EXPORT_COLS.map((x) => x[2](d, c)); });
}
const safeName = (s) => (s || 'export').replace(/[^\w\- ]+/g, '_').trim().replace(/\s+/g, '_').slice(0, 80) || 'export';
// Downloads (user rule 2026-12-28): jobs oldest first, numbered, with the dates on an indented line under each.
function jobsChrono(c) {
  const key = (e) => { const a = CVRules.monthIndex(e.start), b = CVRules.monthIndex(e.end, true); return [a == null ? Infinity : a, b == null ? Infinity : b]; };
  return (c.experience || []).map((e, i) => ({ e, i, k: key(e) })).sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || x.i - y.i).map((x) => x.e);
}
function expLinesNumbered(c, oneLine) {
  const jobs = jobsChrono(c);
  if (!jobs.length) return c.noExperience ? 'No work experience (fresher)' : '';
  return jobs.map((e, k) => {
    const head = `${k + 1}. ${[e.position, e.organisation].filter(Boolean).join(', ') || '(details missing)'}`;
    const ln = jobLength(e), when = [period(e), ln].filter(Boolean).join(', ');
    return oneLine ? head + (when ? ` (${when})` : '') : head + (when ? `\n      ${when}` : '');
  }).join(oneLine ? '; ' : '\n');
}
function exportXlsx(docs, name) {
  const rows = rowsFor(docs);
  const expCol = COLS.indexOf('Work experience');
  docs.forEach((d, i) => { rows[i][expCol] = expLinesNumbered(d.cand || {}); });
  const ws = XLSX.utils.aoa_to_sheet([COLS, ...rows]);
  ws['!cols'] = EXPORT_COLS.map((x) => ({ wch: x[1] }));
  ws['!autofilter'] = { ref: ws['!ref'] };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Candidates');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  xlsxWrap(buf).then((out) => save(safeName(name) + '.xlsx', out), () => save(safeName(name) + '.xlsx', new Uint8Array(buf)));
}
// The free SheetJS build writes no cell formatting, so lines inside a cell would show run together.
// Add it to the file: every cell wraps its lines and sits at the top, the header row is bold and stays in view.
async function xlsxWrap(buf) {
  const z = await JSZip.loadAsync(buf);
  let st = await z.file('xl/styles.xml').async('string');
  st = st.replace(/<fonts count="1">(<font>([\s\S]*?)<\/font>)<\/fonts>/, (m, f, inner) => `<fonts count="2">${f}<font><b/>${inner}</font></fonts>`)
    .replace(/<cellXfs count="1">([\s\S]*?)<\/cellXfs>/, (m, x) => `<cellXfs count="3">${x}<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>`);
  z.file('xl/styles.xml', st);
  const name = Object.keys(z.files).find((f) => /^xl\/worksheets\/sheet1\.xml$/.test(f));
  let sh = await z.file(name).async('string');
  sh = sh.replace(/<row r="(\d+)"([^>]*)>([\s\S]*?)<\/row>/g, (m, r, a, cells) => `<row r="${r}"${a}>${cells.replace(/<c r="([A-Z]+\d+)"(?![^>]*\ss=)/g, `<c r="$1" s="${r === '1' ? 2 : 1}"`)}</row>`)
    .replace('<sheetView workbookViewId="0"/>', '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>');
  z.file(name, sh);
  return z.generateAsync({ type: 'uint8array' });
}
function exportCsv(docs, name) {
  const q = (v) => { const s = String(v).replace(/\n/g, '; '); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = rowsFor(docs); const expCol = COLS.indexOf('Work experience');
  docs.forEach((d, i) => { rows[i][expCol] = expLinesNumbered(d.cand || {}, true); });
  save(safeName(name) + '.csv', '﻿' + [COLS, ...rows].map((r) => r.map(q).join(',')).join('\r\n'));
}
function drawProfile(pdf, d, s, dry) {
  const c = d.cand || {}; const L = 50, R = 545, W = R - L; let y = 58;
  const navy = [31, 58, 95], grey = [91, 100, 112], ink = [24, 32, 43];
  const txt = (t, x, size, opts = {}) => { if (!dry) { pdf.setFont('helvetica', opts.bold ? 'bold' : 'normal'); pdf.setFontSize(size * s); pdf.setTextColor(...(opts.color || ink)); pdf.text(t, x, y, opts.align ? { align: opts.align } : undefined); } };
  const wrap = (t, w, size, bold) => { pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size * s); return pdf.splitTextToSize(t || '', w); };
  const section = (t) => { y += 18 * s; txt(t.toUpperCase(), L, 10.5, { bold: true, color: navy }); y += 4 * s; if (!dry) { pdf.setDrawColor(...navy); pdf.setLineWidth(0.8); pdf.line(L, y, R, y); } y += 14 * s; };
  txt(c.name || 'Name not provided', L, 22, { bold: true, color: navy }); y += 18 * s;
  const contact = [c.email, c.phone].filter(Boolean).join('   |   ');
  if (contact) { txt(contact, L, 9.5, { color: grey }); y += 6 * s; }
  section('Personal details');
  const kv = (k1, v1, k2, v2) => {
    const lines = wrap(v1 || '—', k2 ? W * 0.38 : W * 0.84, 9.5);
    txt(k1, L, 8.5, { color: grey });
    lines.forEach((ln, i) => { const yy = y; y += i * 12.5 * s; txt(ln, L + W * 0.16, 9.5); y = yy; });
    if (k2) { txt(k2, L + W * 0.56, 8.5, { color: grey }); txt(v2 || '—', L + W * 0.72, 9.5); }
    y += Math.max(1, lines.length) * 12.5 * s + 3 * s;
  };
  const age = ageOf(c);
  if (c.father) kv("Father's name", c.father);
  kv('Date of birth', fmtDob(c.dob), 'Age', age);
  kv('Address', c.address);
  kv('District', c.district, 'Thana', c.thana);
  kv('Upazila', c.upazila);
  kv('Email', c.email, 'Phone', c.phone);
  if (c.nid) kv('NID number', c.nid);
  const tot = totalExp(c);
  section('Work experience' + (tot ? `  (${tot} in total)` : ''));
  const exps = c.experience || [];
  if (!exps.length) { txt(c.noExperience ? 'No work experience (fresher)' : 'Not provided', L, 9.5, { color: grey }); y += 14 * s; }
  for (const e of exps) {
    const lines = wrap(e.organisation || 'Organisation not provided', W * 0.7, 9.5, true);
    const ln2 = jobLength(e);
    lines.forEach((ln, i) => { txt(ln, L, 9.5, { bold: true }); if (i === 0) txt(period(e), R, 9, { color: grey, align: 'right' }); y += 12.5 * s; });
    if (e.position || ln2) { if (e.position) txt(e.position, L, 9, { color: grey }); if (ln2) txt(ln2, R, 9, { color: grey, align: 'right' }); y += 12.5 * s; }
    y += 4 * s;
  }
  section('Education');
  const edus = c.education || [];
  if (!edus.length) { txt('Not provided', L, 9.5, { color: grey }); y += 14 * s; }
  else {
    const cx = [L, L + W * 0.22, L + W * 0.44, L + W * 0.58, L + W * 0.87], cw = [W * 0.21, W * 0.21, W * 0.13, W * 0.28, W * 0.13];
    ['Degree / exam', 'Major / group', 'Result', 'Board / institute', 'Year'].forEach((h, i) => txt(h, cx[i], 8.5, { color: grey }));
    y += 12 * s;
    for (const e0 of edus) {
      const e = eduOf(e0);
      const cols = [wrap(e.degree || '—', cw[0], 9.5, true), wrap(e.major || '—', cw[1], 9.5), wrap(e.result || '—', cw[2], 9.5), wrap(e.institution || '—', cw[3], 9.5), wrap(period(e) || '—', cw[4], 9.5)];
      const n = Math.max(...cols.map((x) => x.length)); const y0 = y;
      cols.forEach((ls, i) => { ls.forEach((ln, j) => { y = y0 + j * 12.5 * s; txt(ln, cx[i], 9.5, { bold: i === 0 }); }); });
      y = y0 + n * 12.5 * s + 5 * s;
      if (!dry) { pdf.setDrawColor(225, 230, 236); pdf.setLineWidth(0.4); pdf.line(L, y - 9 * s, R, y - 9 * s); }
    }
  }
  if ((c.training || []).length) {
    section('Training');
    for (const e of c.training) {
      const lines = wrap(e.title || 'Training', W * 0.68, 9.5, true);
      const when = [period(e), e.duration].filter(Boolean).join(', ');
      lines.forEach((ln, i) => { txt(ln, L, 9.5, { bold: true }); if (i === 0 && when) txt(when, R, 9, { color: grey, align: 'right' }); y += 12.5 * s; });
      const sub = [e.institute, e.topic].filter(Boolean).join(' — ');
      if (sub) for (const ln of wrap(sub, W * 0.7, 9)) { txt(ln, L, 9, { color: grey }); y += 12 * s; }
      y += 3 * s;
    }
  }
  if ((c.skills || []).length) {
    section('Skills');
    for (const ln of wrap(c.skills.join('   •   '), W, 9.5)) { txt(ln, L, 9.5); y += 12.5 * s; }
  }
  if (!dry) { pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(...grey); pdf.text('Source file: ' + d.fileName.slice(-90), L, 815); pdf.text('Generated ' + fmtDob(new Date().toISOString().slice(0, 10)), R, 815, { align: 'right' }); }
  return y;
}
function exportProfiles(docs, name) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  docs.forEach((d, i) => {
    if (i) pdf.addPage();
    let s = 1;
    while (s > 0.5 && drawProfile(pdf, d, s, true) > 790) s -= 0.05;
    drawProfile(pdf, d, s, false);
  });
  save(safeName(name) + '.pdf', pdf.output('arraybuffer'));
}

// ================================================================ views
let currentView = '';
// A second horizontal scrollbar above every wide table, kept in step with the table's own one at the bottom.
// It sticks to the top of the window while the table is on screen.
function topScrollbars() {
  for (const sc of $$('#view .scroll')) {
    let bar = sc.previousElementSibling;
    if (!bar || !bar.classList.contains('topscroll')) {
      bar = document.createElement('div'); bar.className = 'topscroll'; bar.innerHTML = '<div></div>';
      sc.parentNode.insertBefore(bar, sc);
      let lock = false;
      bar.addEventListener('scroll', () => { if (lock) { lock = false; return; } lock = true; sc.scrollLeft = bar.scrollLeft; });
      sc.addEventListener('scroll', () => { if (lock) { lock = false; return; } lock = true; bar.scrollLeft = sc.scrollLeft; });
    }
    bar.firstElementChild.style.width = sc.scrollWidth + 'px';
    bar.style.width = sc.clientWidth + 'px';
    bar.classList.toggle('hidden', sc.scrollWidth <= sc.clientWidth + 1);
  }
}
let tsT = null;
const topScrollSoon = () => { clearTimeout(tsT); tsT = setTimeout(topScrollbars, 60); };
window.addEventListener('resize', topScrollSoon);
((fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn()))(() => {
  const v = document.getElementById('view');
  if (v) new MutationObserver(topScrollSoon).observe(v, { childList: true, subtree: true });
  // "Back to top" arrow, shown once the page has been scrolled down
  const up = document.createElement('button');
  up.type = 'button'; up.id = 'toTop'; up.title = 'Back to the top'; up.setAttribute('aria-label', 'Back to the top'); up.textContent = '\u2191';
  up.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  document.body.appendChild(up);
  const show = () => up.classList.toggle('show', window.scrollY > 300);
  window.addEventListener('scroll', show, { passive: true }); show();
});
function route() { return (location.hash || '#dashboard').slice(1) || 'dashboard'; }
function render() {
  const v = route(); currentView = v;
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === v || (v.startsWith('batch-') && a.dataset.v === 'dashboard')));
  const n = [...S.cvs.values()].filter((d) => d.cand && questions(d.cand).length).length;
  $('#qcount').textContent = n; $('#qcount').classList.toggle('hidden', !n);
  const main = $('#view');
  main.className = v === 'dashboard' ? '' : 'wide';
  if (v.startsWith('batch-')) return viewBatch(main, v.slice(6));
  if (v.startsWith('cv-')) return viewCv(main, v.slice(3));
  if (v.startsWith('profile-')) return viewProfile(main, v.slice(8));
  if (v === 'review') return viewRecords(main, true);
  if (v === 'records') return viewRecords(main, false);
  if (v === 'history') return viewHistory(main);
  return viewDashboard(main);
}
let rt = null;
function softRender() {
  clearTimeout(rt);
  rt = setTimeout(() => {
    const v = route();
    if (v.startsWith('cv-') && $('#cvForm') && $('#cvForm').dataset.dirty === '1') return;
    if (v.startsWith('cv-') && Q.running) { updateNow(); return; }
    if (v === 'dashboard') { dashRefresh(); return; }
    if (v === 'records' || v === 'review') { recordsRefresh(); return; }
    render();
  }, 250);
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

function batchStats(id) {
  const docs = sortedCvs(id); const b = S.batches.get(id) || {};
  const queued = Q.items.filter((x) => x.batchId === id).length + (Q.current && Q.current.batchId === id && !S.cvs.has(Q.current.id) ? 1 : 0);
  const st = (k) => docs.filter((d) => d.status === k).length;
  return { total: Math.max(b.total || 0, docs.length + queued), done: docs.length, queued, full: st('fully_completed'), partial: st('partially_completed'), difficult: st('difficult_to_read') };
}
function updateNow() {
  const el = $('#now'); if (!el) return;
  if (Q.current) {
    const left = Q.items.length + 1;
    el.innerHTML = `<div class="file"><span class="spin"></span>${esc(Q.current.name)}</div><div class="small muted">${esc(Q.stage)} · ${Math.round((Date.now() - Q.started) / 1000)}s</div><div class="small muted">${left} file(s) left, including this one. Keep this page open until it finishes. If it closes or gets stuck, reload it and press “Continue reading” on the dashboard.</div>`;
  } else el.innerHTML = '<p class="muted" style="margin:0">Nothing is being read right now.</p>';
  const ab = $('#active'); if (!ab) return;
  const ids = [...S.batches.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).map((b) => b.id);
  ab.innerHTML = ids.map((id) => {
    const b = S.batches.get(id), s = batchStats(id), pct = s.total ? Math.round(s.done / s.total * 100) : 0;
    return `<div style="margin:10px 0"><div class="head" style="margin:0"><a href="#batch-${esc(id)}">${esc(b.name)}</a><span class="small">${s.done} of ${s.total} done (${pct}%)</span></div><div class="bar"><span style="width:${pct}%"></span></div><div class="small muted">${s.full} fully · ${s.partial} partly · ${s.difficult} difficult to read</div></div>`;
  }).join('');
}
setInterval(() => { if (Q.current) updateNow(); }, 1000);

function viewDashboard(main) {
  main.innerHTML = `
  <div class="grid2">
    <section class="card">
      <h2>Upload CVs</h2>
      <label class="small muted" for="bname">Batch name</label>
      <input id="bname" value="${esc('Batch ' + nowStr())}">
      <div class="drop" id="drop">
        <p style="margin:0 0 4px"><b>Drop files here</b> or</p>
        <label class="btn" for="fin">Choose files</label><input id="fin" type="file" multiple class="hidden" accept=".pdf,.jpg,.jpeg,.png,.bmp,.webp,.gif,.jfif,.docx,.txt,.zip">
        <p class="small muted" style="margin:10px 0 0">One file, many files or zip folders. PDF (text or scanned), JPG, PNG, WEBP, Word (.docx). Files are read on this computer.</p>
        <ul class="chosen" id="chosen"></ul>
      </div>
      <button class="primary" id="go" disabled>Start reading</button>
      <p class="small" id="umsg"></p>
    </section>
    <section class="card">
      <h2>Now processing</h2>
      <div class="now" id="now"></div>
      <div id="active"></div>
      <div class="stats" id="stats"></div>
    </section>
  </div>
  <section class="card"><h2>Recent batches</h2><div id="blist"></div></section>`;
  let files = [];
  const show = () => { $('#chosen').innerHTML = files.map((f) => `<li>${esc(f.name)} (${(f.size / 1048576).toFixed(2)} MB)</li>`).join(''); $('#go').disabled = !files.length; };
  $('#fin').onchange = (e) => { files = files.concat([...e.target.files]); e.target.value = ''; show(); };
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { files = files.concat([...e.dataTransfer.files]); show(); });
  $('#go').onclick = async () => {
    $('#go').disabled = true; $('#umsg').textContent = 'Opening files…';
    const r = await addFiles(files, $('#bname').value);
    files = []; show();
    if (!r.added) $('#umsg').textContent = 'No CV files found. Use PDF, JPG, PNG, WEBP, DOCX or TXT, or a zip with them.' + (r.skipped.length ? ' Skipped: ' + r.skipped.join(', ') : '');
    else { $('#umsg').textContent = `Reading ${r.added} file(s).` + (r.skipped.length ? ' Skipped (not a CV file type): ' + r.skipped.join(', ') : ''); $('#bname').value = 'Batch ' + nowStr(); }
    dashRefresh();
  };
  dashRefresh();
}
function dashRefresh() {
  if (!$('#blist')) return render();
  updateNow();
  const all = [...S.cvs.values()];
  const c = (k) => all.filter((d) => d.status === k).length;
  const nq = all.filter((d) => d.cand && questions(d.cand).length).length;
  $('#stats').innerHTML = `<a class="stat" href="#history"><b>${c('fully_completed')}</b><span>Fully completed</span></a><a class="stat" href="#history"><b>${c('partially_completed')}</b><span>Partially completed</span></a><a class="stat" href="#history"><b>${c('difficult_to_read')}</b><span>Difficult to read</span></a><a class="stat attn" href="#review"><b>${nq}</b><span>Waiting for your answers</span></a>`;
  const bs = [...S.batches.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rb = S.ready ? [...S.batches.keys()].map(resumeBox).join('') : '';
  $('#blist').innerHTML = rb + (!S.ready ? '<p class="muted">Loading saved batches…</p>' : bs.length ? `<div class="scroll" style="border:0"><table class="stack"><thead><tr><th>Batch</th><th>Uploaded</th><th>Progress</th><th>Fully</th><th>Partly</th><th>Difficult</th></tr></thead><tbody>${bs.slice(0, 15).map((b) => { const s = batchStats(b.id); return `<tr><td><a href="#batch-${esc(b.id)}">${esc(b.name)}</a></td><td class="nowrap">${esc(b.createdAt)}</td><td>${s.done} / ${s.total}</td><td>${s.full}</td><td>${s.partial}</td><td>${s.difficult}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">No batches yet. Upload some CVs to begin.</p>');
}

function viewBatch(main, id) {
  const b = S.batches.get(id);
  if (!b) { main.innerHTML = S.ready ? '<p>This batch was not found. <a href="#dashboard">Back to the dashboard</a></p>' : '<p class="muted">Loading…</p>'; return; }
  const docs = sortedCvs(id); const s = batchStats(id);
  const pending = Q.items.filter((x) => x.batchId === id).concat(Q.current && Q.current.batchId === id && !S.cvs.has(Q.current.id) ? [Q.current] : []);
  main.innerHTML = `
  <div class="head"><div><h1>${esc(b.name)}</h1><p class="muted" style="margin:0">${s.total} file(s) · uploaded ${esc(b.createdAt)}</p></div>
  <div class="actions"><button id="xX">Download Excel</button><button id="xC">Download CSV</button><button id="xP">All profiles (PDF)</button><button class="danger" id="xD">Delete batch</button></div></div>
  ${resumeBox(id)}
  <div class="scroll"><table class="stack"><thead><tr><th>#</th><th>Name</th><th>Father's name</th><th>Email</th><th>Phone</th><th>NID</th><th>Address</th><th>District</th><th>Thana</th><th>Upazila</th><th>DOB / age</th><th>Work experience</th><th>Education</th><th>Training</th><th>Skills</th><th>Status</th><th>Questions</th><th>File</th></tr></thead><tbody>
  ${(S.navList = docs.map((x) => x.id), '')}${docs.map((d, i) => { const c = d.cand || {}; const nq = questions(c).length; return `<tr><td>${i + 1}</td><td class="nm"><a href="#cv-${esc(d.id)}">${esc(c.name || '(no name)')}</a></td><td>${esc(c.father)}</td><td>${esc(c.email)}</td><td class="nowrap">${esc(c.phone)}</td><td class="nowrap">${esc(c.nid)}</td><td class="addr">${esc(c.address)}</td><td>${esc(c.district)}</td><td>${esc(c.thana)}</td><td>${esc(c.upazila)}</td><td class="nowrap">${esc(fmtDob(c.dob))}${ageOf(c) ? `<br><span class="muted">${esc(ageOf(c))}</span>` : ''}</td><td class="list">${totalExp(c) ? `<div><b>Total: ${esc(totalExp(c))}</b></div>` : ''}${expLines(c).map((l) => `<div>${esc(l)}</div>`).join('')}</td><td class="list">${eduLines(c).map((l) => `<div>${esc(l)}</div>`).join('')}</td><td class="list small">${trainingLines(c).map((l) => `<div>${esc(l)}</div>`).join('')}</td><td class="list small">${(c.skills || []).map((l) => `<div>${esc(l)}</div>`).join('')}</td><td>${badge(d.status)}</td><td>${nq ? `<a class="badge b-q" href="#cv-${esc(d.id)}">${nq} to answer</a>` : ''}</td><td class="small">${esc(d.fileName)}<br><span class="muted">${esc(methodLabel(d))}</span></td></tr>`; }).join('')}
  ${pending.map((p) => `<tr><td></td><td colspan="14" class="muted">${Q.current === p ? 'Reading now…' : 'Waiting in queue…'}</td><td><span class="badge b-wait">${Q.current === p ? 'Reading' : 'Waiting'}</span></td><td></td><td class="small">${esc(p.name)}</td></tr>`).join('')}
  </tbody></table></div>`;
  $('#xX').onclick = () => exportXlsx(docs, b.name);
  $('#xC').onclick = () => exportCsv(docs, b.name);
  $('#xP').onclick = () => exportProfiles(docs, b.name + '_profiles');
  $('#xD').onclick = async () => { if (await confirmBox('Delete this batch and all its records? This cannot be undone.', 'Delete')) { await deleteBatch(id); location.hash = '#dashboard'; toast('Batch deleted.'); } };
}

const RF = { q: '', batch: '', status: '', missing: [], mode: 'any' };
function filteredDocs(pendingOnly) {
  const q = RF.q.trim().toLowerCase();
  return sortedCvs().filter((d) => {
    const c = d.cand || {}; const miss = missingFields(c);
    if (pendingOnly && !questions(c).length) return false;
    if (RF.batch && d.batchId !== RF.batch) return false;
    if (RF.status && d.status !== RF.status) return false;
    if (RF.missing.length) { const hits = RF.missing.filter((m) => miss.includes(m)); if (RF.mode === 'all' ? hits.length !== RF.missing.length : !hits.length) return false; }
    if (q && ![c.name, c.email, c.phone, c.address, d.fileName].join(' ').toLowerCase().includes(q)) return false;
    return true;
  }).reverse();
}
function viewRecords(main, pendingOnly) {
  const bs = [...S.batches.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  main.innerHTML = `<h1>${pendingOnly ? 'Needs review' : 'Records'}</h1>
  <p class="muted">${pendingOnly ? 'CVs where the app was unsure and needs your answer. Open one, check the yellow fields against the original, and save.' : 'Every candidate record. Tick missing fields to find records that need someone to type details in.'}</p>
  <div class="filters">
    <div class="row"><input type="search" id="fq" placeholder="Search name, email, phone, address or file" value="${esc(RF.q)}">
      <select id="fb"><option value="">All batches</option>${bs.map((b) => `<option value="${esc(b.id)}" ${RF.batch === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      <select id="fs"><option value="">All statuses</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${RF.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="row"><span class="small muted">Missing:</span>${Object.entries(FIELDS).map(([k, v]) => `<label class="chk"><input type="checkbox" class="fm" value="${k}" ${RF.missing.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}
      <select id="fmode"><option value="any" ${RF.mode !== 'all' ? 'selected' : ''}>any ticked field</option><option value="all" ${RF.mode === 'all' ? 'selected' : ''}>all ticked fields</option></select></div>
  </div>
  <div class="head"><p class="small muted" id="rcount" style="margin:0"></p><div class="actions"><button id="rX">Download Excel</button><button id="rC">Download CSV</button><button id="rP">Profiles (PDF)</button></div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Missing</th><th>Questions</th><th>Status</th><th>Batch</th><th>File</th></tr></thead><tbody id="rbody"></tbody></table></div>`;
  const upd = () => { RF.q = $('#fq').value; RF.batch = $('#fb').value; RF.status = $('#fs').value; RF.missing = $$('.fm').filter((x) => x.checked).map((x) => x.value); RF.mode = $('#fmode').value; recordsRefresh(); };
  $('#fq').oninput = upd; ['#fb', '#fs', '#fmode'].forEach((s) => { $(s).onchange = upd; }); $$('.fm').forEach((x) => { x.onchange = upd; });
  $('#rX').onclick = () => exportXlsx(filteredDocs(pendingOnly), 'filtered_records');
  $('#rC').onclick = () => exportCsv(filteredDocs(pendingOnly), 'filtered_records');
  $('#rP').onclick = () => exportProfiles(filteredDocs(pendingOnly), 'filtered_profiles');
  recordsRefresh();
}
function recordsRefresh() {
  if (!$('#rbody')) return render();
  const pendingOnly = route() === 'review';
  const docs = filteredDocs(pendingOnly);
  S.navList = docs.map((d) => d.id);
  const n = [...S.cvs.values()].filter((d) => d.cand && questions(d.cand).length).length;
  $('#qcount').textContent = n; $('#qcount').classList.toggle('hidden', !n);
  $('#rcount').textContent = S.ready ? `${docs.length} record(s)` : 'Loading saved records…';
  $('#rbody').innerHTML = docs.map((d) => { const c = d.cand || {}; const nq = questions(c).length; return `<tr><td class="nm"><a href="#cv-${esc(d.id)}">${esc(c.name || '(no name)')}</a></td><td>${esc(c.email)}</td><td class="nowrap">${esc(c.phone)}</td><td>${missingFields(c).map((m) => `<span class="tag">${FIELDS[m]}</span>`).join('')}</td><td>${nq ? `<a class="badge b-q" href="#cv-${esc(d.id)}">${nq} to answer</a>` : ''}</td><td>${badge(d.status)}</td><td class="small">${esc((S.batches.get(d.batchId) || {}).name || '')}</td><td class="small">${esc(d.fileName)}</td></tr>`; }).join('') || `<tr><td colspan="8" class="muted">${pendingOnly ? 'Nothing is waiting for you.' : 'No records match.'}</td></tr>`;
}

const HF = { q: '', status: '' };
function viewHistory(main) {
  main.innerHTML = `<h1>History</h1><p class="muted">Every file that has been read, newest first.</p>
  <div class="filters"><div class="row"><input type="search" id="hq" placeholder="Search file, name, email or phone" value="${esc(HF.q)}">
  <select id="hs"><option value="">All statuses</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${HF.status === k ? 'selected' : ''}>${v}</option>`).join('')}<option value="waiting" ${HF.status === 'waiting' ? 'selected' : ''}>Waiting / reading</option></select></div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>File</th><th>Candidate</th><th>Batch</th><th>Processed</th><th>Read by</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody id="hbody"></tbody></table></div>`;
  const draw = () => {
    HF.q = $('#hq').value; HF.status = $('#hs').value; const q = HF.q.toLowerCase();
    const waiting = (Q.current && !S.cvs.has(Q.current.id) ? [Q.current] : []).concat(Q.items);
    let rows = '';
    if (!HF.status || HF.status === 'waiting') rows += waiting.filter((w) => !q || w.name.toLowerCase().includes(q)).map((w) => `<tr><td>${esc(w.name)}</td><td></td><td class="small">${esc((S.batches.get(w.batchId) || {}).name || '')}</td><td></td><td></td><td><span class="badge b-wait">${w === Q.current ? 'Reading' : 'Waiting'}</span></td><td></td><td></td></tr>`).join('');
    if (HF.status !== 'waiting') rows += sortedCvs().reverse().filter((d) => (!HF.status || d.status === HF.status) && (!q || [d.fileName, d.cand && d.cand.name, d.cand && d.cand.email, d.cand && d.cand.phone].join(' ').toLowerCase().includes(q))).map((d) => `<tr><td>${esc(d.fileName)}</td><td><a href="#cv-${esc(d.id)}">${esc((d.cand && d.cand.name) || '(no name)')}</a></td><td class="small"><a href="#batch-${esc(d.batchId)}">${esc((S.batches.get(d.batchId) || {}).name || '')}</a></td><td class="small nowrap">${esc(d.processedAt)}</td><td class="small nowrap">${esc(methodLabel(d))}</td><td>${badge(d.status)}</td><td class="small muted">${esc(d.error || '')}</td><td>${canReread(d) ? `<button class="tiny" data-rr="${esc(d.id)}">Read again</button>` : ''}</td></tr>`).join('');
    $('#hbody').innerHTML = rows || '<tr><td colspan="8" class="muted">No files found.</td></tr>';
    $$('[data-rr]').forEach((b) => { b.onclick = () => reread(b.dataset.rr); });
  };
  $('#hq').oninput = draw; $('#hs').onchange = draw; draw();
}
const canReread = (d) => S.blobs.has(d.id) || !!d.assetId;
async function reread(id) {
  const d = S.cvs.get(id); if (!d) return;
  if (!(await confirmBox('Read this file again? Any changes you made to its record will be replaced.', 'Read again'))) return;
  let blob = S.blobs.get(id);
  if (!blob && d.assetId) { try { blob = await assetBlob(d.assetId); } catch (_) {} }
  if (!blob) { toast('The original file is not available any more.'); return; }
  Q.items.push({ id, batchId: d.batchId, blob, name: d.fileName, size: d.size, seq: d.seq, existing: d, assetId: d.assetId });
  S.cvs.delete(id); toast('Queued to be read again.'); runQueue(); render();
}

function previewHtml(d) {
  const ext = extOf(d.fileName);
  let url = null;
  if (S.blobs.has(d.id)) { url = S._urls = S._urls || new Map(); if (!url.has(d.id)) url.set(d.id, URL.createObjectURL(S.blobs.get(d.id))); url = url.get(d.id); }
  else if (d.assetId && LOCAL) { const kind = ext === 'pdf' ? 'pdf' : IMG_EXT.includes(ext) ? 'img' : ''; if (kind) return `<div class="imgwrap" data-localasset="${esc(d.assetId)}" data-kind="${kind}"><p class="muted" style="padding:10px">Loading preview…</p></div>`; }
  else if (d.assetId) url = '/_blob/' + encodeURIComponent(d.assetId);
  if (!url) return '<p class="muted">The original file is not stored here. Word files are not kept; for others, it was read on another visit without storage.</p>';
  // Draw PDF pages ourselves: some browsers (Microsoft Edge) refuse to show their own PDF viewer inside the page.
  if (ext === 'pdf') return `<div class="imgwrap pdfpages" data-pdfsrc="${esc(url)}"><p class="muted" style="padding:10px">Loading preview…</p></div>`;
  if (IMG_EXT.includes(ext)) return `<div class="imgwrap"><img src="${esc(url)}" alt="Original CV"></div>`;
  return '<p class="muted">Preview is not available for this file type.</p>';
}
async function mountPdfPreviews(root) {
  for (const el of root.querySelectorAll('[data-localasset]')) {
    try {
      const blob = await assetBlob(el.dataset.localasset);
      if (!blob) { el.innerHTML = '<p class="muted" style="padding:10px">The original file is not stored here.</p>'; continue; }
      const url = URL.createObjectURL(blob);
      if (el.dataset.kind === 'img') { el.innerHTML = ''; const im = document.createElement('img'); im.src = url; im.alt = 'Original CV'; el.appendChild(im); }
      else { el.classList.add('pdfpages'); el.dataset.pdfsrc = url; S.localPdf = S.localPdf || new Map(); S.localPdf.set(url, blob); }
    } catch (_) {}
  }
  for (const el of root.querySelectorAll('[data-pdfsrc]')) {
    try {
      const lb = S.localPdf && S.localPdf.get(el.dataset.pdfsrc);
      const buf = lb ? await lb.arrayBuffer() : await (await fetch(el.dataset.pdfsrc)).arrayBuffer();
      const pdf = await pdfLib().getDocument({ data: buf, isEvalSupported: false }).promise;
      el.textContent = '';
      const width = Math.max(300, el.clientWidth - 2) * Math.min(2, window.devicePixelRatio || 1);
      for (let n = 1; n <= Math.min(pdf.numPages, 10); n++) {
        if (!el.isConnected) return;
        const page = await pdf.getPage(n);
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: width / vp0.width });
        const wrapEl = document.createElement('div'); wrapEl.className = 'pdfpage';
        const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        c.style.cssText = 'width:100%;display:block;border-bottom:1px solid #ddd';
        wrapEl.appendChild(c); el.appendChild(wrapEl);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        // Invisible text on top of the picture, so text can be selected and copied (text PDFs only).
        try {
          const cssScale = c.clientWidth / vp0.width;
          const tl = document.createElement('div'); tl.className = 'textLayer';
          tl.style.setProperty('--scale-factor', cssScale);
          wrapEl.appendChild(tl);
          const task = pdfLib().renderTextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: page.getViewport({ scale: cssScale }) });
          await task.promise;
        } catch (_) {}
      }
      if (pdf.numPages > 10) el.insertAdjacentHTML('beforeend', `<p class="muted" style="padding:10px">Showing the first 10 of ${pdf.numPages} pages.</p>`);
    } catch (_) { el.innerHTML = '<p class="muted" style="padding:10px">The preview could not be shown for this PDF.</p>'; }
  }
}
function viewCv(main, id) {
  const d = S.cvs.get(id);
  if (!d) { main.innerHTML = S.ready ? '<p>This record was not found. <a href="#records">Back to records</a></p>' : '<p class="muted">Loading…</p>'; return; }
  const c = JSON.parse(JSON.stringify(d.cand || {}));
  c.experience = c.experience || []; c.education = c.education || []; c.training = c.training || [];
  // Previous / next: the list the record was opened from (batch, records, review), else its batch.
  const navList = (S.navList && S.navList.includes(id)) ? S.navList.filter((x) => S.cvs.has(x)) : sortedCvs(d.batchId).map((x) => x.id);
  const pos = navList.indexOf(id), prevId = pos > 0 ? navList[pos - 1] : null, nextId = pos >= 0 && pos < navList.length - 1 ? navList[pos + 1] : null;
  const qs = new Map(questions(c).map(([w, f, it]) => [w + ':' + f, it]));
  const miss = missingFields(c);
  const ask = (w, f, target) => { const it = qs.get(w + ':' + f); if (!it) return ''; return `<div class="ask"><i>?</i><div><div>${esc(it.reason)}</div>${it.suggestion ? `<div style="margin-top:4px">Suggested: <b>${esc(f === 'dob' ? fmtDob(it.suggestion) : it.suggestion)}</b> <button type="button" class="tiny" data-fill="${esc(target)}" data-val="${esc(it.suggestion)}">Use this</button></div>` : ''}</div></div>`; };
  const fld = (key, label, type, val = c[key], attrs = '') => `<div class="field ${qs.has('top:' + key) ? 'q' : ''} ${miss.includes(key) && !qs.has('top:' + key) ? 'miss' : ''}"><label for="f_${key}">${label}</label>${type === 'ta' ? `<textarea id="f_${key}" rows="2">${esc(val)}</textarea>` : `<input id="f_${key}" type="${type}" value="${esc(val)}" ${attrs}>`}${ask('top', key, 'f_' + key)}</div>`;
  const expRow = (e, i) => { const w = 'experience' + i; return `<div class="rowcard" data-exp><div class="g4"><div class="field ${qs.has(w + ':organisation') ? 'q' : ''}"><label>Organisation</label><input id="e${i}o" data-k="organisation" value="${esc(e.organisation)}">${ask(w, 'organisation', 'e' + i + 'o')}</div><div class="field"><label>Position</label><input data-k="position" value="${esc(e.position)}"></div><div class="field ${qs.has(w + ':timeline') ? 'q' : ''}"><label>From</label><input data-k="start" value="${esc(e.start)}" placeholder="e.g. Jan 2019"></div><div class="field ${qs.has(w + ':timeline') ? 'q' : ''}"><label>To</label><input data-k="end" value="${esc(e.end)}" placeholder="e.g. Present">${ask(w, 'timeline', '')}</div></div>${jobLength(e) ? `<div class="muted small">Length: ${esc(jobLength(e))}</div>` : ''}<label class="chk small"><input type="checkbox" data-del> Remove this row</label></div>`; };
  const eduRow = (e0, i) => { const e = eduOf(e0); const w = 'education' + i; return `<div class="rowcard" data-edu><div class="g6"><div class="field ${qs.has(w + ':degree') ? 'q' : ''}"><label>Degree / exam</label><input id="d${i}d" data-k="degree" value="${esc(e.degree)}">${ask(w, 'degree', 'd' + i + 'd')}</div><div class="field"><label>Major / group</label><input data-k="major" value="${esc(e.major)}" placeholder="if any"></div><div class="field"><label>CGPA / GPA</label><input data-k="result" value="${esc(e.result)}"></div><div class="field ${qs.has(w + ':institution') ? 'q' : ''}"><label>Board / institute</label><input id="d${i}i" data-k="institution" value="${esc(e.institution)}">${ask(w, 'institution', 'd' + i + 'i')}</div><div class="field"><label>From</label><input data-k="start" value="${esc(e.start)}"></div><div class="field ${qs.has(w + ':year') ? 'q' : ''}"><label>To / passing year</label><input id="d${i}y" data-k="end" value="${esc(e.end)}">${ask(w, 'year', 'd' + i + 'y')}</div></div><label class="chk small"><input type="checkbox" data-del> Remove this row</label></div>`; };
  const trnRow = (e, i) => { const w = 'training' + i; return `<div class="rowcard" data-trn><div class="g3"><div class="field ${qs.has(w + ':title') ? 'q' : ''}"><label>Training name</label><input id="t${i}t" data-k="title" value="${esc(e.title)}">${ask(w, 'title', 't' + i + 't')}</div><div class="field"><label>Institute</label><input data-k="institute" value="${esc(e.institute)}"></div><div class="field"><label>What it was about</label><input data-k="topic" value="${esc(e.topic)}"></div></div><div class="g3"><div class="field"><label>From / year</label><input data-k="start" value="${esc(e.start)}"></div><div class="field"><label>To</label><input data-k="end" value="${esc(e.end)}"></div><div class="field"><label>Duration</label><input data-k="duration" value="${esc(e.duration)}" placeholder="e.g. 7 days"></div></div><label class="chk small"><input type="checkbox" data-del> Remove this row</label></div>`; };
  const sec = (k) => { const it = qs.get('top:' + k); return it ? `<div class="ask" style="margin-bottom:8px"><i>?</i><div>${esc(it.reason)}<pre class="raw">${esc(it.suggestion)}</pre></div></div>` : ''; };
  const b = S.batches.get(d.batchId) || {};
  main.innerHTML = `
  <div class="head"><div><h1>${esc(c.name || '(no name yet)')}</h1><p class="muted" style="margin:0">${badge(d.status)} · Batch <a href="#batch-${esc(d.batchId)}">${esc(b.name || '')}</a> · ${esc(d.fileName)} · read by ${esc(methodLabel(d))}</p></div>
  <div class="actions"><span class="navbtns"><button type="button" id="navPrev" ${prevId ? '' : 'disabled'} title="Previous CV (Alt+Left)">&larr; Previous</button><span class="muted small">${pos + 1} of ${navList.length}</span><button type="button" id="navNext" ${nextId ? '' : 'disabled'} title="Next CV (Alt+Right)">Next &rarr;</button></span><a class="btn" href="#profile-${esc(id)}">View profile</a><button id="pPdf">Download profile PDF</button></div></div>
  ${qs.size ? `<div class="banner q">This record has <b>${qs.size}</b> question(s) for you, shown in yellow. Check them against the original, then press Save. Anything left blank is recorded as missing.</div>` : ''}
  <div id="aiBox"></div>
  ${(c.notes || []).map((n) => `<div class="banner">${esc(n)}</div>`).join('')}${d.error ? `<div class="banner">Could not read the file: ${esc(d.error)}</div>` : ''}
  <div class="split">
  <form class="card" id="cvForm" data-dirty="0">
    <h2>Candidate details <button type="button" class="tiny aisec" data-sec="personal" title="The AI reads only the personal details part of the CV and fills in the boxes below. Nothing is saved until you press Save.">AI: read personal details</button></h2>
    ${fld('name', 'Full name', 'text')}${fld('father', "Father's name", 'text')}${fld('email', 'Email', 'text')}${fld('phone', 'Phone', 'text')}${fld('nid', 'NID number', 'text')}${fld('address', 'Address', 'ta')}${fld('district', 'District (permanent address)', 'text')}${fld('thana', 'Thana (permanent address)', 'text')}${fld('upazila', 'Upazila (permanent address)', 'text')}${fld('dob', 'Date of birth (DD/MM/YYYY)', 'text', isoToDmy(c.dob), 'placeholder="DD/MM/YYYY" inputmode="numeric"')}${fld('age', 'Age', 'text', ageOf(c), c.dob ? 'readonly title="Worked out from the date of birth"' : 'placeholder="Only if there is no date of birth"')}
    <div class="field"><label for="f_skills">Skills (one per line)</label><textarea id="f_skills" rows="${Math.min(10, Math.max(3, (c.skills || []).length + 1))}">${esc((c.skills || []).join('\n'))}</textarea></div>
    <div class="field"><label for="f_remark">Remark <span class="muted small">(your own note; goes into the Excel)</span></label><textarea id="f_remark" rows="2">${esc(c.remark || '')}</textarea></div>
    <h3>Work experience <button type="button" class="tiny aisec" data-sec="experience" title="The AI reads only the work experience part of the CV and fills in the boxes below. Nothing is saved until you press Save.">AI: read work experience</button> <span id="expTot" class="muted small" style="text-transform:none;letter-spacing:0">${esc(totalExpLine(c))}</span></h3>${sec('experience')}
    <label class="chk"><input type="checkbox" id="noexp" ${c.noExperience ? 'checked' : ''}> No work experience (fresher)</label>
    <div id="exps">${c.experience.map(expRow).join('')}</div><button type="button" class="tiny" id="addE">+ Add job</button>
    <h3>Education <button type="button" class="tiny aisec" data-sec="education" title="The AI reads only the education part of the CV and fills in the boxes below. Nothing is saved until you press Save.">AI: read education</button></h3>${sec('education')}
    <div id="edus">${c.education.map(eduRow).join('')}</div><button type="button" class="tiny" id="addD">+ Add qualification</button>
    <h3>Training <button type="button" class="tiny aisec" data-sec="training" title="The AI reads only the training part of the CV and fills in the boxes below. Nothing is saved until you press Save.">AI: read training</button></h3>${sec('training')}
    <div id="trns">${c.training.map(trnRow).join('')}</div><button type="button" class="tiny" id="addT">+ Add training</button>
    <div class="savebar"><button class="primary" type="submit" data-next="0">Save</button>${nextId ? '<button type="submit" data-next="2">Save and go to next CV</button>' : ''}<button type="submit" data-next="1">Save and go to next record needing review</button></div>
  </form>
  <aside class="card preview"><h2>Original file</h2>${previewHtml(d)}
    <details ${d.method && d.method !== 'text' ? 'open' : ''}><summary>Text the app read from this file${d.method && d.method !== 'text' ? ' (scans can\'t be selected above: copy from here)' : ''}</summary><pre class="raw" style="user-select:text">${esc(d.rawText || '(none)')}</pre></details>
    ${canReread(d) ? '<button class="tiny" id="rr">Read file again</button>' : ''}</aside>
  </div>`;
  const form = $('#cvForm');
  form.addEventListener('input', () => { form.dataset.dirty = '1'; });
  $$('[data-fill]').forEach((bt) => { bt.onclick = () => { const el = document.getElementById(bt.dataset.fill); if (!el) return; el.value = el.id === 'f_dob' ? isoToDmy(bt.dataset.val) : bt.dataset.val; if (el.id === 'f_dob') el.dispatchEvent(new Event('input', { bubbles: true })); el.closest('.field').classList.add('answered'); form.dataset.dirty = '1'; el.focus(); }; });
  // Editing the address re-reads the district and thana/upazila of the permanent address. A box the user typed in
  // themselves is never overwritten; a near match is only offered as a suggestion.
  const placeEls = { district: $('#f_district'), thana: $('#f_thana'), upazila: $('#f_upazila') };
  for (const el of Object.values(placeEls)) el.addEventListener('input', () => { el.dataset.manual = el.value.trim() ? '1' : ''; });
  $('#f_address').addEventListener('input', () => {
    const v = $('#f_address').value;
    const m = v.match(/Permanent(?:\s+address)?\s*[:;\-]\s*([\s\S]*)$/i);
    const src = m ? m[1] : (/^\s*Present(?:\s+address)?\s*[:;\-]/i.test(v) ? '' : v);
    const found = window.CVPlaces ? CVPlaces.findPlace(src) : { district: {}, upazila: {} };
    for (const [k, el] of Object.entries(placeEls)) {
      const f = found[k] || {};
      const box = el.closest('.field');
      $$('.autoplace', box).forEach((x) => x.remove());
      if (el.dataset.manual === '1') continue;
      if (f.value || f.suggestion) { el.value = f.value || f.suggestion; el.dataset.auto = '1'; box.classList.remove('miss'); box.insertAdjacentHTML('beforeend', '<div class="muted small autoplace">Filled in from the address.</div>'); }
      else {
        if (el.dataset.auto === '1') { el.value = ''; el.dataset.auto = ''; }
        if (f.suggestion) {
          box.insertAdjacentHTML('beforeend', `<div class="ask autoplace"><i>?</i><div>${esc(f.reason)} Suggested: <b>${esc(f.suggestion)}</b> <button type="button" class="tiny">Use this</button></div></div>`);
          $('.autoplace button', box).onclick = () => { el.value = f.suggestion; el.dataset.manual = '1'; $$('.autoplace', box).forEach((x) => x.remove()); form.dataset.dirty = '1'; };
        }
      }
    }
  });
  const dobEl = $('#f_dob'), ageEl = $('#f_age');
  dobEl.addEventListener('input', () => {
    const iso = parseDobInput(dobEl.value);
    dobEl.setCustomValidity(iso === null ? 'Use DD/MM/YYYY, for example 01/07/1993' : '');
    if (iso) { ageEl.value = ageOf({ dob: iso }); ageEl.readOnly = true; } else if (ageEl.readOnly) { ageEl.value = ''; ageEl.readOnly = false; }
  });
  $('#addE').onclick = () => { $('#exps').insertAdjacentHTML('beforeend', expRow({}, 'n' + uid())); };
  const updTot = () => { const jobs = $$('[data-exp]', $('#exps')).filter((r) => !$('[data-del]', r).checked).map((r) => { const o = {}; $$('[data-k]', r).forEach((i) => { o[i.dataset.k] = i.value.trim(); }); return o; }); $('#expTot').textContent = totalExpLine({ experience: jobs }); };
  $('#exps').addEventListener('input', updTot); $('#exps').addEventListener('change', updTot);
  $('#addD').onclick = () => { $('#edus').insertAdjacentHTML('beforeend', eduRow({}, 'n' + uid())); };
  $('#addT').onclick = () => { $('#trns').insertAdjacentHTML('beforeend', trnRow({}, 'n' + uid())); };
  const go = async (to) => { if (!to) return; if (form.dataset.dirty === '1' && !(await confirmBox('You have unsaved changes on this record. Leave without saving?', 'Leave'))) return; form.dataset.dirty = '0'; location.hash = '#cv-' + to; };
  $('#navPrev').onclick = () => go(prevId); $('#navNext').onclick = () => go(nextId);
  S.navKeys = (e) => { if (!e.altKey || !route().startsWith('cv-')) return; if (e.key === 'ArrowLeft' && prevId) { e.preventDefault(); go(prevId); } if (e.key === 'ArrowRight' && nextId) { e.preventDefault(); go(nextId); } };
  $('#pPdf').onclick = () => exportProfiles([d], (c.name || 'candidate') + '_profile');
  if ($('#rr')) $('#rr').onclick = () => reread(id);
  mountPdfPreviews(main);
  mountAiCheck(d, c, qs, miss, form, { expRow, eduRow, trnRow });
  let next = '0';
  $$('[data-next]').forEach((bt) => { bt.onclick = () => { next = bt.dataset.next; }; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const nc = { ...c, review: {}, edited: true };
    for (const k of ['name', 'father', 'email', 'phone', 'address', 'age', 'nid', 'district', 'thana', 'upazila']) nc[k] = $('#f_' + k).value.trim();
    const iso = parseDobInput($('#f_dob').value);
    if (iso === null) { toast('The date of birth is not a real date. Use DD/MM/YYYY, for example 01/07/1993.'); $('#f_dob').focus(); return; }
    nc.dob = iso; if (iso) nc.age = '';
    nc.skills = $('#f_skills').value.split('\n').map((x) => x.trim()).filter(Boolean);
    nc.remark = $('#f_remark').value.trim();
    nc.noExperience = $('#noexp').checked;
    const rows = (sel) => $$(sel).filter((r) => !$('[data-del]', r).checked).map((r) => { const o = {}; $$('[data-k]', r).forEach((i) => { o[i.dataset.k] = i.value.trim(); }); return o; }).filter((o) => Object.values(o).some(Boolean)).map((o) => ({ ...o, review: {} }));
    nc.experience = rows('[data-exp]'); nc.education = rows('[data-edu]'); nc.training = rows('[data-trn]');
    const nd = { ...d, cand: nc };
    form.dataset.dirty = '0';
    await putCv(nd);
    toast('Saved.');
    if (next === '2' && nextId) { location.hash = '#cv-' + nextId; return; }
    if (next === '1') { const other = sortedCvs().find((x) => x.id !== id && x.cand && questions(x.cand).length); if (other) { location.hash = '#cv-' + other.id; return; } toast('No more records waiting for review.'); }
    render();
  };
}
// ---------------------------------------------------------------- optional AI check (record page)
// Only the fields the rules flagged as unsure or left empty are sent to the AI, one short question each,
// with just the lines of the CV around that field. Answers are offered as suggestions, never filled in.
const AI_FIELDS = ['name', 'email', 'phone', 'father', 'dob', 'address'];
function aiTargets(c, qs, miss) {
  const t = [];
  for (const k of AI_FIELDS) if (qs.has('top:' + k) || miss.includes(k)) t.push({ kind: k, field: k, hint: (qs.get('top:' + k) || {}).suggestion || '', el: () => document.getElementById('f_' + k), label: FIELDS[k] || k });
  (c.experience || []).forEach((e, i) => {
    for (const f of ['organisation', 'position']) if (!e[f]) t.push({ kind: 'job', field: f, row: e, el: () => { const r = $$('[data-exp]')[i]; return r && $(`[data-k="${f}"]`, r); }, label: `job ${i + 1} ${f}` });
  });
  (c.education || []).forEach((e, i) => {
    for (const f of ['degree', 'institution']) if (!e[f]) t.push({ kind: 'edu', field: f, row: e, el: () => { const r = $$('[data-edu]')[i]; return r && $(`[data-k="${f}"]`, r); }, label: `education ${i + 1} ${f}` });
  });
  return t;
}
async function mountAiCheck(d, c, qs, miss, form, rows) {
  const box = $('#aiBox');
  if (!box || !window.CVAI) return;
  const off = (why) => {
    box.innerHTML = `<div class="banner ai"><b>AI check</b> · not available here. <span class="small">${why}</span></div>`;
    $$('.aisec', form).forEach((b) => { b.onclick = () => { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); box.firstElementChild.classList.add('flash'); setTimeout(() => box.firstElementChild && box.firstElementChild.classList.remove('flash'), 1500); }; });
  };
  if (!d.rawText) { off('No text was kept for this file. Press "Read file again" on the right, then the AI buttons will appear.'); return; }
  const targets = aiTargets(c, qs, miss);
  const ok = await CVAI.supported();
  if (!box.isConnected) return;
  if (!ok) {
    off(CVAI.whyNot() === 'browser'
      ? 'This browser cannot run the AI (it has no WebGPU). Open this page in the latest Google Chrome or Microsoft Edge on Windows.'
      : 'The browser could not use this computer\'s graphics chip for the AI. Update Chrome or Edge, and the graphics driver (Windows Update), then reload. You can check it at edge://gpu or chrome://gpu: "WebGPU" should say "Hardware accelerated".');
    return;
  }
  // On unless the admin turned it off (user rule 2026-12-27: run the AI on unsure fields automatically).
  const auto = localStorage.getItem('cvAiAuto') !== '0';
  const sz = CVAI.size();
  box.innerHTML = `<div class="banner ai"><b>AI check</b> · ${targets.length ? `${targets.length} unsure or missing field(s) on this record. <button type="button" class="tiny" id="aiGo">Ask AI about them</button>` : 'No unsure fields on this record.'}
    <button type="button" class="tiny" id="aiWholeGo" title="For CVs with an unusual layout. The AI reads everything and fills in the boxes below. Slower.">Run AI on whole CV</button>
    <button type="button" class="tiny" id="aiStop" style="display:none">Stop the AI</button>
    <div class="small" style="margin-top:4px"><label class="chk small" style="display:inline-flex"><input type="checkbox" id="aiAuto" ${auto ? 'checked' : ''}> Ask the AI about unsure fields automatically when I open a record</label>
    <label class="small" style="margin-left:10px">AI size: <select id="aiSize" class="tiny" style="width:auto;display:inline-block;padding:3px 6px;font-size:13px">
      <option value="light" ${sz === 'light' ? 'selected' : ''}>Light (recommended, keeps the PC usable)</option>
      <option value="strong" ${sz === 'strong' ? 'selected' : ''}>Strong (reads better, needs a good graphics card)</option></select></label></div>
    <div class="muted small" id="aiMsg">Runs on this computer, free. The first time, it downloads the AI model once (${CVAI.sizes[sz].size}). Its answers are only suggestions.</div></div>`;
  $('#aiAuto').onchange = (e) => localStorage.setItem('cvAiAuto', e.target.checked ? '1' : '0');
  $('#aiSize').onchange = (e) => { CVAI.setSize(e.target.value); msg(`AI size changed. ${CVAI.sizes[CVAI.size()].size} is downloaded the first time it is used.`); };
  let stopped = false;
  const working = (on) => { const s = $('#aiStop'); if (s) s.style.display = on ? '' : 'none'; };
  $('#aiStop').onclick = () => { stopped = true; working(false); CVAI.unload(); msg('Stopped. The AI was closed and its memory freed.'); if ($('#aiGo')) $('#aiGo').disabled = false; $('#aiWholeGo').disabled = false; lockAi(false); };
  const msg = (t) => { const m = $('#aiMsg'); if (m) m.textContent = t; };
  const lockAi = (on) => { $$('.aisec', form).forEach((b) => { b.disabled = on; }); };
  const run = async () => {
    const bt = $('#aiGo'); if (bt) bt.disabled = true;
    stopped = false; working(true);
    let engine;
    try { engine = await startEngine(); }
    catch (e) { working(false); if (stopped) return; msg('The AI could not start on this computer: ' + (e && e.message ? e.message : e)); if (bt) bt.disabled = false; return; }
    let found = 0;
    for (let k = 0; k < targets.length; k++) {
      if (!box.isConnected || stopped) return; // the user moved to another record or pressed Stop
      const t = targets[k];
      msg(`Asking the AI (${k + 1} of ${targets.length}): ${t.label}…`);
      let v = null;
      try { v = await CVAI.ask(engine, t, d.rawText); } catch (_) { v = null; }
      if (stopped) return;
      const el = t.el();
      if (!v || !el || !box.isConnected) continue;
      let fill = v;
      if (t.kind === 'dob') { const p = CVRules.parseDob(v); if (!p || !p.iso) continue; fill = isoToDmy(p.iso); }
      if (el.value.trim()) continue; // the admin already typed something
      found++;
      const field = el.closest('.field');
      // Address: the AI's answer goes straight into the box (user rule 2026-12-27); the admin checks it before Save.
      if (t.kind === 'address') {
        el.value = fill; el.dispatchEvent(new Event('input', { bubbles: true }));
        field.classList.add('aifill', 'answered'); form.dataset.dirty = '1';
        field.insertAdjacentHTML('beforeend', '<div class="muted small aiold">Filled in by the AI. Check it against the original. <button type="button" class="tiny">Clear</button></div>');
        const note = field.lastElementChild;
        $('button', note).onclick = () => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); field.classList.remove('aifill', 'answered'); note.remove(); };
        continue;
      }
      field.insertAdjacentHTML('beforeend', `<div class="ask aisug"><i>AI</i><div>AI suggestion: <b>${esc(fill)}</b> <button type="button" class="tiny">Use this</button> <span class="muted small">Check it against the original.</span></div></div>`);
      const sug = field.lastElementChild;
      $('button', sug).onclick = () => { el.value = fill; el.dispatchEvent(new Event('input', { bubbles: true })); field.classList.add('answered'); form.dataset.dirty = '1'; sug.hidden = true; el.focus(); };
    }
    working(false);
    if (bt) bt.disabled = false;
    msg(found ? `Done. The AI found ${found} of ${targets.length}. Its suggestions are marked "AI" below (an address is filled in straight away, with a purple edge). Press "Use this" to accept one, then Save.` : 'Done. The AI could not find these in the CV either. Please fill them in from the original file.');
  };
  const startEngine = async () => {
    msg(CVAI.isLoaded() ? 'Starting the AI…' : `Loading the AI model. The first time this downloads ${CVAI.sizes[CVAI.size()].size}; after that it starts in a few seconds.`);
    return CVAI.load((text, p) => msg(`Loading the AI model: ${Math.round(p * 100)}%`));
  };
  // Puts the AI's reading straight into the form. Empty boxes are filled; a box that already holds something
  // different is changed too, with the old value kept under it to put back. Nothing is saved until Save.
  // which: the parts to fill (personal, experience, education, training).
  const applyAi = (r, which) => {
    const want = (k) => which.includes(k);
    const lab = { name: 'Full name', father: "Father's name", email: 'Email', phone: 'Phone', dob: 'Date of birth', address: 'Address' };
    let filled = 0, changed = 0;
    const mark = (el, old) => {
      const field = el.closest('.field');
      field.classList.add('aifill'); field.classList.remove('miss');
      $$('.aisug, .aiold', field).forEach((x) => x.remove());
      field.insertAdjacentHTML('beforeend', `<div class="muted small aiold">Filled in by the AI. Check it against the original.${old ? ` Was: <b>${esc(old)}</b> <button type="button" class="tiny">Put back</button>` : ''}</div>`);
      const b2 = $('.aiold button', field);
      if (b2) b2.onclick = () => { el.value = old; el.dispatchEvent(new Event('input', { bubbles: true })); field.classList.remove('aifill'); b2.parentElement.remove(); };
    };
    if (want('personal')) for (const k of Object.keys(lab)) {
      let v = r[k];
      if (k === 'dob' && v) { const p = CVRules.parseDob(v); v = p && p.iso ? isoToDmy(p.iso) : ''; }
      const el = $('#f_' + k);
      if (!v || !el) continue;
      const cur = el.value.trim();
      if (cur.toLowerCase() === v.toLowerCase() || (k === 'phone' && cur.replace(/\D/g, '').slice(-10) === v.replace(/\D/g, '').slice(-10))) continue;
      el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
      mark(el, cur); if (cur) changed++; else filled++;
    }
    // Jobs and education: the AI's list goes in at the top. Rows that were there before stay below with
    // "Remove this row" ticked, so Save keeps the AI's list; untick any old row to keep it as well.
    const putRows = (wrapSel, list, make) => {
      if (!list.length) return 0;
      const wrap = $(wrapSel);
      const old = [...wrap.children];
      old.forEach((row) => { const del = $('[data-del]', row); if (del) del.checked = true; row.classList.add('aiold-row'); });
      wrap.insertAdjacentHTML('afterbegin', list.map(make).join(''));
      [...wrap.children].slice(0, list.length).forEach((row) => row.classList.add('aifill'));
      wrap.dispatchEvent(new Event('change'));
      return list.length;
    };
    const nj = !want('experience') ? 0 : putRows('#exps', r.experience, (e) => rows.expRow({ ...e, start: e.start ? CVRules.normPeriodToken(e.start) : '', end: e.end ? CVRules.normPeriodToken(e.end) : '' }, 'a' + uid()));
    const ne = !want('education') ? 0 : putRows('#edus', r.education, (e) => rows.eduRow({ ...e, start: '' }, 'a' + uid()));
    const nt = !want('training') ? 0 : putRows('#trns', r.training || [], (e) => rows.trnRow(e, 'a' + uid()));
    if (nj && $('#noexp')) $('#noexp').checked = false;
    if (filled || changed || nj || ne || nt) form.dataset.dirty = '1';
    const bits = [];
    if (filled) bits.push(`filled ${filled} empty box(es)`);
    if (changed) bits.push(`changed ${changed} box(es) (the old value is shown under each, with "Put back")`);
    if (nj) bits.push(`put in ${nj} job(s)`);
    if (ne) bits.push(`put in ${ne} education row(s)`);
    if (nt) bits.push(`put in ${nt} training row(s)`);
    return bits;
  };
  const doneMsg = (bits, t0, rowsToo) => msg(bits.length
    ? `Done in ${Math.round((Date.now() - t0) / 1000)} seconds. The AI ${bits.join(', ')}. AI entries have a purple edge.${rowsToo ? ' Earlier rows are kept below with "Remove this row" ticked: untick any you want to keep.' : ''} Check everything, then press Save.`
    : `Done in ${Math.round((Date.now() - t0) / 1000)} seconds. The AI found nothing new it could confirm in the CV text.`);
  // Whole CV: the AI reads everything and fills the form.
  const runWhole = async () => {
    const bt = $('#aiWholeGo'); bt.disabled = true; if ($('#aiGo')) $('#aiGo').disabled = true; lockAi(true);
    stopped = false; working(true);
    const free = () => { bt.disabled = false; if ($('#aiGo')) $('#aiGo').disabled = false; lockAi(false); };
    let engine, r;
    try { engine = await startEngine(); } catch (e) { working(false); free(); if (stopped) return; msg('The AI could not start on this computer: ' + (e && e.message ? e.message : e)); return; }
    const t0 = Date.now();
    try { r = await CVAI.readWhole(engine, d.rawText, (k, n) => msg(n > 1 ? `The AI is reading the whole CV (part ${k} of ${n}). This can take a minute or two…` : 'The AI is reading the whole CV. This can take a minute or two…')); }
    catch (e) { working(false); free(); if (stopped) return; msg('The AI stopped with an error: ' + (e && e.message ? e.message : e)); return; }
    working(false); free();
    if (!box.isConnected || stopped) return;
    doneMsg(applyAi(r, ['personal', 'experience', 'education']), t0, true);
  };
  // One section: the button next to a heading. The AI reads only that part of the CV and fills only those boxes.
  const SEC_LABEL = { personal: 'personal details', experience: 'work experience', education: 'education', training: 'training' };
  const runSection = async (sec, btn) => {
    lockAi(true); $('#aiWholeGo').disabled = true; if ($('#aiGo')) $('#aiGo').disabled = true;
    const label = btn.textContent; btn.textContent = 'AI is reading…';
    const free = () => { lockAi(false); btn.textContent = label; $('#aiWholeGo').disabled = false; if ($('#aiGo')) $('#aiGo').disabled = false; };
    stopped = false; working(true);
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    let engine, r;
    try { engine = await startEngine(); } catch (e) { working(false); free(); if (stopped) return; msg('The AI could not start on this computer: ' + (e && e.message ? e.message : e)); return; }
    const t0 = Date.now();
    try { r = await CVAI.readSection(engine, d.rawText, sec, (k, n) => msg(`The AI is reading the ${SEC_LABEL[sec]}${n > 1 ? ` (part ${k} of ${n})` : ''}…`)); }
    catch (e) { working(false); free(); if (stopped) return; msg('The AI stopped with an error: ' + (e && e.message ? e.message : e)); return; }
    working(false); free();
    if (!box.isConnected || stopped) return;
    doneMsg(applyAi(r, [sec]), t0, sec !== 'personal');
    if (r.whole && sec !== 'personal') { const m = $('#aiMsg'); if (m) m.textContent += ` (No "${SEC_LABEL[sec]}" heading was found, so the AI read the whole CV for it.)`; }
  };
  $$('.aisec', form).forEach((b) => { b.onclick = () => runSection(b.dataset.sec, b); });
  if ($('#aiGo')) $('#aiGo').onclick = run;
  $('#aiWholeGo').onclick = runWhole;
  // Automatic check. It waits a moment (so paging quickly through records doesn't start it on each one) and
  // waits until no files are being read, so the AI and the file reading never load the computer at the same time.
  if (auto && targets.length) {
    msg(`The AI will check the ${targets.length} unsure field(s) in a moment…`);
    await new Promise((r) => setTimeout(r, 1500));
    while (box.isConnected && Q.running) { msg('The AI will check the unsure fields once the files have finished reading…'); await new Promise((r) => setTimeout(r, 3000)); }
    if (box.isConnected && !$('#aiGo').disabled) run();
  }
}
function viewProfile(main, id) {
  const d = S.cvs.get(id);
  if (!d) { main.innerHTML = S.ready ? '<p>Not found.</p>' : '<p class="muted">Loading…</p>'; return; }
  const c = d.cand || {}; const age = ageOf(c);
  main.innerHTML = `<div class="head" style="max-width:794px;margin:0 auto 14px"><a href="#cv-${esc(id)}">← Back to record</a><button id="pp">Download PDF</button></div>
  <article class="page"><h1>${esc(c.name || 'Name not provided')}</h1><p class="contact">${esc([c.email, c.phone].filter(Boolean).join('   |   '))}</p>
  <h4>Personal details</h4><table>${c.father ? `<tr><th>Father's name</th><td colspan="3">${esc(c.father)}</td></tr>` : ''}<tr><th>Date of birth</th><td>${esc(fmtDob(c.dob) || '—')}</td><th>Age</th><td>${esc(age || '—')}</td></tr><tr><th>Address</th><td colspan="3">${esc(c.address || '—')}</td></tr><tr><th>District</th><td>${esc(c.district || '—')}</td><th>Thana</th><td>${esc(c.thana || '—')}</td></tr><tr><th>Upazila</th><td colspan="3">${esc(c.upazila || '—')}</td></tr><tr><th>Email</th><td>${esc(c.email || '—')}</td><th>Phone</th><td>${esc(c.phone || '—')}</td></tr>${c.nid ? `<tr><th>NID number</th><td colspan="3">${esc(c.nid)}</td></tr>` : ''}</table>
  <h4>Work experience${totalExp(c) ? ` <span class="mut" style="font-weight:normal;text-transform:none">(${esc(totalExp(c))} in total)</span>` : ''}</h4>${(c.experience || []).map((e) => `<div class="job"><div><b>${esc(e.organisation || 'Organisation not provided')}</b>${e.position ? `<div class="mut">${esc(e.position)}</div>` : ''}</div><div class="when">${esc(period(e))}${jobLength(e) ? `<div class="mut">${esc(jobLength(e))}</div>` : ''}</div></div>`).join('') || `<p class="mut">${c.noExperience ? 'No work experience (fresher)' : 'Not provided'}</p>`}
  <h4>Education</h4>${(c.education || []).length ? `<table><thead><tr><th>Degree / exam</th><th>Major / group</th><th>Result</th><th>Board / institute</th><th>Year</th></tr></thead><tbody>${c.education.map(eduOf).map((e) => `<tr><td><b>${esc(e.degree || '—')}</b></td><td>${esc(e.major || '—')}</td><td>${esc(e.result || '—')}</td><td>${esc(e.institution || '—')}</td><td>${esc(period(e) || '—')}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">Not provided</p>'}
  ${(c.training || []).length ? `<h4>Training</h4>${c.training.map((e) => `<div class="job"><div><b>${esc(e.title || 'Training')}</b>${[e.institute, e.topic].filter(Boolean).length ? `<div class="mut">${esc([e.institute, e.topic].filter(Boolean).join(' — '))}</div>` : ''}</div><div class="when">${esc([period(e), e.duration].filter(Boolean).join(', '))}</div></div>`).join('')}` : ''}
  ${(c.skills || []).length ? `<h4>Skills</h4><p>${c.skills.map(esc).join(' &nbsp;•&nbsp; ')}</p>` : ''}
  <p class="mut" style="font-size:11px;margin-top:28px">Source file: ${esc(d.fileName)}</p></article>`;
  $('#pp').onclick = () => exportProfiles([d], (c.name || 'candidate') + '_profile');
}

document.addEventListener('keydown', (e) => { if (S.navKeys) S.navKeys(e); });
render();
initStorage().then(() => render());
}
