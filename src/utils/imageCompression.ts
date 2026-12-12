/**
 * Kompresi gambar otomatis di browser menggunakan HTML5 <canvas>:
 * - Rasio aspek asli dipertahankan, lebar maksimal 1200px agar teks/rumus tetap tajam
 * - Jika ukuran asli <= 200 KB, langsung digunakan tanpa menurunkan kualitas
 * - Jika > 200 KB, kualitas WebP/JPEG disesuaikan bertahap (0.85 -> 0.70)
 *   untuk mencapai rentang ukuran ideal 200 KB – 500 KB.
 */

const DEFAULT_MAX_WIDTH = 1200;
const MIN_TARGET_BYTES = 200 * 1024;
const MAX_TARGET_BYTES = 500 * 1024;
const QUALITY_STEPS = [0.85, 0.8, 0.75, 0.7];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memproses gambar.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) {
        resolve(reader.result);
      } else {
        reject(new Error('File gambar kosong atau tidak terbaca.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      resolve(dataUrlToBlob(dataUrl));
    } catch {
      resolve(null);
    }
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64Part = ''] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64Part);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal mengonversi gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal mengonversi gambar.'));
    reader.readAsDataURL(blob);
  });
}

async function renderAndCompressImageSource(
  src: string,
  originalSizeBytes: number,
  maxWidth = DEFAULT_MAX_WIDTH
): Promise<{ blob: Blob; ext: string } | null> {
  try {
    const img = await loadImage(src);
    const origWidth = img.naturalWidth || img.width || maxWidth;
    const origHeight = img.naturalHeight || img.height || maxWidth;

    const scale = origWidth > maxWidth ? maxWidth / origWidth : 1;
    const targetWidth = Math.max(1, Math.round(origWidth * scale));
    const targetHeight = Math.max(1, Math.round(origHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // Try WebP first across quality steps 0.85 -> 0.70
    let bestWebp: Blob | null = null;
    for (const q of QUALITY_STEPS) {
      const candidate = await canvasToBlob(canvas, 'image/webp', q);
      if (candidate && candidate.type === 'image/webp') {
        bestWebp = candidate;
        if (candidate.size <= MAX_TARGET_BYTES) {
          return { blob: candidate, ext: 'webp' };
        }
      } else {
        break;
      }
    }

    if (bestWebp && bestWebp.size < originalSizeBytes) {
      return { blob: bestWebp, ext: 'webp' };
    }

    // Fallback to JPEG with white background
    const jpegCanvas = document.createElement('canvas');
    jpegCanvas.width = targetWidth;
    jpegCanvas.height = targetHeight;
    const jCtx = jpegCanvas.getContext('2d');
    if (!jCtx) {
      return bestWebp ? { blob: bestWebp, ext: 'webp' } : null;
    }
    jCtx.fillStyle = '#FFFFFF';
    jCtx.fillRect(0, 0, targetWidth, targetHeight);
    jCtx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let bestJpeg: Blob | null = null;
    for (const q of QUALITY_STEPS) {
      const candidate = await canvasToBlob(jpegCanvas, 'image/jpeg', q);
      if (candidate) {
        bestJpeg = candidate;
        if (candidate.size <= MAX_TARGET_BYTES) {
          return { blob: candidate, ext: 'jpg' };
        }
      }
    }

    if (bestWebp && (!bestJpeg || bestWebp.size <= bestJpeg.size)) {
      return { blob: bestWebp, ext: 'webp' };
    }
    if (bestJpeg) {
      return { blob: bestJpeg, ext: 'jpg' };
    }
    return null;
  } catch {
    return null;
  }
}

export async function compressFileForUpload(
  file: File,
  maxWidth = DEFAULT_MAX_WIDTH
): Promise<{ blob: Blob; fileName: string }> {
  if (file.type === 'image/svg+xml' || file.size <= MIN_TARGET_BYTES) {
    return { blob: file, fileName: file.name || `soal_img_${Date.now()}.png` };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const compressed = await renderAndCompressImageSource(objectUrl, file.size, maxWidth);
    if (compressed && compressed.blob.size < file.size) {
      const baseName = (file.name || `soal_img_${Date.now()}`).replace(/\.[^.]+$/, '');
      return {
        blob: compressed.blob,
        fileName: `${baseName}.${compressed.ext}`,
      };
    }
    return { blob: file, fileName: file.name || `soal_img_${Date.now()}.png` };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressBannerImageForUpload(
  file: File,
  maxWidth = 1280,
  quality = 0.85
): Promise<{ blob: Blob; fileName: string }> {
  const baseName = (file.name || `banner_mapel_${Date.now()}`).replace(/\.[^.]+$/, '');
  if (file.type === 'image/svg+xml') {
    return { blob: file, fileName: file.name || `${baseName}.svg` };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const origWidth = img.naturalWidth || img.width || maxWidth;
    const origHeight = img.naturalHeight || img.height || Math.round((maxWidth * 7) / 16);

    const scale = origWidth > maxWidth ? maxWidth / origWidth : 1;
    const targetWidth = Math.max(1, Math.round(origWidth * scale));
    const targetHeight = Math.max(1, Math.round(origHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, fileName: file.name || `${baseName}.jpg` };
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
    if (webpBlob && webpBlob.type === 'image/webp') {
      if (origWidth > maxWidth || webpBlob.size < file.size) {
        return { blob: webpBlob, fileName: `${baseName}.webp` };
      }
      return { blob: file, fileName: file.name || `${baseName}.webp` };
    }

    // Fallback ke JPEG berkualitas 0.85 dengan latar belakang putih
    const jpegCanvas = document.createElement('canvas');
    jpegCanvas.width = targetWidth;
    jpegCanvas.height = targetHeight;
    const jCtx = jpegCanvas.getContext('2d');
    if (jCtx) {
      jCtx.fillStyle = '#FFFFFF';
      jCtx.fillRect(0, 0, targetWidth, targetHeight);
      jCtx.drawImage(img, 0, 0, targetWidth, targetHeight);
      const jpegBlob = await canvasToBlob(jpegCanvas, 'image/jpeg', quality);
      if (jpegBlob && (origWidth > maxWidth || jpegBlob.size < file.size)) {
        return { blob: jpegBlob, fileName: `${baseName}.jpg` };
      }
    }

    return { blob: file, fileName: file.name || `${baseName}.jpg` };
  } catch {
    return { blob: file, fileName: file.name || `${baseName}.jpg` };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressBlobForUpload(
  blob: Blob,
  uniqueBaseName: string,
  maxWidth = DEFAULT_MAX_WIDTH
): Promise<{ blob: Blob; fileName: string }> {
  const rawExt = blob.type.split('/')[1]?.split('+')[0] || 'png';
  const normalizedExt = rawExt === 'jpeg' ? 'jpg' : rawExt;

  if (blob.type === 'image/svg+xml' || blob.size <= MIN_TARGET_BYTES) {
    return { blob, fileName: `${uniqueBaseName}.${normalizedExt}` };
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const compressed = await renderAndCompressImageSource(objectUrl, blob.size, maxWidth);
    if (compressed && compressed.blob.size < blob.size) {
      return {
        blob: compressed.blob,
        fileName: `${uniqueBaseName}.${compressed.ext}`,
      };
    }
    return { blob, fileName: `${uniqueBaseName}.${normalizedExt}` };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressDataUrlForUpload(
  dataUrl: string,
  maxWidth = DEFAULT_MAX_WIDTH
): Promise<{ blob: Blob; fileName: string }> {
  const originalBlob = dataUrlToBlob(dataUrl);
  const extFromMime = originalBlob.type.split('/')[1]?.split('+')[0] || 'png';
  const normalizedExt = extFromMime === 'jpeg' ? 'jpg' : extFromMime;
  const uniqueBase = `soal_img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (
    dataUrl.startsWith('data:image/svg+xml') ||
    originalBlob.size <= MIN_TARGET_BYTES
  ) {
    return { blob: originalBlob, fileName: `${uniqueBase}.${normalizedExt}` };
  }

  const compressed = await renderAndCompressImageSource(
    dataUrl,
    originalBlob.size,
    maxWidth
  );
  if (compressed && compressed.blob.size < originalBlob.size) {
    return {
      blob: compressed.blob,
      fileName: `${uniqueBase}.${compressed.ext}`,
    };
  }
  return { blob: originalBlob, fileName: `${uniqueBase}.${normalizedExt}` };
}

export async function compressImageDataUrl(
  dataUrl: string,
  options?: { maxWidth?: number; quality?: number }
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  if (dataUrl.startsWith('data:image/svg+xml')) {
    return dataUrl;
  }

  const { blob } = await compressDataUrlForUpload(
    dataUrl,
    options?.maxWidth ?? DEFAULT_MAX_WIDTH
  );
  return blobToDataUrl(blob);
}

export async function compressImageFile(
  file: File,
  options?: { maxWidth?: number; quality?: number }
): Promise<string> {
  if (file.type === 'image/svg+xml' || file.size <= MIN_TARGET_BYTES) {
    return readFileAsDataUrl(file);
  }
  const { blob } = await compressFileForUpload(
    file,
    options?.maxWidth ?? DEFAULT_MAX_WIDTH
  );
  return blobToDataUrl(blob);
}
