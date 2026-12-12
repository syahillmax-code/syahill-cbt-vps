export interface MediaCompressionProgress {
  stage: 'compressing' | 'uploading';
  percent: number;
  message: string;
}

export interface CompressedMediaResult {
  blob: Blob;
  fileName: string;
  originalSize: number;
  finalSize: number;
  wasCompressed: boolean;
  mimeType: string;
}

export interface VideoCompressionOptions {
  maxWidth?: number;
  fps?: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  onProgress?: (progress: MediaCompressionProgress) => void;
}

export interface AudioCompressionOptions {
  fileName?: string;
  targetSampleRate?: number;
  audioBitsPerSecond?: number;
  onProgress?: (progress: MediaCompressionProgress) => void;
}

const DEFAULT_VIDEO_MAX_WIDTH = 720;
const DEFAULT_VIDEO_FPS = 24;
const DEFAULT_VIDEO_BITRATE = 800_000; // ~800 kbps (700–900 kbps range)
const DEFAULT_VIDEO_AUDIO_BITRATE = 64_000;

const DEFAULT_AUDIO_SAMPLE_RATE = 22_050; // 22.050 Hz mono
const DEFAULT_AUDIO_BITRATE = 56_000; // ~48–64 kbps

export function formatMediaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function replaceFileExtension(fileName: string, newExt: string): string {
  const cleanExt = newExt.startsWith('.') ? newExt : `.${newExt}`;
  const trimmed = (fileName || 'media').trim();
  const base = trimmed.replace(/\.[^.]+$/, '');
  return `${base || 'media'}${cleanExt}`;
}

function extensionFromMime(mimeType: string, fallbackExt: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('mp4')) return '.mp4';
  if (lower.includes('ogg')) return '.ogg';
  if (lower.includes('wav')) return '.wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return '.mp3';
  return fallbackExt;
}

export function getPreferredVideoRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function getPreferredAudioRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

type AudioContextConstructor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

type OfflineAudioContextConstructor = typeof OfflineAudioContext;

function getOfflineAudioContextConstructor(): OfflineAudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    OfflineAudioContext?: OfflineAudioContextConstructor;
    webkitOfflineAudioContext?: OfflineAudioContextConstructor;
  };
  return win.OfflineAudioContext || win.webkitOfflineAudioContext || null;
}

