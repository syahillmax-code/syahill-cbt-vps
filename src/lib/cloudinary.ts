import type { Question, SchoolSettings } from '../types';
import {
  compressBannerImageForUpload,
  compressBlobForUpload,
  compressDataUrlForUpload,
  compressFileForUpload,
} from '../utils/imageCompression';
import { optimizeCloudinaryMediaUrl } from '../utils/mathAndText';
import {
  compressBlueprintImageToJpeg,
  convertDocxToCompressedJpgPages,
} from '../utils/blueprintConverter';
import {
  compressAudioFileForUpload,
  compressVideoFileForUpload,
  type MediaCompressionProgress,
} from '../utils/mediaCompression';

export type MediaUploadProgress = MediaCompressionProgress;

export const DEFAULT_CLOUDINARY_CLOUD_NAME = 'h4bmtwx2';
export const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'ml_default';
export const DEFAULT_CLOUDINARY_FOLDER = 'syahill_cbt';
export const DEFAULT_CLOUDINARY_STUDENT_FOLDER = 'foto';
export const DEFAULT_CLOUDINARY_SUBJECT_BANNER_FOLDER = 'Banner mapel';
export const DEFAULT_CLOUDINARY_BLUEPRINT_FOLDER = 'Kisi2 ujian';
export const DEFAULT_CLOUDINARY_VIDEO_FOLDER = 'Video';
export const DEFAULT_CLOUDINARY_AUDIO_FOLDER = 'Audio';

function readViteEnv(key: string, fallback: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const raw = env?.[key];
    if (typeof raw === 'string') {
      const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
      if (cleaned && !cleaned.startsWith('MY_')) return cleaned;
    }
  } catch {
    // Ignore env read errors outside Vite runtime
  }
  return fallback;
}

export const CLOUDINARY_CLOUD_NAME = readViteEnv(
  'VITE_CLOUDINARY_CLOUD_NAME',
  DEFAULT_CLOUDINARY_CLOUD_NAME
);
export const CLOUDINARY_UPLOAD_PRESET = readViteEnv(
  'VITE_CLOUDINARY_UPLOAD_PRESET',
  DEFAULT_CLOUDINARY_UPLOAD_PRESET
);
export const CLOUDINARY_FOLDER = readViteEnv(
  'VITE_CLOUDINARY_FOLDER',
  DEFAULT_CLOUDINARY_FOLDER
);
export const CLOUDINARY_STUDENT_PHOTO_FOLDER = readViteEnv(
  'VITE_CLOUDINARY_STUDENT_FOLDER',
  DEFAULT_CLOUDINARY_STUDENT_FOLDER
);
export const CLOUDINARY_UPLOAD_ENDPOINT = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

export interface CloudinaryUploadConfig {
  cloudName: string;
  uploadPreset: string;
  folder: string;
  endpoint: string;
}

export type CloudinarySettingsSource = Pick<
  SchoolSettings,
  'cloudinaryCloudName' | 'cloudinaryUploadPreset' | 'cloudinaryStudentFolder'
>;

export function resolveStudentCloudinaryConfig(
  settings?: Partial<CloudinarySettingsSource> | null
): CloudinaryUploadConfig {
  const cloudName =
    settings?.cloudinaryCloudName?.trim() ||
    CLOUDINARY_CLOUD_NAME ||
    DEFAULT_CLOUDINARY_CLOUD_NAME;
  const uploadPreset =
    settings?.cloudinaryUploadPreset?.trim() ||
    CLOUDINARY_UPLOAD_PRESET ||
    DEFAULT_CLOUDINARY_UPLOAD_PRESET;
  const folder =
    settings?.cloudinaryStudentFolder?.trim() ||
    CLOUDINARY_STUDENT_PHOTO_FOLDER ||
    DEFAULT_CLOUDINARY_STUDENT_FOLDER;
  return {
    cloudName,
    uploadPreset,
    folder,
    endpoint: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
  };
}

export function isCloudinaryUrl(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.toLowerCase().includes('cloudinary.com')
    );
  } catch {
    return false;
  }
}

export function applyCloudinaryOptimization(secureUrl: string): string {
  if (!secureUrl) return secureUrl;
  if (
    secureUrl.includes('/image/upload/') &&
    !secureUrl.includes('/image/upload/f_auto,q_auto/')
  ) {
    return secureUrl.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
  }
  if (
    secureUrl.includes('/upload/') &&
    !secureUrl.includes('/upload/f_auto,q_auto/')
  ) {
    return secureUrl.replace('/upload/', '/upload/f_auto,q_auto/');
  }
  return secureUrl;
}

export function applyCloudinaryMediaOptimization(secureUrl: string): string {
  return optimizeCloudinaryMediaUrl(secureUrl);
}

