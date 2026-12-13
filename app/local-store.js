// Download (zip) version only. Gives the CV Parser the same storage API it uses on claude.ai,
// but keeps everything in this browser's own storage (IndexedDB), and loads the OCR files from disk
// so the page works when opened straight from a folder (file://).
(function () {
  'use strict';
  const DB_NAME = 'cv-parser-local', VER = 1;
  let dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, VER);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs'); if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('This browser does not allow saving here.'));
      r.onblocked = () => rej(new Error('Close other CV Parser tabs and reload.'));
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode); const st = t.objectStore(store);
      let out; Promise.resolve(fn(st)).then((v) => { out = v; });
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Saving was cancelled.'));
    });
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const clone = (v) => JSON.parse(JSON.stringify(v));

  // ---------------------------------------------------------------- db: doc(path).set/delete, collection(name).onSnapshot
  const cache = new Map();            // path -> data
  let loaded = null;
  const listeners = new Map();        // collection -> [cb]
  function load() {
    if (!loaded) loaded = tx('docs', 'readonly', (st) => new Promise((res) => {
      const r = st.openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { cache.set(c.key, c.value); c.continue(); } else res(); };
    }));
    return loaded;
  }
  function emit(coll, changes) {
    for (const cb of listeners.get(coll) || []) {
      try { cb({ docChanges: () => changes, metadata: { fromCache: false } }); } catch (e) { console.error(e); }
    }
  }
  const snapDoc = (path, data) => ({ id: path.split('/').slice(1).join('/'), data: () => clone(data) });
  const db = {
    doc(path) {
      const coll = path.split('/')[0];
      return {
        async set(v) {
          const data = clone(v); await load();
          const had = cache.has(path);
          await tx('docs', 'readwrite', (st) => req(st.put(data, path)));
          cache.set(path, data);
          emit(coll, [{ type: had ? 'modified' : 'added', doc: snapDoc(path, data) }]);
        },
        async get() { await load(); const v = cache.get(path); return { exists: v !== undefined, id: path.split('/')[1], data: () => (v === undefined ? undefined : clone(v)) }; },
        async delete() {
          await load();
          await tx('docs', 'readwrite', (st) => req(st.delete(path)));
          if (cache.has(path)) { const old = cache.get(path); cache.delete(path); emit(coll, [{ type: 'removed', doc: snapDoc(path, old) }]); }
        },
      };
    },
    collection(coll) {
      return {
        onSnapshot(cb, onErr) {
          if (!listeners.has(coll)) listeners.set(coll, []);
          listeners.get(coll).push(cb);
          load().then(() => {
            const changes = [...cache].filter(([k]) => k.startsWith(coll + '/')).map(([k, v]) => ({ type: 'added', doc: snapDoc(k, v) }));
            cb({ docChanges: () => changes, metadata: { fromCache: false } });
          }).catch((e) => { if (onErr) onErr(e); });
          return () => { const a = listeners.get(coll) || []; const i = a.indexOf(cb); if (i >= 0) a.splice(i, 1); };
        },
      };
    },
  };

  // ---------------------------------------------------------------- assets (copies of the original files)
  const uid = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const assets = {
    async upload(blob) { const id = uid(); const buf = await blob.arrayBuffer(); await tx('assets', 'readwrite', (st) => req(st.put({ type: blob.type || '', buf }, id))); return { id }; },
    async delete(id) { await tx('assets', 'readwrite', (st) => req(st.delete(id))); },
  };
  async function assetBlob(id) {
    const v = await tx('assets', 'readonly', (st) => req(st.get(id)));
    return v ? new Blob([v.buf], { type: v.type }) : null;
  }

  // ---------------------------------------------------------------- downloads
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  };

  // ---------------------------------------------------------------- OCR files from disk
  // Browsers won't start a worker from a file:// address, so the worker, the OCR engine and the language
  // data are shipped as .js files that hold their text; the worker is then started from that text.
  window.__CV_SRC = window.__CV_SRC || {};
  const base = document.currentScript ? new URL('.', document.currentScript.src).href : '';
  const loading = {};
  function need(key, file) {
    if (window.__CV_SRC[key]) return Promise.resolve();
    if (!loading[key]) loading[key] = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = base + file;
      s.onload = () => (window.__CV_SRC[key] ? res() : rej(new Error('Could not load ' + file)));
      s.onerror = () => { delete loading[key]; rej(new Error('Missing file: app/' + file + '. Unzip the whole folder and open CV-Parser.html from inside it.')); };
      document.head.appendChild(s);
    });
    return loading[key];
  }
  const simd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (_) { return false; } };
  async function ocrOptions(lang) {
    if (typeof WebAssembly === 'undefined') throw new Error('This browser is too old to read scanned CVs. Use a current Chrome, Edge or Firefox.');
    const langs = String(lang).split('+');
    const coreKey = simd() ? 'core_simd' : 'core';
    await Promise.all([need('worker', 'ocr/worker-src.js'), need(coreKey, coreKey === 'core_simd' ? 'ocr/core-simd-src.js' : 'ocr/core-src.js'), ...langs.map((l) => need('lang_' + l, 'ocr/lang-' + l + '.js'))]);
    const langData = {}; for (const l of langs) langData[l] = window.__CV_SRC['lang_' + l];
    // The OCR engine is put inside the worker itself (a worker started this way may not load other files),
    // so the engine's own load request is skipped.
    const shim = `self.__CV_LANG=${JSON.stringify(langData)};
const _imp=self.importScripts.bind(self);
self.importScripts=(...u)=>{const r=u.filter((x)=>!/tesseract-core/.test(String(x)));if(r.length)_imp(...r);};
const _f=self.fetch?self.fetch.bind(self):null;
self.fetch=async(url,o)=>{const m=/([a-z_]+)\\.traineddata(\\.gz)?$/.exec(String(url));
if(m&&self.__CV_LANG[m[1]]){const b=atob(self.__CV_LANG[m[1]]);const a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return new Response(a);}
return _f(url,o);};\n`;
    const workerUrl = URL.createObjectURL(new Blob([window.__CV_SRC[coreKey], ';\n', shim, window.__CV_SRC.worker], { type: 'text/javascript' }));
    return { workerPath: workerUrl, corePath: 'local-core', langPath: 'local-lang', workerBlobURL: false, gzip: true, cacheMethod: 'none' };
  }

  // Ask the browser not to clear this storage when disk space runs low.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) {}

  window.CV_LOCAL = { assetBlob, ocrOptions };
  window.claude = window.claude || {
    use: async (k) => {
      if (k === 'db') { await idb(); return db; }
      if (k === 'assets') { await idb(); return assets; }
      if (k === 'downloads') return downloads;
      throw Object.assign(new Error('Not available offline'), { code: 'unavailable' });
    },
  };
})();
