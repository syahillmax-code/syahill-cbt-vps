import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  FileAudio,
  FileImage,
  FileVideo,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Square,
  Table,
  UploadCloud,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  uploadAudioFileToCloudinary,
  uploadImageFileToCloudinary,
  uploadVideoFileToCloudinary,
  type MediaUploadProgress,
} from '../lib/cloudinary';
import { createEmptyTableHtml, optimizeCloudinaryMediaUrl } from '../utils/mathAndText';
import {
  formatMediaFileSize,
  getPreferredAudioRecorderMimeType,
} from '../utils/mediaCompression';
import type { RadialMediaAction } from './RadialMediaMenu';

interface MediaInsertModalProps {
  isOpen: boolean;
  action: RadialMediaAction | null;
  onClose: () => void;
  onInsertHtml: (html: string) => void;
  onSetQuestionImage?: (url: string) => void;
  targetDescription?: string;
  supportsQuestionImageSlot?: boolean;
}

export const MediaInsertModal: React.FC<MediaInsertModalProps> = ({
  isOpen,
  action,
  onClose,
  onInsertHtml,
  onSetQuestionImage,
  targetDescription = 'Editor Soal',
  supportsQuestionImageSlot = false,
}) => {
  const [tab, setTab] = useState<'upload' | 'record' | 'url'>('upload');
  const [urlInput, setUrlInput] = useState('');
  const [altInput, setAltInput] = useState('');
  const [linkTextInput, setLinkTextInput] = useState('');
  const [openInNewTab, setOpenInNewTab] = useState(true);

  // Table options
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [tableHasHeader, setTableHasHeader] = useState(true);

  // Image/Media mode options: inline vs slot
  const isTargetingOption =
    targetDescription.toLowerCase().includes('pilihan') ||
    targetDescription.toLowerCase().includes('pernyataan');

  const [imageDestination, setImageDestination] = useState<'inline' | 'slot'>(() =>
    isTargetingOption ? 'slot' : 'inline'
  );

  // Upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [progressState, setProgressState] = useState<MediaUploadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Live audio recording state
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string>('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);

  const stopActiveRecordingResources = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      mediaStreamRef.current = null;
    }
    setIsRecordingAudio(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setImageDestination(isTargetingOption ? 'slot' : 'inline');
    } else {
      stopActiveRecordingResources();
    }
  }, [isOpen, isTargetingOption, stopActiveRecordingResources]);

  useEffect(() => {
    return () => {
      stopActiveRecordingResources();
    };
  }, [stopActiveRecordingResources]);

  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    };
  }, [filePreviewUrl]);

  useEffect(() => {
    return () => {
      if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    };
  }, [recordedAudioUrl]);

  if (!isOpen || !action) return null;

  const resetForm = () => {
    stopActiveRecordingResources();
    setTab('upload');
    setUrlInput('');
    setAltInput('');
    setLinkTextInput('');
    setSelectedFile(null);
    setFilePreviewUrl('');
    setRecordedAudioBlob(null);
    setRecordedAudioUrl('');
    setRecordingSeconds(0);
    setIsUploading(false);
    setProgressState(null);
    setErrorMsg('');
  };

  const handleClose = () => {
    if (isUploading) return;
    resetForm();
    onClose();
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStartAudioRecording = async () => {
    setErrorMsg('');
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('Browser ini tidak mendukung perekaman mikrofon langsung. Silakan unggah file audio.');
      return;
    }

    try {
      stopActiveRecordingResources();
      setRecordedAudioBlob(null);
      setRecordedAudioUrl('');
      setRecordingSeconds(0);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 22050,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const mimeType = getPreferredAudioRecorderMimeType();
      const options: MediaRecorderOptions = mimeType
        ? { mimeType, audioBitsPerSecond: 56_000 }
        : { audioBitsPerSecond: 56_000 };

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const outMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: outMime });
        if (blob.size > 0) {
          setRecordedAudioBlob(blob);
          setRecordedAudioUrl(URL.createObjectURL(blob));
        }
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        if (recordingTimerRef.current !== null) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        setIsRecordingAudio(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecordingAudio(true);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn('Gagal mengakses mikrofon:', err);
      setErrorMsg(
        'Izin mikrofon ditolak atau perangkat audio tidak ditemukan. Pastikan izin mikrofon aktif di browser.'
      );
      stopActiveRecordingResources();
    }
  };

  const handleStopAudioRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopActiveRecordingResources();
      }
    } else {
      stopActiveRecordingResources();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;

    if (action === 'image' && !file.type.startsWith('image/')) {
      setErrorMsg('File harus berupa gambar (JPG, PNG, WebP, GIF).');
      return;
    }
    if (action === 'video' && !file.type.startsWith('video/')) {
      setErrorMsg('File harus berupa video (MP4, WebM, MOV).');
      return;
    }
    if (action === 'audio' && !file.type.startsWith('audio/')) {
      setErrorMsg('File harus berupa audio (MP3, WAV, OGG, M4A).');
      return;
    }

    setSelectedFile(file);
    const objectUrl = URL.createObjectURL(file);
    setFilePreviewUrl(objectUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    try {
      // 1. TABLE INSERTION
      if (action === 'table') {
        const rows = Math.max(1, Math.min(25, tableRows || 3));
        const cols = Math.max(1, Math.min(12, tableCols || 3));
        const html = createEmptyTableHtml(rows, cols, tableHasHeader);
        onInsertHtml(html);
        handleClose();
        return;
      }

      // 2. LINK INSERTION
      if (action === 'link') {
        const url = urlInput.trim();
        if (!url) {
          setErrorMsg('Masukkan URL tautan yang valid (contoh: https://...).');
          return;
        }
        const text = linkTextInput.trim() || url;
        const targetAttr = openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
        const html = `<a href="${url}"${targetAttr} class="text-blue-600 dark:text-blue-400 font-semibold underline hover:text-blue-800">${text}</a>&nbsp;`;
        onInsertHtml(html);
        handleClose();
        return;
      }

      // 3. MEDIA (IMAGE, VIDEO, AUDIO)
      let resolvedUrl = '';

      if (tab === 'url') {
        resolvedUrl = urlInput.trim();
        if (!resolvedUrl) {
          setErrorMsg('Masukkan URL media yang valid.');
          return;
        }
        if (action === 'video' || action === 'audio') {
          resolvedUrl = optimizeCloudinaryMediaUrl(resolvedUrl);
        }
      } else if (tab === 'record' && action === 'audio') {
        if (isRecordingAudio) {
          setErrorMsg('Hentikan rekaman suara terlebih dahulu sebelum mengunggah.');
          return;
        }
        if (!recordedAudioBlob) {
          setErrorMsg('Silakan rekam suara terlebih dahulu menggunakan tombol Rekam.');
          return;
        }

        setIsUploading(true);
        setProgressState({
          stage: 'compressing',
          percent: 10,
          message: 'Mengompres rekaman suara...',
        });
        resolvedUrl = await uploadAudioFileToCloudinary(recordedAudioBlob, 'Audio', {
          fileName: `cbt_audio_rekaman_${Date.now()}.webm`,
          onProgress: (progress) => setProgressState(progress),
        });
      } else {
        if (!selectedFile) {
          setErrorMsg('Silakan pilih file media dari komputer/perangkat Anda.');
          return;
        }

        setIsUploading(true);

        if (action === 'image') {
          setProgressState({
            stage: 'uploading',
            percent: 60,
            message: 'Mengompres & mengunggah gambar...',
          });
          // Folder "foto" / "syahill_cbt"
          resolvedUrl = await uploadImageFileToCloudinary(selectedFile, 'foto');
        } else if (action === 'video') {
          setProgressState({
            stage: 'compressing',
            percent: 5,
            message: 'Mengompres video...',
          });
          // Folder "Video"
          resolvedUrl = await uploadVideoFileToCloudinary(selectedFile, 'Video', {
            onProgress: (progress) => setProgressState(progress),
          });
        } else if (action === 'audio') {
          setProgressState({
            stage: 'compressing',
            percent: 10,
            message: 'Mengompres audio...',
          });
          // Folder "Audio"
          resolvedUrl = await uploadAudioFileToCloudinary(selectedFile, 'Audio', {
            onProgress: (progress) => setProgressState(progress),
          });
        }
      }

      if (!resolvedUrl) {
        throw new Error('URL media tidak berhasil didapatkan.');
      }

      // Apply resolved media to editor or question/option slot
      if (action === 'image') {
        if (imageDestination === 'slot' && onSetQuestionImage && supportsQuestionImageSlot) {
          onSetQuestionImage(resolvedUrl);
        } else {
          const altText = altInput.trim() || 'Gambar Soal';
          const html = `<img src="${resolvedUrl}" alt="${altText}" class="max-w-full rounded-xl my-2.5 border border-slate-200 shadow-sm" /><p><br></p>`;
          onInsertHtml(html);
        }
      } else if (action === 'video') {
        const optimizedVideoUrl = optimizeCloudinaryMediaUrl(resolvedUrl);
        if (imageDestination === 'slot' && onSetQuestionImage && supportsQuestionImageSlot) {
          onSetQuestionImage(optimizedVideoUrl);
        } else {
          const html = `<video controls src="${optimizedVideoUrl}" class="max-w-full rounded-xl my-3 border border-slate-200 shadow-sm" style="max-height: 380px;"></video><p><br></p>`;
          onInsertHtml(html);
        }
      } else if (action === 'audio') {
        const optimizedAudioUrl = optimizeCloudinaryMediaUrl(resolvedUrl);
        if (imageDestination === 'slot' && onSetQuestionImage && supportsQuestionImageSlot) {
          onSetQuestionImage(optimizedAudioUrl);
        } else {
          const html = `<div class="my-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200"><div class="text-[11px] font-bold text-slate-500 mb-1">Dengarkan Rekaman Audio:</div><audio controls src="${optimizedAudioUrl}" class="w-full"></audio></div><p><br></p>`;
          onInsertHtml(html);
        }
      }

      setIsUploading(false);
      setProgressState(null);
      resetForm();
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses media.';
      setErrorMsg(message);
    } finally {
      setIsUploading(false);
      setProgressState(null);
    }
  };

  const getModalConfig = () => {
    switch (action) {
      case 'image':
        return {
          title: 'Sisipkan Foto / Gambar',
          subtitle: 'Unggah gambar ke Cloudinary (Folder Foto) atau masukkan URL',
          icon: ImageIcon,
          color: 'from-pink-500 to-rose-600',
        };
      case 'video':
        return {
          title: 'Sisipkan Video Pembelajaran',
          subtitle: 'Unggah file video ke Cloudinary (Folder "Video") atau masukkan URL',
          icon: Video,
          color: 'from-purple-500 to-indigo-600',
        };
      case 'audio':
        return {
          title: 'Sisipkan Rekaman Audio',
          subtitle: 'Unggah file audio ke Cloudinary (Folder "Audio") atau masukkan URL',
          icon: Volume2,
          color: 'from-amber-500 to-orange-600',
        };
      case 'table':
        return {
          title: 'Sisipkan Tabel Terstruktur',
          subtitle: 'Tentukan jumlah baris & kolom untuk disisipkan ke editor',
          icon: Table,
          color: 'from-emerald-500 to-teal-600',
        };
      case 'link':
        return {
          title: 'Sisipkan Tautan (Link)',
          subtitle: 'Masukkan alamat web dan teks label rujukan',
          icon: Link2,
          color: 'from-sky-500 to-blue-600',
        };
      default:
        return {
          title: 'Sisipkan Media',
          subtitle: 'Pilih opsi media',
          icon: UploadCloud,
          color: 'from-pink-500 to-sky-500',
        };
    }
  };

  const config = getModalConfig();
  const Icon = config.icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-200 text-slate-800">
        {/* Header */}
        <div className={`px-6 py-4 bg-gradient-to-r ${config.color} text-white flex items-center justify-between`}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shadow-inner">
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold font-display">{config.title}</h3>
              <p className="text-xs text-white/80">{config.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TABLE BUILDER UI */}
          {action === 'table' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Baris
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={tableRows}
                    onChange={(e) => setTableRows(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-center focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <div className="flex gap-1 mt-1.5 justify-center">
                    {[2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTableRows(n)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                          tableRows === n ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Kolom
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={tableCols}
                    onChange={(e) => setTableCols(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-center focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <div className="flex gap-1 mt-1.5 justify-center">
                    {[2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTableCols(n)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                          tableCols === n ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={tableHasHeader}
                  onChange={(e) => setTableHasHeader(e.target.checked)}
                  className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                />
                <span>Sertakan Baris Judul Tabel (Header Baris Pertama)</span>
              </label>

              {/* Table Preview Box */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 overflow-x-auto">
                <div className="text-[11px] font-bold text-slate-500 mb-2">Pratinjau Tabel ({tableRows} × {tableCols}):</div>
                <table className="border-collapse w-full text-[11px]">
                  {tableHasHeader && (
                    <thead>
                      <tr className="bg-slate-200/80">
                        {Array.from({ length: Math.min(6, tableCols) }).map((_, c) => (
                          <th key={c} className="border border-slate-300 p-1.5 font-bold text-left">
                            Kolom {c + 1}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {Array.from({ length: Math.min(4, tableHasHeader ? tableRows - 1 : tableRows) }).map((_, r) => (
                      <tr key={r}>
                        {Array.from({ length: Math.min(6, tableCols) }).map((_, c) => (
                          <td key={c} className="border border-slate-300 p-1.5 text-slate-600">
                            Isi {r + 1}-{c + 1}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* LINK BUILDER UI */}
          {action === 'link' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Alamat URL Tautan <span className="text-rose-500">*</span>
                </label>
                <input
                  type="url"
                  placeholder="https://example.com/artikel"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-sky-500/30"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Teks Label Tautan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Baca Artikel Lengkap di Sini"
                  value={linkTextInput}
                  onChange={(e) => setLinkTextInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-sky-500/30"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={openInNewTab}
                  onChange={(e) => setOpenInNewTab(e.target.checked)}
                  className="w-4 h-4 text-sky-600 rounded focus:ring-sky-500"
                />
                <span>Buka tautan di tab peramban baru (target="_blank")</span>
              </label>
            </div>
          )}

          {/* MEDIA UPLOADER (IMAGE, VIDEO, AUDIO) */}
          {(action === 'image' || action === 'video' || action === 'audio') && (
            <div className="space-y-4">
              {/* Tab Selector */}
              <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setTab('upload')}
                  className={`flex-1 py-1.5 px-2 rounded-lg transition-all cursor-pointer ${
                    tab === 'upload' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Unggah ({action === 'image' ? 'Foto' : action === 'video' ? 'Video' : 'Audio'})
                </button>
                {action === 'audio' && (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setTab('record')}
                    className={`flex-1 py-1.5 px-2 rounded-lg transition-all inline-flex items-center justify-center gap-1 cursor-pointer ${
                      tab === 'record' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Rekam Suara</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setTab('url')}
                  className={`flex-1 py-1.5 px-2 rounded-lg transition-all cursor-pointer ${
                    tab === 'url' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  URL Langsung
                </button>
              </div>

              {tab === 'upload' ? (
                <div className="space-y-3">
                  <div className="border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-2xl p-6 text-center transition-colors">
                    <input
                      type="file"
                      id="media-file-input"
                      disabled={isUploading}
                      accept={
                        action === 'image'
                          ? 'image/*'
                          : action === 'video'
                          ? 'video/mp4,video/webm,video/ogg,video/quicktime'
                          : 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/*'
                      }
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <label
                      htmlFor="media-file-input"
                      className="flex flex-col items-center justify-center cursor-pointer space-y-2"
                    >
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
                        {action === 'image' && <FileImage className="w-6 h-6" />}
                        {action === 'video' && <FileVideo className="w-6 h-6" />}
                        {action === 'audio' && <FileAudio className="w-6 h-6" />}
                      </div>
                      <div>
                        <span className="text-xs font-bold text-blue-600 hover:underline">
                          Klik untuk memilih file
                        </span>
                        <span className="text-xs text-slate-500"> atau seret ke sini</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {action === 'image' &&
                          'Format: JPG, PNG, WebP, GIF • Kompresi otomatis ke Cloudinary folder "foto"'}
                        {action === 'video' &&
                          'Format: MP4, WebM, MOV • Kompresi otomatis ≤720p (24fps, ~800 kbps) ke folder "Video"'}
                        {action === 'audio' &&
                          'Format: MP3, WAV, OGG, M4A • Kompresi otomatis 22.05 kHz Mono (~56 kbps) ke folder "Audio"'}
                      </div>
                    </label>
                  </div>

                  {selectedFile && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate max-w-[280px]">
                          {selectedFile.name}
                        </span>
                        <span className="text-slate-500 text-[11px] tabular-nums">
                          {formatMediaFileSize(selectedFile.size)}
                        </span>
                      </div>

                      {/* Preview */}
                      {action === 'image' && filePreviewUrl && (
                        <div className="mt-2 rounded-lg overflow-hidden border border-slate-200 max-h-40 flex items-center justify-center bg-slate-900/5">
                          <img src={filePreviewUrl} alt="Preview" className="max-h-40 object-contain" />
                        </div>
                      )}

                      {action === 'video' && filePreviewUrl && (
                        <div className="mt-2">
                          <video controls src={filePreviewUrl} className="max-h-40 rounded-lg mx-auto" />
                        </div>
                      )}

                      {action === 'audio' && filePreviewUrl && (
                        <div className="mt-2">
                          <audio controls src={filePreviewUrl} className="w-full" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : tab === 'record' && action === 'audio' ? (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 text-center space-y-3">
                    <div className="flex flex-col items-center gap-2">
                      <div
                        className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                          isRecordingAudio
                            ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30 animate-pulse'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        <Mic className="w-6 h-6" />
                      </div>
                      <div className="text-lg font-mono font-bold text-slate-800 tabular-nums">
                        {formatTimer(recordingSeconds)}
                      </div>
                      <p className="text-[11px] text-slate-500 max-w-xs">
                        {isRecordingAudio
                          ? 'Sedang merekam suara (Mono 22.05 kHz, hemat kuota ~56 kbps)...'
                          : 'Rekam suara langsung untuk soal listening atau instruksi. File dikompres otomatis sebelum diunggah.'}
                      </p>
                    </div>

                    <div className="flex items-center justify-center gap-2">
                      {!isRecordingAudio ? (
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={handleStartAudioRecording}
                          className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>{recordedAudioBlob ? 'Rekam Ulang' : 'Mulai Rekam Suara'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStopAudioRecording}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Hentikan Rekaman</span>
                        </button>
                      )}
                      {recordedAudioBlob && !isRecordingAudio && (
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={() => {
                            setRecordedAudioBlob(null);
                            setRecordedAudioUrl('');
                            setRecordingSeconds(0);
                          }}
                          className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {recordedAudioBlob && recordedAudioUrl && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">Hasil Rekaman Suara</span>
                        <span className="text-slate-500 text-[11px] tabular-nums">
                          {formatMediaFileSize(recordedAudioBlob.size)}
                        </span>
                      </div>
                      <audio controls src={recordedAudioUrl} className="w-full" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      URL {action === 'image' ? 'Gambar' : action === 'video' ? 'Video' : 'Audio'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="url"
                      placeholder={`https://res.cloudinary.com/.../${action === 'image' ? 'foto.jpg' : action === 'video' ? 'video.mp4' : 'audio.mp3'}`}
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-blue-500/30"
                      required
                    />
                  </div>
                </div>
              )}

              {/* Compression & Upload Progress Indicator */}
              {isUploading && progressState && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-sky-900 inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
                      <span>{progressState.message}</span>
                    </span>
                    <span className="text-[11px] font-bold text-sky-700 tabular-nums">
                      {Math.max(0, Math.min(100, Math.round(progressState.percent)))}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-sky-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 to-pink-500 transition-all duration-200"
                      style={{ width: `${Math.max(5, Math.min(100, progressState.percent))}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Alt text for images */}
              {action === 'image' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan Gambar (Alt Text)
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: Diagram Siklus Air atau Ilustrasi Soal"
                    value={altInput}
                    onChange={(e) => setAltInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
              )}

              {/* Option to set as Question/Option Media Slot if supported */}
              {supportsQuestionImageSlot && (action === 'image' || action === 'video' || action === 'audio') && (
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-2">
                  <div className="text-xs font-bold text-blue-900">Penempatan Media:</div>
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="radio"
                        name="media-destination"
                        checked={imageDestination === 'slot'}
                        onChange={() => setImageDestination('slot')}
                        className="text-blue-600 focus:ring-blue-500"
                      />
                      <span>
                        {isTargetingOption
                          ? `Lampirkan sebagai Media Kartu ${targetDescription}`
                          : 'Jadikan Media Lampiran Utama Soal'}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="radio"
                        name="media-destination"
                        checked={imageDestination === 'inline'}
                        onChange={() => setImageDestination('inline')}
                        className="text-blue-600 focus:ring-blue-500"
                      />
                      <span>Sisipkan di dalam teks (Inline)</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              disabled={isUploading}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isUploading || isRecordingAudio}
              className={`px-5 py-2 rounded-xl bg-gradient-to-r ${config.color} text-white text-xs font-bold shadow-md hover:brightness-105 active:scale-95 transition-all cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50`}
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{progressState?.message || 'Mengunggah ke Cloudinary...'}</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Sisipkan Sekarang</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
