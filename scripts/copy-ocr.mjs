// Copies the on-device text reader (Tesseract) into public/ocr so the app serves it itself:
// nothing about a ticket photo ever leaves the phone, and it works offline after first use.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
const out = 'public/ocr';
mkdirSync(out, { recursive: true });
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];
for (const [src, dst] of files) {
  if (!existsSync(src)) { console.error(`missing ${src} — run npm install`); process.exit(1); }
  copyFileSync(src, `${out}/${dst}`);
}
console.log(`OCR files copied to ${out}`);
