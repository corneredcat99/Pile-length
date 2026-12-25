/* Loads the embedded PDF and OCR libraries on first use. Nothing is fetched from the internet:
   the shared file carries them compressed; the development pages read them from vendor/. */
(function () {
  'use strict';
  const DEV = {
    pdf: 'pdfjs-dist/package/legacy/build/pdf.min.mjs', pdfworker: 'pdfjs-dist/package/legacy/build/pdf.worker.min.mjs',
    ocr: 'tesseract.js/package/dist/tesseract.esm.min.js', ocrworker: 'tesseract.js/package/dist/worker.min.js',
    ocrcore: 'tesseract.js-core/package/tesseract-core-simd-lstm.wasm.js', ocrlang: 'tesseract.js-data_eng/package/4.0.0_best_int/eng.traineddata.gz'
  };
  async function bytes(id) {
    const el = document.getElementById('vendor-' + id);
    if (!el) {
      const r = await fetch('/vendor/packages/' + DEV[id]);
      if (!r.ok) throw new Error('Library ' + id + ' is missing.');
      return new Uint8Array(await r.arrayBuffer());
    }
    const raw = Uint8Array.from(atob(el.textContent.trim()), c => c.charCodeAt(0));
    if (id === 'ocrlang') return raw;                       // the OCR worker unpacks this one itself
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const url = async id => URL.createObjectURL(new Blob([await bytes(id)], { type: 'text/javascript' }));
  let pdf = null; const ocr = [];                        // several OCR workers can run side by side
  function getPdf() {
    if (!pdf) pdf = (async () => {
      const lib = await import(await url('pdf'));
      // Pages opened from disk cannot start module workers, so pdf.js runs in the page itself.
      globalThis.pdfjsWorker = await import(await url('pdfworker'));
      return lib;
    })().catch(e => { pdf = null; throw new Error('The PDF reader could not start: ' + e.message); });
    return pdf;
  }
  let workerCode = null;
  function getOcr(slot) {
    slot = slot || 0;
    if (!ocr[slot]) ocr[slot] = (async () => {
      const m = await import(await url('ocr')), T = m.default || m;
      // Opened from disk, a worker cannot load a second script, so engine, worker and language data are joined.
      // Tesseract.js 7 mishandles in-memory language data, so its language request is answered from the embedded copy.
      if (!workerCode) workerCode = (async () => {
      const lang = await bytes('ocrlang');
      let b64 = '';
      for (let i = 0; i < lang.length; i += 30000) b64 += btoa(String.fromCharCode.apply(null, lang.subarray(i, i + 30000)));
      const answer = '\n;self.TesseractCore = TesseractCore; self.fetch = async u => { if (!String(u).includes("eng.traineddata")) throw new Error("Network access is off."); '
        + 'return new Response(Uint8Array.from(atob("' + b64 + '"), c => c.charCodeAt(0))); };\n';
      return URL.createObjectURL(new Blob([await bytes('ocrcore'), answer, await bytes('ocrworker')], { type: 'text/javascript' }));
      })();
      const workerPath = await workerCode;
      return T.createWorker('eng', 1, {
        workerPath, workerBlobURL: false, langPath: 'https://embedded.invalid', cacheMethod: 'none'
      });
    })().catch(e => { ocr[slot] = null; workerCode = null; throw new Error('The OCR engine could not start: ' + (e.message || e)); });
    return ocr[slot];
  }
  async function stopOcr() { for (const p of ocr.splice(0)) { const w = p && await p.catch(() => null); if (w) await w.terminate(); } }
  window.PLVendor = { getPdf, getOcr, stopOcr };
})();
