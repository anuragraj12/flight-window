// Reads printed text from a photo, screenshot or scanned PDF page, entirely on the phone.
// The reader (Tesseract, ~7 MB) is served from /ocr by this app and loaded only the first time it's needed;
// after that the browser keeps it, so it also works offline.
let workerP = null;
let progressCb = null;

async function getWorker() {
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr/',
        langPath: '/ocr',
        gzip: true,
        logger: (m) => progressCb?.(m),
      });
    })().catch((e) => { workerP = null; throw e; });
  }
  return workerP;
}

// Grey-scale, stretch contrast and scale to a size the reader likes (long side ~2000 px).
function prepare(source) {
  const w = source.width, h = source.height;
  const k = Math.min(3, 2000 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const span = Math.max(1, hi - lo);
  // dark-mode screenshots (light text on dark) read better inverted
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i];
  const invert = sum / (d.length / 4) < 110;
  for (let i = 0; i < d.length; i += 4) {
    let g = ((d[i] - lo) * 255) / span;
    if (invert) g = 255 - g;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// source: a File/Blob image, or a canvas (a rendered PDF page). onProgress(0..1) is optional.
export async function readText(source, onProgress) {
  progressCb = (m) => {
    if (!onProgress) return;
    if (m.status === 'recognizing text') onProgress(0.3 + 0.7 * m.progress);
    else if (/load|initializ/.test(m.status)) onProgress(0.3 * (m.progress || 0));
  };
  const bitmap = source instanceof Blob ? await createImageBitmap(source) : source;
  const canvas = prepare(bitmap);
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas);
  return data.text || '';
}