export function isBase64ImageUrl(value?: string | null): boolean {
  return typeof value === 'string' && value.trim().startsWith('data:image');
}

export function questionHasBase64Images(q: Partial<Question>): boolean {
  if (isBase64ImageUrl(q.imageUrl)) return true;
  if (Array.isArray(q.optionImages) && q.optionImages.some((img) => isBase64ImageUrl(img))) {
    return true;
  }
  if (typeof q.prompt === 'string' && q.prompt.includes('data:image')) return true;
  if (typeof q.stimulus === 'string' && q.stimulus.includes('data:image')) return true;
  return false;
}

export async function uploadBlobToCloudinary(
  blob: Blob,
  fileName = 'image.webp',
  folder = CLOUDINARY_FOLDER,
  override?: Partial<Pick<CloudinaryUploadConfig, 'cloudName' | 'uploadPreset'>>
): Promise<string> {
  const cloudName = override?.cloudName?.trim() || CLOUDINARY_CLOUD_NAME;
  const uploadPreset = override?.uploadPreset?.trim() || CLOUDINARY_UPLOAD_PRESET;
  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`;

  const formData = new FormData();
  formData.append('file', blob, fileName);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', folder || CLOUDINARY_FOLDER);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const json = (await response.json().catch(() => null)) as
    | { secure_url?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !json?.secure_url) {
    throw new Error(
      json?.error?.message ||
        'Gagal mengunggah gambar. Periksa koneksi internet Anda lalu coba lagi.'
    );
  }

  return applyCloudinaryOptimization(json.secure_url);
}

export async function uploadImageFileToCloudinary(
  file: File,
  folder = CLOUDINARY_FOLDER
): Promise<string> {
  const { blob, fileName } = await compressFileForUpload(file);
  return uploadBlobToCloudinary(blob, fileName, folder);
}

export interface MediaUploadOptions
  extends Partial<Pick<CloudinaryUploadConfig, 'cloudName' | 'uploadPreset'>> {
  onProgress?: (progress: MediaUploadProgress) => void;
  fileName?: string;
}

export async function uploadVideoFileToCloudinary(
  file: File,
  folder = DEFAULT_CLOUDINARY_VIDEO_FOLDER,
  override?: MediaUploadOptions
): Promise<string> {
  const cloudName = override?.cloudName?.trim() || CLOUDINARY_CLOUD_NAME;
  const uploadPreset = override?.uploadPreset?.trim() || CLOUDINARY_UPLOAD_PRESET;
  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`;

  const compressed = await compressVideoFileForUpload(file, {
    onProgress: override?.onProgress,
  });

  override?.onProgress?.({
    stage: 'uploading',
    percent: 100,
    message: 'Mengunggah video ke Cloudinary...',
  });

  const formData = new FormData();
  formData.append('file', compressed.blob, compressed.fileName);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', folder || DEFAULT_CLOUDINARY_VIDEO_FOLDER);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const json = (await response.json().catch(() => null)) as
    | { secure_url?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !json?.secure_url) {
    throw new Error(
      json?.error?.message ||
        'Gagal mengunggah file video ke Cloudinary. Periksa format dan ukuran file lalu coba lagi.'
    );
  }

  return applyCloudinaryMediaOptimization(json.secure_url);
}

