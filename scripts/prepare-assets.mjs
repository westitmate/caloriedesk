import { copyFile, mkdir } from 'node:fs/promises';

const ocrDirectory = new URL('../public/ocr/', import.meta.url);
const dependencyDirectory = new URL('../node_modules/', import.meta.url);
const files = {
  'tesseract.min.js': 'tesseract.js/dist/tesseract.min.js',
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
};

await mkdir(ocrDirectory, { recursive: true });
await Promise.all(Object.entries(files).map(([name, source]) =>
  copyFile(new URL(source, dependencyDirectory), new URL(name, ocrDirectory))
));
