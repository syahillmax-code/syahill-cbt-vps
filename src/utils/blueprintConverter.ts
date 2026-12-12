import html2canvas from 'html2canvas';
import mammoth from 'mammoth';

export interface CompressedBlueprintImage {
  blob: Blob;
  fileName: string;
  originalBytes: number;
  compressedBytes: number;
}

export interface ConvertedDocxPage {
  blob: Blob;
  fileName: string;
  pageNumber: number;
}

export interface ConvertedDocxResult {
  pages: ConvertedDocxPage[];
  totalCompressedBytes: number;
}

const BLUEPRINT_DOC_WIDTH_PX = 900;
const BLUEPRINT_A4_RATIO = 1.4142; // 297 / 210
const BLUEPRINT_MAX_IMAGE_WIDTH = 1200;
const BLUEPRINT_IMAGE_TARGET_BYTES = 250 * 1024;
const MAX_DOCX_PAGES = 30;

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Gagal menghasilkan file gambar JPEG.'));
        },
        mimeType,
        quality
      );
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      const [, base64Part = ''] = dataUrl.split(',');
      const binary = atob(base64Part);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      resolve(new Blob([bytes], { type: mimeType }));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Gagal mengonversi kanvas ke JPEG.'));
    }
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal membaca file gambar kisi-kisi.'));
    img.src = src;
  });
}

/**
 * Mengompres file gambar kisi-kisi (JPG/PNG/WebP) di browser menjadi JPEG ringan:
 * - Lebar maksimal 1200px
 * - Format image/jpeg kualitas awal 0.75 (latar belakang putih agar PNG transparan rapi)
 * - Jika masih > 250 KB, turunkan kualitas secara bertahap agar ukuran sangat ringan & teks tetap tajam
 */
export async function compressBlueprintImageToJpeg(
  file: File,
  maxWidth = BLUEPRINT_MAX_IMAGE_WIDTH,
  initialQuality = 0.75
): Promise<CompressedBlueprintImage> {
  const baseName = (file.name || `kisi_kisi_${Date.now()}`)
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 60);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const origW = img.naturalWidth || img.width || maxWidth;
    const origH = img.naturalHeight || img.height || maxWidth;

    const scale = origW > maxWidth ? maxWidth / origW : 1;
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung kompresi gambar Canvas.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const qualityCandidates = [initialQuality, 0.68, 0.62];
    let bestBlob: Blob | null = null;
    for (const q of qualityCandidates) {
      const candidate = await canvasToBlobAsync(canvas, 'image/jpeg', q);
      bestBlob = candidate;
      if (candidate.size <= BLUEPRINT_IMAGE_TARGET_BYTES) {
        break;
      }
    }

    if (!bestBlob) {
      throw new Error('Gagal mengompres file gambar.');
    }

    return {
      blob: bestBlob,
      fileName: `${baseName || 'kisi_kisi'}.jpg`,
      originalBytes: file.size,
      compressedBytes: bestBlob.size,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getIsolatedDocxStylesCss(): string {
  return `
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
      font-family: Arial, "Segoe UI", Helvetica, sans-serif !important;
    }
    #syahill-docx-render-root {
      box-sizing: border-box !important;
      width: ${BLUEPRINT_DOC_WIDTH_PX}px !important;
      padding: 44px 48px !important;
      background: #ffffff !important;
      color: #0f172a !important;
      font-family: Arial, "Segoe UI", Helvetica, sans-serif !important;
      font-size: 14px !important;
      line-height: 1.55 !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }
    #syahill-docx-render-root * {
      box-sizing: border-box !important;
    }
    #syahill-docx-render-root h1 {
      font-size: 22px !important;
      font-weight: 700 !important;
      margin: 0 0 12px 0 !important;
      color: #0f172a !important;
      line-height: 1.3 !important;
    }
    #syahill-docx-render-root h2 {
      font-size: 18px !important;
      font-weight: 700 !important;
      margin: 16px 0 10px 0 !important;
      color: #0f172a !important;
      line-height: 1.35 !important;
    }
    #syahill-docx-render-root h3, #syahill-docx-render-root h4 {
      font-size: 15px !important;
      font-weight: 700 !important;
      margin: 12px 0 8px 0 !important;
      color: #1e293b !important;
    }
    #syahill-docx-render-root p {
      margin: 0 0 9px 0 !important;
      color: #0f172a !important;
    }
    #syahill-docx-render-root ul, #syahill-docx-render-root ol {
      margin: 0 0 10px 0 !important;
      padding-left: 24px !important;
    }
    #syahill-docx-render-root li {
      margin-bottom: 4px !important;
    }
    #syahill-docx-render-root table {
      width: 100% !important;
      border-collapse: collapse !important;
      margin: 12px 0 16px 0 !important;
      font-size: 13px !important;
      table-layout: auto !important;
      background: #ffffff !important;
    }
    #syahill-docx-render-root th,
    #syahill-docx-render-root td {
      border: 1px solid #475569 !important;
      padding: 7px 9px !important;
      vertical-align: top !important;
      text-align: left !important;
      color: #0f172a !important;
      background: #ffffff !important;
    }
    #syahill-docx-render-root th {
      background: #f1f5f9 !important;
      font-weight: 700 !important;
    }
    #syahill-docx-render-root tr:first-child td {
      font-weight: 600;
    }
    #syahill-docx-render-root img {
      max-width: 100% !important;
      height: auto !important;
      display: inline-block !important;
      margin: 6px 0 !important;
    }
    #syahill-docx-render-root hr {
      border: 0 !important;
      border-top: 1px solid #cbd5e1 !important;
      margin: 14px 0 !important;
    }
  `;
}

async function waitForImagesInElement(container: HTMLElement): Promise<void> {
  const images = Array.from(container.querySelectorAll('img'));
  if (images.length === 0) return;
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 4000);
        })
    )
  );
}

