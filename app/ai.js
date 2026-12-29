/* Optional AI check, run in the browser with WebLLM (no server, no API cost).
   It is only asked about fields the rules flagged as unsure or missing, and only sees the few lines of the CV
   around that field. Its answer is shown as a suggestion; nothing is filled in without the admin.
   An answer that does not appear in the CV text is thrown away, so the AI can't invent a value. */
(function (root) {
  'use strict';
  // Two sizes. "light" (0.5B, about 0.5 GB) is the default: it needs far less graphics memory, so the computer
  // stays usable while it runs. "strong" (1.5B, about 1 GB) reads better but can freeze PCs with a weak or shared
  // graphics chip.
  const MODELS = {
    light: { f16: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', f32: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC', size: 'about 400 MB' },
    strong: { f16: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', f32: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC', size: 'about 1 GB' },
  };
  // A smaller working memory than the model's 4096 default: less graphics memory and shorter bursts of work.
  const CONTEXT = 2048;
  const REST_MS = 400; // pause between two AI answers so the screen and other programs get the graphics chip back
  const IDLE_MS = 3 * 60 * 1000; // free the graphics memory after 3 minutes without use
  let enginePromise = null, gpuInfo = null, worker = null, idleTimer = null, loadedSize = '';
  const BASE = (document.currentScript && document.currentScript.src) || location.href;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function size() { const v = (typeof localStorage !== 'undefined' && localStorage.getItem('cvAiModel')) || 'light'; return MODELS[v] ? v : 'light'; }
  function setSize(v) { if (!MODELS[v]) return; localStorage.setItem('cvAiModel', v); if (loadedSize && loadedSize !== v) unload(); }

  async function supported() {
    if (gpuInfo) return gpuInfo.ok;
    gpuInfo = { ok: false, f16: false };
    try {
      if (!('gpu' in navigator)) { gpuInfo.why = 'browser'; return false; }
      const ad = await navigator.gpu.requestAdapter();
      if (!ad) { gpuInfo.why = 'adapter'; return false; }
      gpuInfo = { ok: true, f16: ad.features && ad.features.has('shader-f16') };
    } catch (_) { gpuInfo.why = 'adapter'; }
    return gpuInfo.ok;
  }

  // The model runs in a background worker, so the page itself never locks up while the AI thinks.
  // If the browser can't start the worker (for example when the page is opened from a file), it runs in the page.
  function load(progress) {
    if (enginePromise) { touch(); return enginePromise; }
    const which = size();
    loadedSize = which;
    enginePromise = (async () => {
      await supported();
      const webllm = await import(new URL('vendor/web-llm.js', BASE).href);
      const model = gpuInfo.f16 ? MODELS[which].f16 : MODELS[which].f32;
      const cfg = { initProgressCallback: (r) => progress && progress(r.text || '', r.progress || 0) };
      const opts = { context_window_size: CONTEXT };
      let eng = null;
      if (typeof Worker !== 'undefined' && location.protocol !== 'file:') {
        try {
          worker = new Worker(new URL('ai-worker.js', BASE), { type: 'module' });
          eng = await webllm.CreateWebWorkerMLCEngine(worker, model, cfg, opts);
        } catch (e) { if (worker) { worker.terminate(); worker = null; } eng = null; }
      }
      if (!eng) eng = await webllm.CreateMLCEngine(model, cfg, opts);
      return eng;
    })();
    enginePromise.catch(() => { enginePromise = null; loadedSize = ''; if (worker) { worker.terminate(); worker = null; } });
    enginePromise.then(touch, () => {});
    return enginePromise;
  }
  function touch() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (!busy) unload(); else touch(); }, IDLE_MS); }
  async function unload() {
    clearTimeout(idleTimer);
    const p = enginePromise, w = worker;
    enginePromise = null; worker = null; loadedSize = '';
    if (!p) return;
    try { const e = await p; await e.unload(); } catch (_) { /* ignore */ }
    if (w) w.terminate();
  }

  // One AI question at a time, with a short rest after each, so two buttons (or the automatic check and a
  // button) never make the graphics chip work twice as hard.
  let chain = Promise.resolve(), busy = 0;
  // The answer as an object; tolerates ```json fences or a sentence around it.
  function parseObj(content) {
    const t = String(content || '');
    try { return JSON.parse(t); } catch (_) { /* look for the object inside */ }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('no JSON object in the answer');
    return JSON.parse(t.slice(a, b + 1));
  }
  function complete(engine, req) {
    const run = chain.then(async () => {
      busy++;
      try {
        try { return await engine.chat.completions.create(req); }
        catch (err) {
          // If the JSON-only mode can't start, ask again without it; the answer is still read as JSON.
          if (!req.response_format || !/GrammarMatcher|grammar/i.test(String(err && (err.name + ' ' + err.message)))) throw err;
          const plain = { ...req }; delete plain.response_format;
          return await engine.chat.completions.create(plain);
        }
      }
      finally { busy--; touch(); await sleep(REST_MS); }
    });
    chain = run.catch(() => {});
    return run;
  }

  // ---------------------------------------------------------------- pieces of the CV to show the AI
  const linesOf = (text) => (text || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  function around(lines, test, before, after, max) {
    const keep = new Set();
    lines.forEach((l, i) => { if (test(l)) for (let k = Math.max(0, i - before); k <= Math.min(lines.length - 1, i + after); k++) keep.add(k); });
    return [...keep].sort((a, b) => a - b).slice(0, max || 14).map((k) => lines[k]).join('\n');
  }
  const yearOf = (s) => ((s || '').match(/(19|20)\d\d/) || [''])[0];
  function snippet(text, t) {
    const L = linesOf(text);
    switch (t.kind) {
      case 'name': return L.slice(0, 12).join('\n');
      case 'email': return around(L, (l) => /@/.test(l), 0, 0, 8);
      case 'phone': return around(L, (l) => (l.replace(/\D/g, '').length >= 10) || /phone|mobile|cell|contact|মোবাইল/i.test(l), 0, 0, 10);
      case 'father': return around(L, (l) => /father|পিতা/i.test(l), 0, 1, 6);
      case 'dob': return around(L, (l) => /birth|\bd\.?o\.?b\b|জন্ম/i.test(l), 0, 1, 6);
      case 'address': { const h = (t.hint || '').toLowerCase().slice(0, 25); return around(L, (l) => /address|vill|village|road|house|thana|upazila|district|post\s*office|p\.?o\.?\b|ঠিকানা|গ্রাম/i.test(l) || (h.length > 3 && l.toLowerCase().includes(h)), 0, 4, 14); }
      case 'job': {
        const keys = [t.row.position, t.row.organisation].filter((x) => x && x.length > 2).map((x) => x.toLowerCase());
        const y = yearOf(t.row.start) || yearOf(t.row.end);
        let s = keys.length ? around(L, (l) => keys.some((k) => l.toLowerCase().includes(k)), 1, 3, 8) : '';
        if (!s && y) s = around(L, (l) => l.includes(y) && !/gpa|cgpa|ssc|hsc|passing/i.test(l), 3, 2, 10);
        return s;
      }
      case 'edu': {
        const keys = [t.row.degree, t.row.institution].filter((x) => x && x.length > 2).map((x) => x.toLowerCase());
        const y = yearOf(t.row.end) || yearOf(t.row.start);
        return around(L, (l) => keys.some((k) => l.toLowerCase().includes(k)) || (y && l.includes(y)), 2, 2, 10);
      }
    }
    return '';
  }

  // ---------------------------------------------------------------- questions
  const Q = {
    name: 'What is the full name of the person this CV belongs to (the candidate, not a referee)?',
    email: "What is the candidate's own email address? Not a referee's.",
    phone: "What is the candidate's own mobile/phone number? Not a referee's.",
    father: "What is the candidate's father's name?",
    dob: "What is the candidate's date of birth, exactly as written?",
    address: "What is the candidate's address? Prefer the permanent address if there is one.",
  };
  function question(t) {
    if (t.kind === 'job') {
      const d = [t.row.start, t.row.end].filter(Boolean).join(' to ');
      return `This part of a CV describes one job${d ? ` (${d})` : ''}${t.row.position ? `, job title "${t.row.position}"` : ''}${t.row.organisation ? `, organisation "${t.row.organisation}"` : ''}. ` +
        (t.field === 'organisation' ? 'What is the name of the organisation or company the person worked for? Not the job title, not a department, not a place.' : 'What was the job title / designation? Not the organisation name.');
    }
    if (t.kind === 'edu') return `This part of a CV lists education. For the entry${t.row.end ? ` from ${t.row.end}` : ''}${t.row.degree ? ` "${t.row.degree}"` : ''}${t.row.institution ? ` at "${t.row.institution}"` : ''}, ` +
      (t.field === 'degree' ? 'what is the degree or exam name?' : 'what is the name of the school, college or university?');
    return Q[t.kind];
  }

  const squash = (s) => (s || '').toLowerCase().replace(/[^a-z0-9@\u0980-\u09FF]+/g, '');
  // The answer must be copied from the CV: every word of it must be found in the snippet.
  function grounded(ans, snip) {
    const a = squash(ans), s = squash(snip);
    if (!a || a.length < 2) return false;
    if (s.includes(a)) return true;
    const words = ans.toLowerCase().split(/[^a-z0-9@\u0980-\u09FF]+/).filter((w) => w.length > 1);
    return words.length > 0 && words.every((w) => s.includes(w));
  }

  async function ask(engine, t, text) {
    const snip = snippet(text, t);
    if (!snip.trim()) return null;
    const msgs = [
      { role: 'system', content: 'You read short pieces of CVs (resumes) and answer one question. Copy the answer exactly as it is written in the text. Reply only with JSON: {"value": "..."}. If the answer is not in the text, reply {"value": ""}.' },
      { role: 'user', content: `CV text:\n"""\n${snip}\n"""\n\nQuestion: ${question(t)}` },
    ];
    const r = await complete(engine, { messages: msgs, temperature: 0, max_tokens: 80, response_format: { type: 'json_object' } });
    let v = '';
    try { v = String(parseObj(r.choices[0].message.content).value || '').trim(); } catch (_) { return null; }
    v = v.replace(/^["'\s]+|["'\s.,;:]+$/g, '');
    if (!v || !grounded(v, snip)) return null;
    if (t.kind === 'email' && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) return null;
    if (t.kind === 'phone' && v.replace(/\D/g, '').length < 10) return null;
    if (t.row && t.field === 'organisation' && t.row.position && squash(v) === squash(t.row.position)) return null;
    if (t.row && t.field === 'position' && t.row.organisation && squash(v) === squash(t.row.organisation)) return null;
    return v;
  }


  // ---------------------------------------------------------------- whole CV (for odd layouts)
  // The CV is read in parts that fit the model's memory. Every value must be written in that part of the CV.
  const WHOLE_PROMPT = 'You read the text of a CV (resume), which may be jumbled because of its layout, and pull out the candidate\'s details. ' +
    'Copy every value exactly as it is written in the text. Never invent anything: leave a value "" or a list [] if it is not in the text. ' +
    'Ignore referees/references: their names, emails and phone numbers are not the candidate\'s. Reply only with JSON in this shape: ' +
    '{"name":"","father":"","email":"","phone":"","dob":"","address":"","experience":[{"organisation":"","position":"","start":"","end":""}],"education":[{"degree":"","major":"","result":"","institution":"","year":""}]}';
  // Parts are cut by a rough token count: Bangla letters cost one to two tokens each, English about a quarter.
  // Each part, the instructions and the answer must fit in the CONTEXT window together.
  const weight = (s) => { const b = (s.match(/[\u0980-\u09FF]/g) || []).length; return b * 1.5 + (s.length - b) / 3.5; };
  function chunks(text, max) {
    const out = []; let cur = '', w = 0;
    for (let l of (text || '').split('\n')) {
      while (weight(l) > max) { const cut = Math.max(20, Math.floor(l.length * max / weight(l))); chunksPush(l.slice(0, cut)); l = l.slice(cut); }
      chunksPush(l);
    }
    function chunksPush(l) {
      const lw = weight(l) + 1;
      if (cur && w + lw > max) { out.push(cur); cur = ''; w = 0; }
      cur += (cur ? '\n' : '') + l; w += lw;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }
  const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
  const PRESENT_RE = /^(present|current|continuing|till date|to date|now|ongoing|running)$/i;
  async function readWhole(engine, text, progress) {
    const parts = chunks(text, 950);
    const res = { name: '', father: '', email: '', phone: '', dob: '', address: '', experience: [], education: [] };
    const seen = new Set();
    for (let k = 0; k < parts.length; k++) {
      progress && progress(k + 1, parts.length);
      const part = parts[k];
      let r;
      try { r = await complete(engine, {
        messages: [{ role: 'system', content: WHOLE_PROMPT }, { role: 'user', content: `CV text${parts.length > 1 ? ` (part ${k + 1} of ${parts.length})` : ''}:\n"""\n${part}\n"""` }],
        temperature: 0, max_tokens: 700, response_format: { type: 'json_object' },
      }); } catch (e) { if (/context|window|exceed|too long/i.test(String(e && e.message))) continue; throw e; }
      let j;
      try { j = parseObj(r.choices[0].message.content); } catch (_) { continue; }
      const ok = (v) => { v = str(v).replace(/^["'\s]+|["'\s.,;:]+$/g, ''); return v && grounded(v, part) ? v : ''; };
      for (const f of ['name', 'father', 'address', 'dob']) if (!res[f]) res[f] = ok(j[f]);
      if (!res.email) { const v = ok(j.email); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) res.email = v; }
      if (!res.phone) { const v = ok(j.phone); if (v.replace(/\D/g, '').length >= 10) res.phone = v; }
      const when = (v) => { v = str(v); return PRESENT_RE.test(v) ? 'Present' : ok(v); };
      for (const e of Array.isArray(j.experience) ? j.experience : []) {
        const x = { organisation: ok(e && e.organisation), position: ok(e && e.position), start: when(e && e.start), end: when(e && e.end) };
        if (!x.organisation && !x.position) continue;
        const key = 'e' + squash(x.organisation + x.position + x.start);
        if (!seen.has(key)) { seen.add(key); res.experience.push(x); }
      }
      for (const e of Array.isArray(j.education) ? j.education : []) {
        const x = { degree: ok(e && e.degree), major: ok(e && e.major), institution: ok(e && e.institution), result: ok(e && e.result), end: ok(e && e.year) };
        if (!x.degree && !x.institution) continue;
        const key = 'd' + squash(x.degree + x.institution + x.end);
        if (!seen.has(key)) { seen.add(key); res.education.push(x); }
      }
    }
    return res;
  }

  // ---------------------------------------------------------------- one section (button next to each heading)
  // Only that part of the CV is shown to the AI, so it is quicker and less likely to mix sections up.
  // If the CV has no heading the AI can be pointed to (odd layouts), it reads the whole text for that section.
  const HEAD = {
    experience: /\b(experience|employment|work\s+history|career\s+history|professional\s+history|job\s+history)\b|অভিজ্ঞতা|চাকরি/i,
    education: /\b(education|educational|academic|qualifications?)\b|শিক্ষা/i,
    training: /\b(trainings?|courses?|certifications?|certificates?|workshops?)\b|প্রশিক্ষণ/i,
    other: /(skills?|references?|referees?|personal\s+(details?|information|info|particulars|data|profile)|^personal|languages?|awards?|achievements?|projects|interests?|hobbies|extra[\s-]*curricular|volunteer\w*\s+(experience|work|activities)|declaration|objective|summary|^profile|^contact(\s+(details?|information|info))?$|publications?|activities|memberships?)\s*$|ব্যক্তিগত|দক্ষতা/i,
  };
  // A job title is never a heading ("Training Coordinator", "Education Officer").
  const TITLE_WORDS = /\b(officer|manager|coordinator|assistant|associate|executive|teacher|specialist|lead|director|intern|consultant|analyst|engineer|head|supervisor|organi[sz]er|trainer|facilitator|instructor|developer|designer)\b/i;
  const isHeading = (l) => l.length <= 50 && l.split(/\s+/).length <= 6 && !/^[•\-*▪●◦·]/.test(l) && !/\d{4}/.test(l) && !/years?\s+of/i.test(l) && !/[.;]$/.test(l) && !/:\s*\S/.test(l) && !TITLE_WORDS.test(l);
  const headKind = (l) => {
    if (!isHeading(l)) return '';
    const t = l.replace(/[:：|_\-–—]+\s*$/, '').trim();
    for (const k of ['experience', 'education', 'training', 'other']) if (HEAD[k].test(t)) return k;
    return '';
  };
  function sectionText(text, sec) {
    const L = linesOf(text);
    if (sec === 'personal') {
      // The top of the CV (name and contact lines) and every line about personal details.
      const top = L.slice(0, 15).join('\n');
      const rest = around(L.slice(15), (l) => /father|mother|birth|\bd\.?o\.?b\b|address|vill|village|post|thana|upazila|district|nid|national\s*id|religion|nationality|marital|gender|blood|@|phone|mobile|cell|পিতা|জন্ম|ঠিকানা|মোবাইল/i.test(l), 0, 1, 30);
      return (top + (rest ? '\n' + rest : '')).slice(0, 3000);
    }
    const out = []; let on = false;
    for (const l of L) {
      const k = headKind(l);
      if (k) on = k === sec;
      if (on) out.push(l);
    }
    const s = out.join('\n');
    return s.replace(/\s/g, '').length >= 40 ? s : text;
  }
  const SEC_SHAPE = {
    personal: '{"name":"","father":"","email":"","phone":"","dob":"","address":""}',
    experience: '{"experience":[{"organisation":"","position":"","start":"","end":""}]}',
    education: '{"education":[{"degree":"","major":"","result":"","institution":"","year":""}]}',
    training: '{"training":[{"title":"","institute":"","topic":"","start":"","end":"","duration":""}]}',
  };
  const SEC_WHAT = {
    personal: "the candidate's personal details: full name, father's name, own email, own phone, date of birth and address (the permanent address if there is one)",
    experience: 'every job: the organisation or company, the job title / designation, and the start and end dates. The organisation is never the job title, a department or a place',
    education: 'every degree or exam: its name, the major, group or subject (if any), the result (GPA, CGPA, class or division), the board, school, college or university, and the passing year',
    training: 'every training, course, workshop or certificate: its name, the institute that gave it, what it was about, the dates and how long it lasted',
  };
  async function readSection(engine, text, sec, progress) {
    const part0 = sectionText(text, sec);
    const parts = chunks(part0, 950);
    const res = { name: '', father: '', email: '', phone: '', dob: '', address: '', experience: [], education: [], training: [], whole: part0 === text };
    const seen = new Set();
    const prompt = `You read part of a CV (resume), which may be jumbled because of its layout, and pull out ${SEC_WHAT[sec]}. ` +
      'Copy every value exactly as it is written in the text. Never invent anything: leave a value "" or a list [] if it is not in the text. ' +
      (sec === 'personal' ? 'Ignore referees/references: their names, emails and phone numbers are not the candidate\'s. ' : '') +
      `Reply only with JSON in this shape: ${SEC_SHAPE[sec]}`;
    for (let k = 0; k < parts.length; k++) {
      progress && progress(k + 1, parts.length);
      const part = parts[k];
      let r;
      try { r = await complete(engine, {
        messages: [{ role: 'system', content: prompt }, { role: 'user', content: `CV text${parts.length > 1 ? ` (part ${k + 1} of ${parts.length})` : ''}:\n"""\n${part}\n"""` }],
        temperature: 0, max_tokens: 700, response_format: { type: 'json_object' },
      }); } catch (e) { if (/context|window|exceed|too long/i.test(String(e && e.message))) continue; throw e; }
      let j;
      try { j = parseObj(r.choices[0].message.content); } catch (_) { continue; }
      const ok = (v) => { v = str(v).replace(/^["'\s]+|["'\s.,;:]+$/g, ''); return v && grounded(v, part) ? v : ''; };
      const when = (v) => { v = str(v); return PRESENT_RE.test(v) ? 'Present' : ok(v); };
      if (sec === 'personal') {
        for (const f of ['name', 'father', 'address', 'dob']) if (!res[f]) res[f] = ok(j[f]);
        if (!res.email) { const v = ok(j.email); if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) res.email = v; }
        if (!res.phone) { const v = ok(j.phone); if (v.replace(/\D/g, '').length >= 10) res.phone = v; }
      }
      const list = (x) => (Array.isArray(x) ? x : []).filter((e) => e && typeof e === 'object');
      if (sec === 'experience') for (const e of list(j.experience)) {
        const x = { organisation: ok(e.organisation), position: ok(e.position), start: when(e.start), end: when(e.end) };
        if (!x.organisation && !x.position) continue;
        const key = 'e' + squash(x.organisation + x.position + x.start);
        if (!seen.has(key)) { seen.add(key); res.experience.push(x); }
      }
      if (sec === 'education') for (const e of list(j.education)) {
        const x = { degree: ok(e.degree), major: ok(e.major), institution: ok(e.institution), result: ok(e.result), end: ok(e.year) };
        if (!x.degree && !x.institution) continue;
        const key = 'd' + squash(x.degree + x.institution + x.end);
        if (!seen.has(key)) { seen.add(key); res.education.push(x); }
      }
      if (sec === 'training') for (const e of list(j.training)) {
        const x = { title: ok(e.title), institute: ok(e.institute), topic: ok(e.topic), start: ok(e.start), end: ok(e.end), duration: ok(e.duration) };
        if (!x.title) continue;
        const key = 't' + squash(x.title + x.institute + x.start);
        if (!seen.has(key)) { seen.add(key); res.training.push(x); }
      }
    }
    return res;
  }

  root.CVAI = { whyNot: () => (gpuInfo && gpuInfo.why) || '', supported, load, unload, size, setSize, sizes: MODELS, chunks, ask, readWhole, readSection, sectionText, snippet, grounded, isLoaded: () => !!enginePromise && loadedSize === size() };
})(typeof self !== 'undefined' ? self : this);