function makeEvenDimension(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

/**
 * Kompresi otomatis video di sisi client menggunakan HTML5 <video> + <canvas> + MediaRecorder.
 * - Resolusi maksimal lebar 720px (proporsional 480p–720p)
 * - Frame rate 24 fps
 * - Bitrate video ~800 kbps (700–900 kbps), audio 64 kbps
 * - Fallback otomatis ke file asli jika browser tidak mendukung atau hasil lebih besar.
 */
export async function compressVideoFileForUpload(
  file: File,
  options: VideoCompressionOptions = {}
): Promise<CompressedMediaResult> {
  const originalSize = file.size;
  const originalFallback: CompressedMediaResult = {
    blob: file,
    fileName: file.name || 'cbt_video.mp4',
    originalSize,
    finalSize: originalSize,
    wasCompressed: false,
    mimeType: file.type || 'video/mp4',
  };

  const maxWidth = options.maxWidth ?? DEFAULT_VIDEO_MAX_WIDTH;
  const fps = options.fps ?? DEFAULT_VIDEO_FPS;
  const videoBitsPerSecond = options.videoBitsPerSecond ?? DEFAULT_VIDEO_BITRATE;
  const audioBitsPerSecond = options.audioBitsPerSecond ?? DEFAULT_VIDEO_AUDIO_BITRATE;
  const onProgress = options.onProgress;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return originalFallback;
  }

  const mimeType = getPreferredVideoRecorderMimeType();
  if (!mimeType || typeof MediaRecorder === 'undefined') {
    return originalFallback;
  }

  // Skip re-encoding tiny videos (< 200 KB) where re-muxing overhead rarely helps
  if (originalSize < 200 * 1024) {
    return originalFallback;
  }

  onProgress?.({
    stage: 'compressing',
    percent: 2,
    message: 'Menyiapkan kompresi video...',
  });

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  // Keep element offscreen but attached so browsers decode frames reliably
  video.style.position = 'fixed';
  video.style.left = '-99999px';
  video.style.top = '-99999px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);

  let audioCtx: AudioContext | null = null;
  let canvasStream: MediaStream | null = null;
  let combinedStream: MediaStream | null = null;
  let rafId: number | null = null;
  let safetyTimer: number | null = null;

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore cleanup error
    }
    if (video.parentNode) {
      video.parentNode.removeChild(video);
    }
    if (canvasStream) {
      canvasStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    }
    if (combinedStream) {
      combinedStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    URL.revokeObjectURL(objectUrl);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const loadTimeout = window.setTimeout(() => {
        reject(new Error('Timeout membaca metadata video'));
      }, 15_000);

      video.onloadedmetadata = () => {
        window.clearTimeout(loadTimeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(loadTimeout);
        reject(new Error('Gagal membaca metadata video'));
      };
    });

    const sourceWidth = video.videoWidth || 0;
    const sourceHeight = video.videoHeight || 0;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;

    if (sourceWidth <= 0 || sourceHeight <= 0 || duration <= 0) {
      cleanup();
      return originalFallback;
    }

    // If video is already very small & low-bitrate (<= 850 kbps and width <= 720), skip re-encoding
    const estimatedSourceBitrate = (originalSize * 8) / duration;
    if (sourceWidth <= maxWidth && estimatedSourceBitrate <= videoBitsPerSecond + audioBitsPerSecond) {
      cleanup();
      return originalFallback;
    }

    const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1;
    const targetWidth = makeEvenDimension(sourceWidth * scale);
    const targetHeight = makeEvenDimension(sourceHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || typeof canvas.captureStream !== 'function') {
      cleanup();
      return originalFallback;
    }

    canvasStream = canvas.captureStream(fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Route video audio silently through Web Audio API so audio is preserved without playing aloud
    let audioCaptured = false;
    const AudioCtxCtor = getAudioContextConstructor();
    if (AudioCtxCtor) {
      try {
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const sourceNode = audioCtx.createMediaElementSource(video);
        const destination = audioCtx.createMediaStreamDestination();
        sourceNode.connect(destination);
        // Intentionally NOT connected to audioCtx.destination so it stays silent
        const audioTracks = destination.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          tracks.push(...audioTracks);
          audioCaptured = true;
        }
      } catch {
        audioCaptured = false;
      }
    }

    // Fallback audio track capture via captureStream if AudioContext route failed
    if (!audioCaptured) {
      try {
        const videoWithCapture = video as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        };
        const captureFn = videoWithCapture.captureStream || videoWithCapture.mozCaptureStream;
        if (typeof captureFn === 'function') {
          const mediaStream = captureFn.call(video);
          const audioTracks = mediaStream.getAudioTracks();
          if (audioTracks.length > 0) {
            tracks.push(...audioTracks);
            video.volume = 0.0001;
          } else {
            video.muted = true;
          }
        } else {
          video.muted = true;
        }
      } catch {
        video.muted = true;
      }
    }

    combinedStream = new MediaStream(tracks);

    const chunks: BlobPart[] = [];
    const recorderOptions: MediaRecorderOptions = {
      mimeType,
      videoBitsPerSecond,
      audioBitsPerSecond,
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, recorderOptions);
    } catch {
      recorder = new MediaRecorder(combinedStream, { videoBitsPerSecond });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordingFinished = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const outMime = recorder.mimeType || mimeType || 'video/webm';
        resolve(new Blob(chunks, { type: outMime }));
      };
      recorder.onerror = () => {
        reject(new Error('Gagal merekam ulang video terkompresi'));
      };
    });

    const frameIntervalMs = 1000 / fps;
    let lastDrawTime = 0;
    let lastReportedPct = 2;

    const drawFrame = (now: number) => {
      if (video.paused || video.ended) return;
      if (now - lastDrawTime >= frameIntervalMs * 0.85) {
        lastDrawTime = now;
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        if (duration > 0) {
          const pct = Math.min(98, Math.max(5, Math.round((video.currentTime / duration) * 95)));
          if (pct > lastReportedPct) {
            lastReportedPct = pct;
            onProgress?.({
              stage: 'compressing',
              percent: pct,
              message: `Mengompres video... ${pct}%`,
            });
          }
        }
      }
      rafId = requestAnimationFrame(drawFrame);
    };

    const stopRecordingSafely = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
    };

    video.onended = () => {
      // Paint final frame before closing recorder
      try {
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
      } catch {
        // ignore
      }
      stopRecordingSafely();
    };

    const maxAllowedMs = Math.max(45_000, Math.min(300_000, Math.round(duration * 1000 * 2.5 + 15_000)));
    safetyTimer = window.setTimeout(() => {
      stopRecordingSafely();
    }, maxAllowedMs);

    recorder.start(500);
    video.currentTime = 0;
    await video.play();
    ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
    rafId = requestAnimationFrame(drawFrame);

    const compressedBlob = await recordingFinished;
    cleanup();

    if (compressedBlob.size > 0 && compressedBlob.size < originalSize) {
      const outMime = compressedBlob.type || mimeType || 'video/webm';
      const outExt = extensionFromMime(outMime, '.webm');
      onProgress?.({
        stage: 'compressing',
        percent: 100,
        message: `Video dikompres (${formatMediaFileSize(originalSize)} → ${formatMediaFileSize(compressedBlob.size)})`,
      });
      return {
        blob: compressedBlob,
        fileName: replaceFileExtension(file.name || 'cbt_video', outExt),
        originalSize,
        finalSize: compressedBlob.size,
        wasCompressed: true,
        mimeType: outMime,
      };
    }

    return originalFallback;
  } catch (err) {
    console.warn('Kompresi video gagal, menggunakan fallback file asli:', err);
    cleanup();
    return originalFallback;
  }
}

