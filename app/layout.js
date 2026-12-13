/* Puts OCR words back into reading order, including two-column CVs (left sidebar + main column).
   Shared by the browser app; the Python version mirrors it. */
(function (root) {
  'use strict';
  function parseTsv(tsv, scale) {
    const words = [];
    for (const row of (tsv || '').split('\n')) {
      const c = row.split('\t');
      if (c.length < 12 || c[0] !== '5') continue;
      const text = (c.slice(11).join('\t') || '').trim();
      if (!text) continue;
      const x = +c[6] / scale, y = +c[7] / scale, w = +c[8] / scale, h = +c[9] / scale;
      words.push({ key: c[2] + '.' + c[3] + '.' + c[4], x0: x, y0: y, x1: x + w, y1: y + h, conf: +c[10], text });
    }
    return words;
  }
  function median(a) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }
  // Group words into Tesseract's lines, then cut a line wherever there is a wide gap (a column gutter or a tab stop).
  // A capital read apart from the rest of its word: "Cc  ustomer" or "C  ustomer" -> "Customer".
  function fixSplitCaps(t) {
    return t.replace(/(^|\s)([A-Z])([a-z]?)(\s+)([a-z]{3,})/gm, (m, pre, cap, low, gap, rest) =>
      (low ? low === cap.toLowerCase() : gap.length >= 2) ? pre + cap + rest : m);
  }
  function segments(words) {
    const lines = new Map();
    for (const w of words) { if (!lines.has(w.key)) lines.set(w.key, []); lines.get(w.key).push(w); }
    const segs = [];
    for (const ws of lines.values()) {
      ws.sort((a, b) => a.x0 - b.x0);
      const h = median(ws.map((w) => w.y1 - w.y0)) || 10;
      let cur = [ws[0]];
      const push = () => segs.push({ x0: Math.min(...cur.map((w) => w.x0)), x1: Math.max(...cur.map((w) => w.x1)), y0: Math.min(...cur.map((w) => w.y0)), y1: Math.max(...cur.map((w) => w.y1)), h, text: cur.map((w) => w.text).join(' ') });
      for (let i = 1; i < ws.length; i++) {
        if (ws[i].x0 - ws[i - 1].x1 > 1.5 * h) { push(); cur = []; }
        cur.push(ws[i]);
      }
      push();
    }
    return segs;
  }
  function findSplit(segs, W) {
    const total = segs.reduce((a, s) => a + s.text.length, 0);
    let best = null;
    const step = Math.max(2, Math.round(W / 200));
    for (let x = Math.round(W * 0.2); x <= W * 0.8; x += step) {
      let L = 0, R = 0, C = 0, lc = 0, rc = 0;
      for (const s of segs) {
        if (s.x1 <= x) { L++; lc += s.text.length; } else if (s.x0 >= x) { R++; rc += s.text.length; } else C++;
      }
      if (L < 5 || R < 5 || C > Math.max(2, 0.1 * segs.length) || lc < 0.1 * total || rc < 0.1 * total) continue;
      const score = Math.min(L, R) - 3 * C;
      if (!best || score > best.score) best = { x, score };
    }
    return best ? best.x : null;
  }
  // Segments on the same visual row are joined with two spaces (keeps "Company ... 2019 - 2021" together).
  function rows(segs) {
    const s = segs.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const out = [];
    for (const g of s) {
      const last = out[out.length - 1];
      const mid = (g.y0 + g.y1) / 2;
      if (last && mid > last.y0 && mid < last.y1) { last.items.push(g); last.y1 = Math.max(last.y1, g.y1); }
      else out.push({ y0: g.y0, y1: g.y1, h: g.h, items: [g] });
    }
    return out.map((r) => ({ y0: r.y0, y1: r.y1, h: r.h, text: r.items.sort((a, b) => a.x0 - b.x0).map((i) => i.text).join('  ') }));
  }
  function emit(rs, out) {
    let prev = null;
    for (const r of rs) {
      if (prev && r.y0 - prev.y1 > 1.0 * Math.max(r.h, prev.h)) out.push('');
      out.push(r.text); prev = r;
    }
  }
  // Left column of labels and right column of values on the same rows, e.g. "Father's Name   Md. Karim".
  // Real two-column CVs have independent line spacing, so few of their rows line up.
  function isForm(lr, rr) {
    if (lr.length < 4 || rr.length < 4) return false;
    const aligned = (a, b) => a.filter((r) => { const mid = (r.y0 + r.y1) / 2; return b.some((o) => o.y0 <= mid && mid <= o.y1); }).length / a.length;
    return aligned(lr, rr) >= 0.75 && aligned(rr, lr) >= 0.5;
  }
  // ---------------------------------------------------------------- word-level checks (same as text_extract.py)
  const meanConf = (words) => (words.length ? words.reduce((a, w) => a + w.conf, 0) / words.length : 0);
  // Share of unclear words: many of them suggest a second script (Bangla) on the page.
  const lowShare = (words) => (words.length ? words.filter((w) => w.conf < 50).length / words.length : 0);
  // Clearly read Bangla words (3+ Bangla letters, confidence 70+). Noise on an English scan gives only short scraps.
  const realBanglaWords = (words) => words.filter((w) => w.conf >= 70 && (w.text.match(/[\u0985-\u09B9\u09DC-\u09DF]/g) || []).length >= 3).length;
  // Lines read as one tall line of nonsense (two short lines stacked close, e.g. "OF" over an underlined name).
  function mergedLines(words) {
    if (!words.length) return [];
    const medH = median(words.map((w) => w.y1 - w.y0));
    const byLine = new Map();
    for (const w of words) { if (!byLine.has(w.key)) byLine.set(w.key, []); byLine.get(w.key).push(w); }
    const out = [];
    for (const [key, ws] of byLine) {
      const conf = meanConf(ws);
      const y0 = Math.min(...ws.map((w) => w.y0)), y1 = Math.max(...ws.map((w) => w.y1));
      if (conf >= 50 || (y1 - y0) < 1.6 * medH) continue;
      const pad = Math.floor(medH * 0.5);
      out.push({ key, conf, x0: Math.max(0, Math.min(...ws.map((w) => w.x0)) - pad), y0: Math.max(0, y0 - pad),
        x1: Math.max(...ws.map((w) => w.x1)) + pad, y1: y1 + pad });
    }
    return out;
  }
  function order(segs, W) {
    const split = findSplit(segs, W);
    const out = [];
    if (split == null) { emit(rows(segs), out); return { text: fixSplitCaps(out.join('\n')), columns: false }; }
    const sorted = segs.slice().sort((a, b) => a.y0 - b.y0);
    let L = [], R = [];
    const flush = () => {
      if (!L.length && !R.length) return;
      const lr = rows(L), rr = rows(R);
      if (isForm(lr, rr)) {
        // "Label      Value" rows (a form, not two columns): keep each label with its value.
        emit(rows(L.concat(R)), out); out.push('');
        L = []; R = [];
        return;
      }
      // whatever sits above the first line of the other column comes first (e.g. a name beside a photo)
      const lead = [];
      while (rr.length && lr.length && rr[0].y1 < lr[0].y0) lead.push(rr.shift());
      while (lr.length && rr.length && lr[0].y1 < rr[0].y0) lead.push(lr.shift());
      if (lead.length) { emit(lead, out); out.push(''); }
      emit(lr, out); if (lr.length && rr.length) out.push('');
      emit(rr, out); out.push('');
      L = []; R = [];
    };
    for (const s of sorted) {
      if (s.x1 <= split) L.push(s); else if (s.x0 >= split) R.push(s);
      else { flush(); emit(rows([s]), out); }
    }
    flush();
    return { text: fixSplitCaps(out.join('\n').replace(/\n{3,}/g, '\n\n')), columns: true };
  }
  // Add text found only in a second pass (big headings can be lost when a small image is enlarged).
  function mergeSegs(main, extra) {
    const added = extra.filter((e) => !main.some((m) => {
      const ix = Math.max(0, Math.min(m.x1, e.x1) - Math.max(m.x0, e.x0)), iy = Math.max(0, Math.min(m.y1, e.y1) - Math.max(m.y0, e.y0));
      // any overlap with text already read means the second pass is re-reading it (often worse): keep only text found nowhere else
      return ix > 0 && iy > 0;
    }));
    return main.concat(added);
  }
  const api = { fixSplitCaps, parseTsv, segments, order, mergeSegs, findSplit, isForm, meanConf, lowShare, realBanglaWords, mergedLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CVLayout = api;
})(typeof self !== 'undefined' ? self : this);