export async function uploadAudioFileToCloudinary(
  file: File | Blob,
  folder = DEFAULT_CLOUDINARY_AUDIO_FOLDER,
  override?: MediaUploadOptions
): Promise<string> {
  const cloudName = override?.cloudName?.trim() || CLOUDINARY_CLOUD_NAME;
  const uploadPreset = override?.uploadPreset?.trim() || CLOUDINARY_UPLOAD_PRESET;
  // Cloudinary uses video/upload endpoint for audio files
  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`;

  const compressed = await compressAudioFileForUpload(file, {
    fileName: override?.fileName || (file instanceof File ? file.name : undefined),
    onProgress: override?.onProgress,
  });

  override?.onProgress?.({
    stage: 'uploading',
    percent: 100,
    message: 'Mengunggah audio ke Cloudinary...',
  });

  const formData = new FormData();
  formData.append('file', compressed.blob, compressed.fileName);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', folder || DEFAULT_CLOUDINARY_AUDIO_FOLDER);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const json = (await response.json().catch(() => null)) as
    | { secure_url?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !json?.secure_url) {
    throw new Error(
      json?.error?.message ||
        'Gagal mengunggah file audio ke Cloudinary. Periksa format dan ukuran file lalu coba lagi.'
    );
  }

  return applyCloudinaryMediaOptimization(json.secure_url);
}

export async function uploadStudentPhotoToCloudinary(
  file: File,
  settings?: Partial<CloudinarySettingsSource> | null
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File foto siswa harus berupa gambar (JPG, PNG, atau WebP).');
  }
  const config = resolveStudentCloudinaryConfig(settings);
  const { blob, fileName } = await compressFileForUpload(file);
  const secureUrl = await uploadBlobToCloudinary(blob, fileName, config.folder, {
    cloudName: config.cloudName,
    uploadPreset: config.uploadPreset,
  });
  if (!isCloudinaryUrl(secureUrl)) {
    throw new Error('URL foto yang diterima tidak valid.');
  }
  return secureUrl;
}

export async function uploadTeacherPhotoToCloudinary(
  file: File,
  settings?: Partial<CloudinarySettingsSource> | null
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File foto guru harus berupa gambar (JPG, PNG, atau WebP).');
  }
  const config = resolveStudentCloudinaryConfig(settings);
  const { blob, fileName } = await compressFileForUpload(file);
  const secureUrl = await uploadBlobToCloudinary(blob, fileName, config.folder, {
    cloudName: config.cloudName,
    uploadPreset: config.uploadPreset,
  });
  if (!isCloudinaryUrl(secureUrl)) {
    throw new Error('URL foto yang diterima tidak valid.');
  }
  return secureUrl;
}

export async function uploadSubjectBannerToCloudinary(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File banner harus berupa gambar (JPG, PNG, atau WebP).');
  }
  const { blob, fileName } = await compressBannerImageForUpload(file, 1280, 0.85);
  const secureUrl = await uploadBlobToCloudinary(
    blob,
    fileName,
    DEFAULT_CLOUDINARY_SUBJECT_BANNER_FOLDER,
    {
      cloudName: DEFAULT_CLOUDINARY_CLOUD_NAME,
      uploadPreset: DEFAULT_CLOUDINARY_UPLOAD_PRESET,
    }
  );
  if (!isCloudinaryUrl(secureUrl)) {
    throw new Error('URL gambar banner yang diterima tidak valid.');
  }
  return secureUrl;
}

export interface BlueprintUploadResult {
  secureUrl: string;
  pageUrls: string[];
  fileType: 'pdf' | 'docx' | 'image' | 'image_pages' | 'other';
  dbFileType: 'pdf' | 'docx' | 'image' | 'IMAGE_PAGES' | 'other';
  originalFilename: string;
  pageCount: number;
  totalCompressedBytes: number;
}

export interface BlueprintUploadOptions {
  onProgress?: (stage: string) => void;
}

export function detectBlueprintFileType(file: File): 'pdf' | 'docx' | 'image' | 'other' {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    ext === 'docx' ||
    ext === 'doc'
  ) {
    return 'docx';
  }
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
    return 'image';
  }
  return 'other';
}

export function isModernDocxFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

async function uploadSingleBlueprintBlobToCloudinary(
  blob: Blob,
  fileName: string
): Promise<string> {
  const endpoint = `https://api.cloudinary.com/v1_1/${DEFAULT_CLOUDINARY_CLOUD_NAME}/auto/upload`;
  const formData = new FormData();
  formData.append('file', blob, fileName);
  formData.append('upload_preset', DEFAULT_CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', DEFAULT_CLOUDINARY_BLUEPRINT_FOLDER);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const json = (await response.json().catch(() => null)) as
    | { secure_url?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !json?.secure_url) {
    throw new Error(
      json?.error?.message ||
        'Gagal mengunggah file kisi-kisi ke Cloudinary. Periksa koneksi internet Anda lalu coba lagi.'
    );
  }

  if (!isCloudinaryUrl(json.secure_url)) {
    throw new Error('URL file kisi-kisi yang diterima dari Cloudinary tidak valid.');
  }

  return json.secure_url;
}

export async function uploadBlueprintFileToCloudinary(
  file: File,
  options?: BlueprintUploadOptions
): Promise<BlueprintUploadResult> {
  const detectedType = detectBlueprintFileType(file);
  if (detectedType === 'other') {
    throw new Error(
      'Format file tidak didukung. Unggah file PDF, Word (.docx), atau Gambar (JPG/PNG).'
    );
  }
  const maxBytes = 25 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Ukuran file kisi-kisi maksimal 25 MB.');
  }

  // 1. Dokumen Word (.docx) -> Konversi otomatis ke gambar JPG terkompresi multi-halaman
  if (detectedType === 'docx' && isModernDocxFile(file)) {
    const converted = await convertDocxToCompressedJpgPages(file, options?.onProgress);
    const pageUrls: string[] = [];

    for (let i = 0; i < converted.pages.length; i++) {
      const page = converted.pages[i];
      options?.onProgress?.(
        `Mengunggah halaman ${i + 1} dari ${converted.pages.length} ke Cloudinary...`
      );
      const url = await uploadSingleBlueprintBlobToCloudinary(page.blob, page.fileName);
      pageUrls.push(url);
    }

    const encodedFileUrl = pageUrls.length === 1 ? pageUrls[0] : JSON.stringify(pageUrls);
    return {
      secureUrl: encodedFileUrl,
      pageUrls,
      fileType: 'image_pages',
      dbFileType: 'IMAGE_PAGES',
      originalFilename: file.name,
      pageCount: pageUrls.length,
      totalCompressedBytes: converted.totalCompressedBytes,
    };
  }

  // 2. Gambar (JPG/PNG/WebP) -> Kompres otomatis di browser (max 1200px, JPEG 0.75)
  if (detectedType === 'image') {
    options?.onProgress?.('Mengompres gambar kisi-kisi agar ringan...');
    const compressed = await compressBlueprintImageToJpeg(file, 1200, 0.75);
    options?.onProgress?.('Mengunggah gambar terkompresi ke Cloudinary...');
    const secureUrl = await uploadSingleBlueprintBlobToCloudinary(
      compressed.blob,
      compressed.fileName
    );
    return {
      secureUrl,
      pageUrls: [secureUrl],
      fileType: 'image',
      dbFileType: 'image',
      originalFilename: compressed.fileName,
      pageCount: 1,
      totalCompressedBytes: compressed.compressedBytes,
    };
  }

  // 3. PDF (atau .doc lama) -> Unggah langsung ke Cloudinary via /auto/upload
  options?.onProgress?.('Mengunggah dokumen ke Cloudinary...');
  const secureUrl = await uploadSingleBlueprintBlobToCloudinary(file, file.name);
  return {
    secureUrl,
    pageUrls: [secureUrl],
    fileType: detectedType,
    dbFileType: detectedType,
    originalFilename: file.name,
    pageCount: 1,
    totalCompressedBytes: file.size,
  };
}

