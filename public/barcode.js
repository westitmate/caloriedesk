'use strict';

const barcodeDialog = byId('barcode-dialog');
const barcodeForm = byId('barcode-form');
const portionForm = byId('barcode-portion');
const barcodeStatus = byId('barcode-status');
const cameraButton = byId('barcode-camera');
const barcodeVideo = byId('barcode-video');
const barcodeLabelFallback = byId('barcode-label-fallback');
let barcodeRequest = null;
let barcodeProduct = null;
let cameraRun = null;

function clearBarcodeLookup() {
  barcodeRequest?.abort();
  barcodeRequest = null;
  barcodeProduct = null;
  portionForm.hidden = true;
  barcodeLabelFallback.hidden = true;
  barcodeStatus.textContent = '';
}

function stopBarcodeCamera() {
  cameraRun = null;
  barcodeVideo.srcObject?.getTracks().forEach(track => track.stop());
  barcodeVideo.srcObject = null;
  barcodeVideo.hidden = true;
  cameraButton.textContent = 'Scan with camera';
}

byId('open-barcode').addEventListener('click', () => {
  foodDialog.close();
  barcodeForm.reset();
  clearBarcodeLookup();
  barcodeDialog.showModal();
  barcodeForm.elements.code.focus();
  optionalFeatures().then(features => {
    byId('fatsecret-terms').hidden = !features.australianLookup;
  });
});
barcodeLabelFallback.addEventListener('click', () => openPhotoTool(barcodeDialog, true));
byId('close-barcode').addEventListener('click', () => returnToFood(barcodeDialog));
barcodeDialog.addEventListener('cancel', event => {
  event.preventDefault();
  returnToFood(barcodeDialog);
});
barcodeDialog.addEventListener('close', () => {
  if (barcodeDialog.open) return;
  clearBarcodeLookup();
  stopBarcodeCamera();
});
barcodeForm.elements.code.addEventListener('input', clearBarcodeLookup);
barcodeForm.addEventListener('submit', async event => {
  event.preventDefault();
  clearBarcodeLookup();
  stopBarcodeCamera();
  const request = new AbortController();
  barcodeRequest = request;
  barcodeStatus.textContent = 'Looking up product…';
  try {
    const response = await fetch(apiUrl('/api/barcode/' + barcodeForm.elements.code.value), { signal: request.signal });
    const data = await response.json();
    if (barcodeRequest !== request || !barcodeDialog.open) return;
    if (!response.ok) {
      barcodeStatus.textContent = data.error ?? 'Product lookup failed.';
      barcodeLabelFallback.hidden = false;
      return;
    }
    if (data.source === 'fatsecret') {
      barcodeStatus.textContent = data.product + ' · Match from FatSecret Australia. Scan the package label to log its nutrition.';
      barcodeLabelFallback.hidden = false;
      return;
    }
    barcodeProduct = data;
    byId('barcode-product').textContent = data.food;
    barcodeStatus.textContent = number.format(Math.round(data.calories)) + ' kcal per 100 g or 100 mL';
    portionForm.reset();
    portionForm.elements.amount.value = '100';
    portionForm.hidden = false;
    renderBarcodePortion();
    portionForm.elements.amount.focus();
  } catch {
    if (barcodeRequest === request && barcodeDialog.open) {
      barcodeStatus.textContent = 'Product lookup is unavailable. You can scan the nutrition label.';
      barcodeLabelFallback.hidden = false;
    }
  } finally {
    if (barcodeRequest === request) barcodeRequest = null;
  }
});

function renderBarcodePortion() {
  const amount = portionForm.elements.amount;
  amount.setCustomValidity('');
  if (!barcodeProduct || !amount.validity.valid) {
    byId('barcode-total').textContent = '';
    return;
  }
  const portion = portionOf(barcodeProduct, amount.valueAsNumber / 100);
  amount.setCustomValidity(validPortion(portion) ? '' : 'This portion exceeds the diary limit.');
  byId('barcode-total').textContent = amount.validity.valid ? number.format(portion.calories) + ' kcal for this portion' : '';
  return portion;
}

portionForm.elements.amount.addEventListener('input', renderBarcodePortion);
portionForm.addEventListener('submit', event => {
  event.preventDefault();
  const portion = renderBarcodePortion();
  if (portionForm.reportValidity() && portion) {
    if (!foodForm.elements.food.value.trim()) foodForm.elements.food.value = barcodeProduct.food;
    setFoodCalories(barcodeDialog, portion.calories, barcodeProduct.food, portion.macros);
  }
});

cameraButton.hidden = !('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia);
cameraButton.addEventListener('click', async () => {
  if (cameraRun) {
    stopBarcodeCamera();
    barcodeStatus.textContent = '';
    return;
  }
  clearBarcodeLookup();
  const run = {};
  cameraRun = run;
  cameraButton.textContent = 'Stop camera';
  barcodeStatus.textContent = 'Starting camera…';
  try {
    const formats = (await BarcodeDetector.getSupportedFormats())
      .filter(format => ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'].includes(format));
    if (cameraRun !== run) return;
    if (!formats.length) throw new Error('No supported barcode formats.');
    const detector = new BarcodeDetector({ formats });
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    if (cameraRun !== run || !barcodeDialog.open) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    barcodeVideo.srcObject = stream;
    barcodeVideo.hidden = false;

    const [track] = stream.getVideoTracks();
    if (track?.getCapabilities?.().focusMode?.includes('continuous')) {
      const constraints = track.getConstraints();
      track.applyConstraints({
        ...constraints,
        advanced: [...(constraints.advanced ?? []), { focusMode: 'continuous' }],
      }).catch(() => {}); // Devices can decline autofocus while still supplying usable video.
    }
    await barcodeVideo.play();
    if (cameraRun !== run) return;
    barcodeStatus.textContent = 'Hold the barcode steady. If it looks blurry, move the pack back until the lines are sharp.';
    const started = performance.now();
    while (cameraRun === run && barcodeDialog.open && performance.now() - started < 30000) {
      const results = await detector.detect(barcodeVideo);
      if (cameraRun !== run || !barcodeDialog.open) return;
      const code = results.find(item => /^\d{8,14}$/.test(item.rawValue))?.rawValue;
      if (code) {
        barcodeForm.elements.code.value = code;
        barcodeForm.requestSubmit();
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 160));
    }
    if (cameraRun === run) barcodeStatus.textContent = 'No barcode was detected. Scan again or enter the number.';
  } catch {
    if (cameraRun === run) barcodeStatus.textContent = 'Camera scanning is unavailable. Enter the barcode number.';
  } finally {
    if (cameraRun === run) stopBarcodeCamera();
  }
});