function collectSafeBreakPointsY(container: HTMLElement, scaleY: number): number[] {
  const containerRect = container.getBoundingClientRect();
  const points = new Set<number>();
  const nodes = container.querySelectorAll('p, tr, li, h1, h2, h3, h4, table, hr, blockquote');
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    const bottomY = Math.round((rect.bottom - containerRect.top) * scaleY);
    if (bottomY > 0) {
      points.add(bottomY);
    }
  });
  return Array.from(points).sort((a, b) => a - b);
}

/**
 * Mengonversi dokumen Word (.docx) menjadi 1 atau beberapa gambar JPEG terkompresi (kualitas 0.78)
 * berukuran lebar standar A4 di sisi browser menggunakan mammoth + html2canvas.
 */
export async function convertDocxToCompressedJpgPages(
  file: File,
  onProgress?: (stage: string) => void
): Promise<ConvertedDocxResult> {
  onProgress?.('Mengonversi dokumen Word ke gambar terkompresi...');

  const arrayBuffer = await file.arrayBuffer();
  const mammothResult = await mammoth.convertToHtml({ arrayBuffer });
  const rawHtml = (mammothResult.value || '').trim();

  if (!rawHtml) {
    throw new Error(
      'Dokumen Word tampak kosong atau tidak memiliki teks/tabel yang dapat dikonversi.'
    );
  }

  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-blueprint-render', 'true');
  styleEl.textContent = getIsolatedDocxStylesCss();
  document.head.appendChild(styleEl);

  const container = document.createElement('div');
  container.id = 'syahill-docx-render-root';
  container.style.position = 'fixed';
  container.style.left = '-12000px';
  container.style.top = '0';
  container.style.width = `${BLUEPRINT_DOC_WIDTH_PX}px`;
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#0f172a';
  container.style.zIndex = '-1';
  container.style.pointerEvents = 'none';
  container.innerHTML = rawHtml;
  document.body.appendChild(container);

  try {
    await waitForImagesInElement(container);
    // Beri 1 frame layout settle agar tinggi tabel & teks akurat
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

    const renderScale = 1.3333; // 900 * 1.3333 ≈ 1200px lebar akhir yang sangat tajam
    const safeBreaks = collectSafeBreakPointsY(container, renderScale);

    const fullCanvas = await html2canvas(container, {
      backgroundColor: '#ffffff',
      scale: renderScale,
      useCORS: true,
      allowTaint: false,
      logging: false,
      width: BLUEPRINT_DOC_WIDTH_PX,
      windowWidth: BLUEPRINT_DOC_WIDTH_PX,
      onclone: (clonedDoc) => {
        // Hapus stylesheet eksternal / Tailwind v4 (oklch/oklab) di DOM kloning agar html2canvas tidak error
        clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach((el) => el.remove());
        clonedDoc.querySelectorAll('style').forEach((el) => {
          if (el.getAttribute('data-blueprint-render') !== 'true') {
            el.remove();
          }
        });
        const clonedRoot = clonedDoc.getElementById('syahill-docx-render-root');
        if (clonedRoot) {
          clonedRoot.style.position = 'static';
          clonedRoot.style.left = '0';
          clonedRoot.style.top = '0';
          clonedRoot.style.visibility = 'visible';
        }
      },
    });

    const fullWidth = fullCanvas.width;
    const fullHeight = fullCanvas.height;
    if (fullWidth === 0 || fullHeight === 0) {
      throw new Error('Gagal merender halaman dokumen Word.');
    }

    const targetPageWidth = Math.min(BLUEPRINT_MAX_IMAGE_WIDTH, fullWidth);
    const widthScale = targetPageWidth / fullWidth;
    const a4FullHeightPx = Math.round(fullWidth * BLUEPRINT_A4_RATIO);
    const continuationTopMarginSrcPx = Math.round(32 * renderScale);
    const continuationBottomMarginSrcPx = Math.round(32 * renderScale);

    // Hitung potongan vertikal per halaman tanpa memotong baris teks / baris tabel di tengah
    const slices: Array<{ startY: number; height: number; isContinuation: boolean }> = [];
    let cursorY = 0;
    let pageIdx = 0;

    while (cursorY < fullHeight && pageIdx < MAX_DOCX_PAGES) {
      const isContinuation = pageIdx > 0;
      const availableContentHeight = isContinuation
        ? Math.max(400, a4FullHeightPx - continuationTopMarginSrcPx - continuationBottomMarginSrcPx)
        : a4FullHeightPx;

      const remaining = fullHeight - cursorY;
      if (remaining <= availableContentHeight + 40) {
        slices.push({
          startY: cursorY,
          height: remaining,
          isContinuation,
        });
        cursorY = fullHeight;
        break;
      }

      const idealEndY = cursorY + availableContentHeight;
      const minAcceptableEndY = cursorY + Math.round(availableContentHeight * 0.65);

      let chosenEndY = idealEndY;
      for (let i = safeBreaks.length - 1; i >= 0; i--) {
        const candidateY = safeBreaks[i];
        if (candidateY <= idealEndY && candidateY >= minAcceptableEndY) {
          chosenEndY = candidateY + 2;
          break;
        }
      }

      const sliceHeight = Math.max(120, Math.min(fullHeight - cursorY, chosenEndY - cursorY));
      slices.push({
        startY: cursorY,
        height: sliceHeight,
        isContinuation,
      });

      cursorY += sliceHeight;
      pageIdx += 1;
    }

    const baseName = (file.name || `kisi_kisi_${Date.now()}`)
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 50);

    const pages: ConvertedDocxPage[] = [];
    let totalCompressedBytes = 0;

    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      onProgress?.(
        `Mengonversi dokumen Word ke gambar terkompresi (Halaman ${i + 1} dari ${slices.length})...`
      );

      const topPadOut = slice.isContinuation
        ? Math.round(continuationTopMarginSrcPx * widthScale)
        : 0;
      const bottomPadOut = Math.round(continuationBottomMarginSrcPx * widthScale);
      const drawHeightOut = Math.max(1, Math.round(slice.height * widthScale));
      const pageCanvasHeight = drawHeightOut + topPadOut + (i < slices.length - 1 ? bottomPadOut : 0);

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = targetPageWidth;
      pageCanvas.height = pageCanvasHeight;

      const pCtx = pageCanvas.getContext('2d');
      if (!pCtx) {
        throw new Error('Gagal membuat kanvas halaman gambar.');
      }

      pCtx.fillStyle = '#FFFFFF';
      pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      pCtx.imageSmoothingEnabled = true;
      pCtx.imageSmoothingQuality = 'high';
      pCtx.drawImage(
        fullCanvas,
        0,
        slice.startY,
        fullWidth,
        slice.height,
        0,
        topPadOut,
        targetPageWidth,
        drawHeightOut
      );

      const blob = await canvasToBlobAsync(pageCanvas, 'image/jpeg', 0.78);
      totalCompressedBytes += blob.size;
      pages.push({
        blob,
        fileName: `${baseName || 'kisi_kisi'}_hal_${i + 1}.jpg`,
        pageNumber: i + 1,
      });
    }

    return {
      pages,
      totalCompressedBytes,
    };
  } finally {
    container.remove();
    styleEl.remove();
  }
}