/**
 * Mengubah AudioBuffer menjadi file WAV 16-bit PCM (mono, 22.050 Hz).
 */
function encodeAudioBufferToMonoWav(audioBuffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const channelData = audioBuffer.getChannelData(0);
  const numSamples = channelData.length;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.max(-1, Math.min(1, channelData[i]));
    const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Transkode AudioBuffer (sudah mono 22.050 Hz) ke WebM/Opus (atau OGG/MP4) bitrate hemat (~48–64 kbps)
 * menggunakan AudioContext + MediaStreamAudioDestinationNode + MediaRecorder.
 */
async function encodeAudioBufferViaMediaRecorder(
  audioBuffer: AudioBuffer,
  audioBitsPerSecond: number,
  onProgress?: (progress: MediaCompressionProgress) => void
): Promise<Blob | null> {
  const mimeType = getPreferredAudioRecorderMimeType();
  const AudioCtxCtor = getAudioContextConstructor();
  if (!mimeType || !AudioCtxCtor || typeof MediaRecorder === 'undefined') {
    return null;
  }

  let audioCtx: AudioContext | null = null;
  let progressInterval: number | null = null;
  let safetyTimer: number | null = null;

  const cleanup = () => {
    if (progressInterval !== null) {
      window.clearInterval(progressInterval);
      progressInterval = null;
    }
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  try {
    // Request 22.050 Hz sample rate if supported by browser
    try {
      audioCtx = new AudioCtxCtor({ sampleRate: audioBuffer.sampleRate });
    } catch {
      audioCtx = new AudioCtxCtor();
    }

    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }

    const destination = audioCtx.createMediaStreamDestination();
    destination.channelCount = 1;

    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(destination);
    // Intentionally NOT connected to audioCtx.destination (silent transcoding)

    const chunks: BlobPart[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(destination.stream, {
        mimeType,
        audioBitsPerSecond,
      });
    } catch {
      recorder = new MediaRecorder(destination.stream, { audioBitsPerSecond });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const finished = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
      };
      recorder.onerror = () => {
        reject(new Error('Gagal merekam ulang audio terkompresi'));
      };
    });

    const durationSec = Math.max(0.1, audioBuffer.duration);
    const startTime = Date.now();
    progressInterval = window.setInterval(() => {
      const elapsedSec = (Date.now() - startTime) / 1000;
      const pct = Math.min(96, Math.max(25, Math.round(25 + (elapsedSec / durationSec) * 70)));
      onProgress?.({
        stage: 'compressing',
        percent: pct,
        message: `Mengompres audio... ${pct}%`,
      });
    }, 250);

    source.onended = () => {
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      }, 120);
    };

    safetyTimer = window.setTimeout(() => {
      try {
        source.stop();
      } catch {
        // ignore
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
    }, Math.round(durationSec * 1000 + 8_000));

    recorder.start(250);
    source.start(0);

    const blob = await finished;
    cleanup();
    return blob.size > 0 ? blob : null;
  } catch (err) {
    console.warn('Transkode audio Opus gagal, mencoba WAV mono 22.05kHz:', err);
    cleanup();
    return null;
  }
}

/**
 * Kompresi otomatis audio/suara di sisi client sebelum diunggah ke Cloudinary:
 * - Menurunkan sample rate ke 22.050 Hz dan mono (1 channel)
 * - Bitrate hemat ~48–64 kbps (WebM/Opus atau fallback WAV mono 22.050 Hz)
 * - Fallback otomatis ke file asli jika ukuran hasil tidak lebih kecil atau browser tidak mendukung.
 */