export async function uploadImageBlobToCloudinary(
  blob: Blob,
  uniqueBaseName: string
): Promise<string> {
  const { blob: compressedBlob, fileName } = await compressBlobForUpload(
    blob,
    uniqueBaseName
  );
  return uploadBlobToCloudinary(compressedBlob, fileName);
}

export async function uploadDataUrlToCloudinary(
  dataUrl: string,
  cache?: Map<string, string>
): Promise<string> {
  if (!dataUrl || !isBase64ImageUrl(dataUrl)) {
    return dataUrl;
  }

  const cached = cache?.get(dataUrl);
  if (cached) {
    return cached;
  }

  const { blob, fileName } = await compressDataUrlForUpload(dataUrl);
  const uploadedUrl = await uploadBlobToCloudinary(blob, fileName);
  cache?.set(dataUrl, uploadedUrl);
  return uploadedUrl;
}

async function replaceInlineBase64ImagesInHtml(
  html: string,
  cache: Map<string, string>
): Promise<string> {
  if (!html || !html.includes('data:image')) return html;

  const regex = /(src\s*=\s*["'])(data:image\/[^"']+)(["'])/gi;
  const matches = Array.from(html.matchAll(regex));
  if (matches.length === 0) return html;

  let nextHtml = html;
  for (const m of matches) {
    const fullSrc = m[2];
    const uploadedUrl = await uploadDataUrlToCloudinary(fullSrc, cache);
    nextHtml = nextHtml.split(fullSrc).join(uploadedUrl);
  }
  return nextHtml;
}

export async function uploadQuestionImagesToCloudinary<T extends Partial<Question>>(
  question: T,
  cache: Map<string, string> = new Map()
): Promise<T> {
  const next: T = { ...question };

  if (next.imageUrl && isBase64ImageUrl(next.imageUrl)) {
    next.imageUrl = await uploadDataUrlToCloudinary(next.imageUrl, cache);
  }

  if (Array.isArray(next.optionImages) && next.optionImages.length > 0) {
    const uploadedOptImgs: string[] = [];
    for (const img of next.optionImages) {
      if (img && isBase64ImageUrl(img)) {
        uploadedOptImgs.push(await uploadDataUrlToCloudinary(img, cache));
      } else {
        uploadedOptImgs.push(img);
      }
    }
    next.optionImages = uploadedOptImgs;
  }

  if (typeof next.stimulus === 'string' && next.stimulus.includes('data:image')) {
    next.stimulus = await replaceInlineBase64ImagesInHtml(next.stimulus, cache);
  }

  if (typeof next.prompt === 'string' && next.prompt.includes('data:image')) {
    next.prompt = await replaceInlineBase64ImagesInHtml(next.prompt, cache);
  }

  return next;
}
