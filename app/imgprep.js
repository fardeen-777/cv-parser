/* Image clean-up before OCR, on a plain grey-level array (0 = black, 255 = white).
   Mirrors extraction/text_extract.py in the offline app:
   - flattenLighting: removes shadows and uneven light from phone photos and faint photocopies
   - removeLines: erases underlines and table rules (Bangla headlines are kept)
   - grainLevel / boxBlur3: smooths speckled photocopies */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- small helpers
  function resizeBilinear(src, w, h, W, H) {
    // PIL-style: pixel centres, edge clamped
    const out = new Float32Array(W * H);
    const sx = w / W, sy = h / H;
    for (let y = 0; y < H; y++) {
      let fy = (y + 0.5) * sy - 0.5; if (fy < 0) fy = 0;
      const y0 = Math.min(h - 1, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        let fx = (x + 0.5) * sx - 0.5; if (fx < 0) fx = 0;
        const x0 = Math.min(w - 1, Math.floor(fx)), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
        const a = src[y0 * w + x0], b = src[y0 * w + x1], c = src[y1 * w + x0], d = src[y1 * w + x1];
        out[y * W + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    }
    return out;
  }
  // square max/min filter, separable, edges clamped
  function rankFilter(src, w, h, k, isMax) {
    const r = k >> 1, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    const pick = isMax ? Math.max : Math.min;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let d = -r; d <= r; d++) { const xx = Math.min(w - 1, Math.max(0, x + d)); v = pick(v, src[y * w + xx]); }
      tmp[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let d = -r; d <= r; d++) { const yy = Math.min(h - 1, Math.max(0, y + d)); v = pick(v, tmp[yy * w + x]); }
      out[y * w + x] = v;
    }
    return out;
  }
  // box blur of radius r (edges clamped), applied `passes` times: close to a Gaussian
  function boxBlur(src, w, h, r, passes) {
    let a = Float32Array.from(src);
    const b = new Float32Array(w * h), n = 2 * r + 1;
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += a[y * w + Math.min(w - 1, Math.max(0, d))];
        for (let x = 0; x < w; x++) {
          b[y * w + x] = s / n;
          s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += b[Math.min(h - 1, Math.max(0, d)) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = s / n;
          s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
        }
      }
    }
    return a;
  }
  function percentile(sorted, q) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q / 100 * (sorted.length - 1))))]; }

  // ---------------------------------------------------------------- lighting
  function background(g, w, h) {
    const f = Math.max(1, Math.round(Math.max(w, h) / 400));
    const sw = Math.max(1, Math.floor(w / f)), sh = Math.max(1, Math.floor(h / f));
    const small = resizeBilinear(g, w, h, sw, sh);
    const k = 2 * Math.round(Math.max(sw, sh) / 40) + 1;
    let bg = rankFilter(small, sw, sh, k, true);
    bg = rankFilter(bg, sw, sh, k, false);
    bg = boxBlur(bg, sw, sh, Math.max(1, Math.round(k / 2)), 3);
    return resizeBilinear(bg, sw, sh, w, h);
  }
  /** Divide each pixel by the local paper brightness. Returns true when the image was changed. */
  function flattenLighting(g, w, h) {
    const bg = background(g, w, h);
    const paper = [];
    for (let i = 0; i < bg.length; i += 7) if (bg[i] >= 110) paper.push(bg[i]);
    if (paper.length < (bg.length / 7) * 0.3) return false;
    paper.sort((a, b) => a - b);
    const lo = percentile(paper, 5), hi = percentile(paper, 95);
    if (hi - lo < 25 && lo > 200) return false;
    for (let i = 0; i < g.length; i++) if (bg[i] >= 110) g[i] = Math.max(0, Math.min(255, g[i] / Math.max(bg[i], 1) * 255));
    return true;
  }
  /** Stretch so 1% darkest pixels become black and 1% lightest white. */
  function autocontrast(g) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < g.length; i++) hist[g[i] | 0]++;
    const total = g.length; let lo = 0, hi = 255, acc = 0;
    while (lo < 255 && (acc += hist[lo]) < total * 0.01) lo++;
    acc = 0; while (hi > 0 && (acc += hist[hi]) < total * 0.01) hi--;
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, (g[i] - lo) * 255 / span));
  }

  // ---------------------------------------------------------------- lines
  // keep only runs of 1s at least `len` long, along x (axis 1) or y (axis 0)
  function runOpen(mask, w, h, len, axis) {
    const out = new Uint8Array(w * h);
    const N = axis === 1 ? h : w, M = axis === 1 ? w : h;
    const at = axis === 1 ? (i, j) => i * w + j : (i, j) => j * w + i;
    for (let i = 0; i < N; i++) {
      let start = -1;
      for (let j = 0; j <= M; j++) {
        const on = j < M && mask[at(i, j)];
        if (on && start < 0) start = j;
        if (!on && start >= 0) { if (j - start >= len) for (let t = start; t < j; t++) out[at(i, t)] = 1; start = -1; }
      }
    }
    return out;
  }
  /** Erase underlines and table rules: thin, long, straight strokes. Thick bands and text stay. */
  function removeLines(g, w, h) {
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) ink[i] = g[i] < 140 ? 1 : 0;
    const run = Math.max(40, Math.floor(w / 25));
    const thick = Math.max(4, Math.round(w / 300));
    const erase = new Uint8Array(w * h);
    for (const axis of [1, 0]) {
      const lines = runOpen(ink, w, h, run, axis);
      let any = false; for (let i = 0; i < lines.length; i++) if (lines[i]) { any = true; break; }
      if (!any) continue;
      const solid = runOpen(lines, w, h, thick + 2, 1 - axis);
      const thin = new Uint8Array(w * h);
      for (let i = 0; i < thin.length; i++) thin[i] = lines[i] && !solid[i] ? 1 : 0;
      if (axis === 1) dropHeadlines(thin, ink, w, h, thick);
      const d = thick + 2;
      const cur = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!thin[i]) continue;
        let up, down;
        if (axis === 1) { up = y - d >= 0 && ink[i - d * w]; down = y + d < h && ink[i + d * w]; }
        else { up = x - d >= 0 && ink[i - d]; down = x + d < w && ink[i + d]; }
        if (!(up && down)) cur[i] = 1;   // a letter stroke crossing the rule keeps it
      }
      // include the soft grey edge of the stroke (1-2 px each side), but never darker ink
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (cur[i]) { erase[i] = 1; continue; }
        if (ink[i]) continue;
        for (const k of [1, 2]) {
          if (axis === 1 ? ((y - k >= 0 && cur[i - k * w]) || (y + k < h && cur[i + k * w]))
            : ((x - k >= 0 && cur[i - k]) || (x + k < w && cur[i + k]))) { erase[i] = 1; break; }
        }
      }
    }
    for (let i = 0; i < g.length; i++) if (erase[i]) g[i] = 255;
  }
  // Bangla letters hang from a long top bar (matra). Keep any stroke with letter ink touching most of its underside.
  function dropHeadlines(thin, ink, w, h, thick) {
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w) {
        if (!thin[y * w + x]) { x++; continue; }
        let x1 = x; while (x1 < w && thin[y * w + x1]) x1++;
        let hits = 0;
        for (let xx = x; xx < x1; xx++) {
          for (let d = 1; d < thick + 3 && y + d < h; d++) { const j = (y + d) * w + xx; if (ink[j] && !thin[j]) { hits++; break; } }
        }
        if (hits / (x1 - x) > 0.5) for (let xx = x; xx < x1; xx++) thin[y * w + xx] = 0;
        x = x1;
      }
    }
  }

  // ---------------------------------------------------------------- grain
  function boxBlur3(src, w, h) {   // 3x3 mean, edges clamped (PIL BoxBlur(1))
    return boxBlur(src, w, h, 1, 1);
  }
  /** How speckled the paper is: spread of bright pixels around their 3x3 mean (on a copy at most 1600 px wide). */
  function grainLevel(g, w, h) {
    let a = g, W = w, H = h;
    if (w > 1600) { W = 1600; H = Math.round(h * 1600 / w); a = resizeBilinear(g, w, h, W, H); }
    const m = boxBlur3(a, W, H);
    let n = 0, s = 0, s2 = 0;
    for (let i = 0; i < a.length; i++) if (m[i] > 200) { const d = a[i] - m[i]; n++; s += d; s2 += d * d; }
    if (n <= 1000) return 0;
    const mean = s / n; return Math.sqrt(Math.max(0, s2 / n - mean * mean));
  }
  const GRAIN_LIMIT = 7;

  /** The whole clean-up, in place on a Float32Array of grey levels. */
  function clean(g, w, h) {
    flattenLighting(g, w, h);
    autocontrast(g);
    removeLines(g, w, h);
    if (grainLevel(g, w, h) > GRAIN_LIMIT) { const b = boxBlur(g, w, h, 1, 2); g.set(b); }
    return g;
  }

  const api = { flattenLighting, autocontrast, removeLines, grainLevel, clean, GRAIN_LIMIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CVImg = api;
})(typeof self !== 'undefined' ? self : this);