export async function compressAudioFileForUpload(
  input: File | Blob,
  options: AudioCompressionOptions = {}
): Promise<CompressedMediaResult> {
  const originalSize = input.size;
  const rawName =
    options.fileName ||
    (input instanceof File && input.name ? input.name : `cbt_audio_${Date.now()}.webm`);
  const safeBaseName = rawName.toLowerCase().startsWith('cbt_audio_')
    ? rawName
    : `cbt_audio_${rawName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  const originalFallback: CompressedMediaResult = {
    blob: input,
    fileName: safeBaseName,
    originalSize,
    finalSize: originalSize,
    wasCompressed: false,
    mimeType: input.type || 'audio/webm',
  };

  if (typeof window === 'undefined') {
    return originalFallback;
  }

  const targetSampleRate = options.targetSampleRate ?? DEFAULT_AUDIO_SAMPLE_RATE;
  const audioBitsPerSecond = options.audioBitsPerSecond ?? DEFAULT_AUDIO_BITRATE;
  const onProgress = options.onProgress;

  const AudioCtxCtor = getAudioContextConstructor();
  const OfflineCtxCtor = getOfflineAudioContextConstructor();
  if (!AudioCtxCtor || !OfflineCtxCtor) {
    return originalFallback;
  }

  onProgress?.({
    stage: 'compressing',
    percent: 10,
    message: 'Mengompres audio (22.05 kHz Mono)...',
  });

  let decodeCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await input.arrayBuffer();
    decodeCtx = new AudioCtxCtor();
    const decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    await decodeCtx.close().catch(() => {});
    decodeCtx = null;

    const duration = decoded.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      return originalFallback;
    }

    // Jika file sudah terkompresi (webm/ogg/mp3/m4a/aac) dengan bitrate <= 68 kbps & sudah mono, pertahankan langsung
    const lowerType = (input.type || '').toLowerCase();
    const isAlreadyCompressedCodec =
      lowerType.includes('opus') ||
      lowerType.includes('webm') ||
      lowerType.includes('ogg') ||
      lowerType.includes('mpeg') ||
      lowerType.includes('mp3') ||
      lowerType.includes('mp4') ||
      lowerType.includes('aac');
    const estimatedBitrate = (originalSize * 8) / duration;
    if (isAlreadyCompressedCodec && decoded.numberOfChannels <= 1 && estimatedBitrate <= 68_000) {
      onProgress?.({
        stage: 'compressing',
        percent: 100,
        message: `Audio sudah optimal (${formatMediaFileSize(originalSize)})`,
      });
      return originalFallback;
    }

    onProgress?.({
      stage: 'compressing',
      percent: 20,
      message: 'Menurunkan sample rate ke 22.050 Hz Mono...',
    });

    // Downmix to Mono (1 channel) & resample to 22.050 Hz via OfflineAudioContext
    const targetLength = Math.max(1, Math.ceil(duration * targetSampleRate));
    const offlineCtx = new OfflineCtxCtor(1, targetLength, targetSampleRate);
    const bufferSource = offlineCtx.createBufferSource();
    bufferSource.buffer = decoded;
    bufferSource.connect(offlineCtx.destination);
    bufferSource.start(0);
    const monoResampledBuffer = await offlineCtx.startRendering();

    const candidates: Array<{ blob: Blob; ext: string }> = [];

    // 1. Instant lightweight 22.050 Hz Mono WAV candidate
    const wavBlob = encodeAudioBufferToMonoWav(monoResampledBuffer);
    candidates.push({ blob: wavBlob, ext: '.wav' });

    // 2. Compressed Opus/WebM (~56 kbps) candidate for clips up to 90 seconds
    if (duration <= 90) {
      const opusBlob = await encodeAudioBufferViaMediaRecorder(
        monoResampledBuffer,
        audioBitsPerSecond,
        onProgress
      );
      if (opusBlob && opusBlob.size > 0) {
        candidates.push({
          blob: opusBlob,
          ext: extensionFromMime(opusBlob.type, '.webm'),
        });
      }
    }

    // Pick the smallest candidate strictly smaller than originalSize
    candidates.sort((a, b) => a.blob.size - b.blob.size);
    const best = candidates[0];

    if (best && best.blob.size > 0 && best.blob.size < originalSize) {
      onProgress?.({
        stage: 'compressing',
        percent: 100,
        message: `Audio dikompres (${formatMediaFileSize(originalSize)} → ${formatMediaFileSize(best.blob.size)})`,
      });
      return {
        blob: best.blob,
        fileName: replaceFileExtension(safeBaseName, best.ext),
        originalSize,
        finalSize: best.blob.size,
        wasCompressed: true,
        mimeType: best.blob.type || 'audio/webm',
      };
    }

    return originalFallback;
  } catch (err) {
    console.warn('Kompresi audio gagal, menggunakan fallback file asli:', err);
    if (decodeCtx) {
      decodeCtx.close().catch(() => {});
    }
    return originalFallback;
  }
}
