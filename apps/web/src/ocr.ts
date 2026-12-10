/**
 * Make It Rain — on-device screenshot reading.
 *
 * Runs entirely in the browser: the image (or a PDF rendered to images)
 * is read with Tesseract.js and the text is handed to the parser package.
 * Nothing is uploaded — the screenshot never leaves the device. The
 * Tesseract worker and language data load from a CDN on first use, so
 * reading needs network the first time; afterwards it is cached.
 * OCR on a real screenshot is still unproven — the review step exists
 * precisely so misreads can be fixed before anything is saved.
 */
import { createWorker } from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type OcrProgress = (status: string, progress: number) => void;

async function readImageBlob(blob: Blob, onProgress?: OcrProgress, upscaleImage = true): Promise<string> {
  const worker = await createWorker('eng', undefined, {
    logger: (m) => {
      if (onProgress && m.status === 'recognizing text') onProgress('Reading text…', m.progress);
    },
  });
  try {
    onProgress?.('Reading text…', 0);
    const { data } = await Promise.race([
      worker.recognize(upscaleImage ? await upscale(blob) : blob),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 60000),
      ),
    ]);
    let text = data.text ?? '';
    // Trip Details pages are tiny type in a small document — if the
    // full read missed the table, crop the document band and retry.
    if (/Operates:/i.test(text) && text.length < 1200) {
      const cropped = await cropBand(blob);
      if (cropped) {
        const { data: cropData } = await worker.recognize(cropped);
        if ((cropData.text ?? '').length > text.length) text = cropData.text;
      }
    }
    // ETD badges are white text on a bright green pill — full-page OCR
    // skips them. Find the green pills, crop and read each one, and
    // append the values for the parser to assign to legs in order.
    if (!/CR\s*\/\s*TFP/i.test(text) && /Trip Pool|Layovers/i.test(text)) {
      const cropped = await cropBand(blob);
      if (cropped) {
        const { data: cropData } = await worker.recognize(cropped);
        if (cropData.text) text = cropData.text + '\n' + text;
      }
    }
    if (!/ETD/i.test(text)) {
      const badges = await readBadges(blob, worker);
      if (badges.length > 0) text += '\n' + badges.join('\n');
    }
    return text;
  } catch (err) {
    if (err instanceof Error && err.message === 'timeout') {
      throw new Error("That one took too long to read — skipped. If it's a trip screenshot, try again.");
    }
    throw new Error(
      'Could not read that image file. If it came from Photos as HEIC, screenshot it or export it as JPG/PNG and try again.',
    );
  } finally {
    await worker.terminate();
  }
}

async function cropBand(blob: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width * 2;
    canvas.height = Math.round(bitmap.height * 0.26) * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, bitmap.height * 0.06, bitmap.width, bitmap.height * 0.26, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } catch { return null; }
}

/**
 * Find green ETD pills in the image, crop each one, and read it.
 * Returns lines like "ETD: +6:22" in top-to-bottom order.
 */
async function readBadges(
  blob: Blob,
  worker: Awaited<ReturnType<typeof createWorker>>,
): Promise<string[]> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(bitmap, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const isGreen = (x: number, y: number) => {
      const i = (y * width + x) * 4;
      return data[i + 1] > 120 && data[i + 1] > data[i] + 30 && data[i + 1] > data[i + 2] + 30;
    };
    // Cluster green rows into bands (one pill per band).
    const bands: { minX: number; maxX: number; minY: number; maxY: number }[] = [];
    let current: (typeof bands)[number] | null = null;
    for (let y = 0; y < height; y++) {
      let minX = Infinity;
      let maxX = -Infinity;
      for (let x = 0; x < width; x++) {
        if (isGreen(x, y)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (maxX - minX > 40) {
        if (current && y - current.maxY <= 10) {
          current.maxY = y;
          current.minX = Math.min(current.minX, minX);
          current.maxX = Math.max(current.maxX, maxX);
        } else {
          if (current) bands.push(current);
          current = { minX, maxX, minY: y, maxY: y };
        }
      }
    }
    if (current) bands.push(current);

    const lines: string[] = [];
    for (const band of bands.slice(0, 8)) {
      const pad = 14;
      const sx = Math.max(0, band.minX - pad);
      const sy = Math.max(0, band.minY - pad);
      const sw = Math.min(width - sx, band.maxX - band.minX + pad * 2);
      const sh = Math.min(height - sy, band.maxY - band.minY + pad * 2);
      const crop = document.createElement('canvas');
      crop.width = sw * 4;
      crop.height = sh * 4;
      const cctx = crop.getContext('2d');
      if (!cctx) continue;
      cctx.imageSmoothingEnabled = true;
      cctx.imageSmoothingQuality = 'high';
      cctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
      const cropBlob = await new Promise<Blob | null>((resolve) =>
        crop.toBlob(resolve, 'image/png'),
      );
      if (!cropBlob) continue;
      const { data: badgeData } = await worker.recognize(cropBlob);
      const m = (badgeData.text ?? '').match(/\+?\s*(\d{1,2}):(\d{2})/);
      if (m) lines.push(`ETD: +${m[1]}:${m[2]}`);
    }
    return lines;
  } catch {
    return [];
  }
}

/**
 * Phone screenshots are ~1290px wide; the small gray labels (CR/TFP,
 * ETD badges) read far better at 2x. Upscale anything under 2000px.
 */
async function upscale(blob: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(blob);
    const maxDim = Math.max(bitmap.width, bitmap.height);
    if (maxDim > 2400) {
      // Big camera photos crawl through OCR; shrink to screenshot size.
      const scale = 2400 / maxDim;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b ?? blob), 'image/png'),
      );
    }
    if (bitmap.width >= 2000) return blob;
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width * scale;
    canvas.height = bitmap.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b ?? blob), 'image/png'),
    );
  } catch {
    return blob;
  }
}

/** Read a screenshot image file (jpg/png/webp) into OCR text. */
export async function readImageFile(
  file: File,
  onProgress?: OcrProgress,
  upscaleImage = true,
): Promise<string> {
  onProgress?.('Loading reader…', 0);
  return readImageBlob(file, onProgress, upscaleImage);
}

/** Read a PDF paystub/roster: render each page to an image, OCR it, join. */
export async function readPdfFile(file: File, onProgress?: OcrProgress): Promise<string> {
  onProgress?.('Opening PDF…', 0);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(`Reading page ${p} of ${pdf.numPages}…`, (p - 1) / pdf.numPages);
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not render the PDF page.');
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not render the PDF page.');
    pages.push(await readImageBlob(blob, onProgress));
  }
  return pages.join('\n');
}

/** Read a screenshot or PDF file into OCR text, by extension. */
export async function readFile(
  file: File,
  onProgress?: OcrProgress,
  upscaleImage = true,
): Promise<string> {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    return readPdfFile(file, onProgress);
  }
  return readImageFile(file, onProgress, upscaleImage);
}
