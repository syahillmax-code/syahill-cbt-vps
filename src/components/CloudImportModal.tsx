import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CloudUpload,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  FolderTree,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { Question } from '../types';
import {
  questionHasBase64Images,
  uploadQuestionImagesToCloudinary,
} from '../lib/cloudinary';
import { collectUniqueSubjects } from '../utils/examCategories';
import {
  DEFAULT_QUESTION_CATEGORY,
  cleanQuestionCategoryName,
  getCategoriesForSubject,
  isDefaultQuestionCategory,
  type QuestionCategoriesBySubject,
} from '../utils/questionCategories';
import {
  downloadQuestionExcelTemplate,
  parseAikenFormat,
  parseGiftFormat,
  parseMoodleXmlFormat,
  parseQuestionsFromExcelFile,
  parseSmartBulkText,
  parseWordDocxFileWithStats,
} from '../utils/importers';
import { formatQuestionTypeLabel } from '../utils/mathAndText';
import { MathText } from './MathText';

type ImportMode = 'excel' | 'aiken' | 'gift' | 'xml' | 'docx' | 'smart_text' | 'json';

interface CloudImportModalProps {
  open: boolean;
  defaultSubject?: string;
  defaultCategory?: string;
  subjectOptions?: string[];
  categoriesBySubject?: QuestionCategoriesBySubject;
  existingQuestions?: Question[];
  targetExamTitle?: string;
  onClose: () => void;
  onConfirmImport: (questions: Array<Omit<Question, 'id' | 'createdAt'>>) => Promise<void>;
  onRegisterCategory?: (subject: string, categoryName: string) => Promise<void> | void;
  onImportSuccess?: (message: string) => void;
}

const SAMPLE_AIKEN = `Bahasa Arab dari "guru" adalah ...
A. تاجر
B. طبيب
C. مدرس
D. طالب
ANSWER: C

Nilai dari $\\sin 30^\\circ + \\cos 60^\\circ$ adalah ...
A. 0
B. 0.5
C. 1
D. 2
ANSWER: C`;

const SAMPLE_GIFT = `::Kosakata Arab:: Bahasa Arab dari "perpustakaan" adalah ... {=مَكْتَبَةٌ ~مَسْجِدٌ ~فَصْلٌ ~مَلْعَبٌ}

::Logika Dasar:: Surah Al-Fatihah terdiri atas 7 ayat dan disebut Ummul Kitab. {TRUE}`;

const SAMPLE_SMART_TEXT = `1. Hasil dari $\\frac{3}{4} + \\frac{1}{2}$ adalah ...
A. $\\frac{4}{6}$
B. $\\frac{5}{4}$ *
C. $\\frac{3}{8}$
D. $1$

2. Ibu kota negara Indonesia yang baru bernama Nusantara.
A. Benar
B. Salah
Kunci: A`;

const SAMPLE_MOODLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="multichoice">
    <name><text>PG Tunggal</text></name>
    <questiontext format="html"><text><![CDATA[<p>Planet manakah yang dikenal sebagai <b>Planet Merah</b> dalam tata surya?</p>]]></text></questiontext>
    <defaultgrade>10</defaultgrade>
    <single>true</single>
    <answer fraction="0"><text>Venus</text></answer>
    <answer fraction="100"><text>Mars</text></answer>
    <answer fraction="0"><text>Jupiter</text></answer>
    <answer fraction="0"><text>Saturnus</text></answer>
  </question>
  <question type="multichoice">
    <name><text>PG Kompleks</text></name>
    <questiontext format="html"><text><![CDATA[<p>Pilih dua bilangan prima di bawah ini:</p>]]></text></questiontext>
    <defaultgrade>10</defaultgrade>
    <single>false</single>
    <answer fraction="50"><text>2</text></answer>
    <answer fraction="0"><text>4</text></answer>
    <answer fraction="50"><text>7</text></answer>
    <answer fraction="0"><text>9</text></answer>
  </question>
  <question type="truefalse">
    <name><text>Benar Salah</text></name>
    <questiontext format="html"><text><![CDATA[<p>Air murni membeku pada suhu 0 derajat Celcius pada tekanan 1 atm.</p>]]></text></questiontext>
    <defaultgrade>10</defaultgrade>
    <answer fraction="100"><text>true</text></answer>
    <answer fraction="0"><text>false</text></answer>
  </question>
  <question type="matching">
    <name><text>Menjodohkan</text></name>
    <questiontext format="html"><text><![CDATA[<p>Pasangkan besaran fisika berikut dengan satuan SI-nya:</p>]]></text></questiontext>
    <defaultgrade>15</defaultgrade>
    <subquestion><text>Gaya</text><answer><text>Newton</text></answer></subquestion>
    <subquestion><text>Energi</text><answer><text>Joule</text></answer></subquestion>
    <subquestion><text>Daya</text><answer><text>Watt</text></answer></subquestion>
  </question>
  <question type="numerical">
    <name><text>Numerik</text></name>
    <questiontext format="html"><text><![CDATA[<p>Berapa hasil dari 12 &times; 12?</p>]]></text></questiontext>
    <defaultgrade>10</defaultgrade>
    <answer fraction="100"><text>144</text><tolerance>0</tolerance></answer>
  </question>
</quiz>`;

export const CloudImportModal: React.FC<CloudImportModalProps> = ({
  open,
  defaultSubject = '',
  defaultCategory = '',
  subjectOptions = [],
  categoriesBySubject,
  existingQuestions = [],
  targetExamTitle,
  onClose,
  onConfirmImport,
  onRegisterCategory,
  onImportSuccess,
}) => {
  const normalizedOptions = useMemo(
    () => collectUniqueSubjects([defaultSubject, ...subjectOptions]),
    [defaultSubject, subjectOptions]
  );

  const resolveInitialSubject = () =>
    defaultSubject.trim() || normalizedOptions[0] || 'Umum';

  const resolveInitialCategory = () =>
    cleanQuestionCategoryName(defaultCategory) || DEFAULT_QUESTION_CATEGORY;

  const [mode, setMode] = useState<ImportMode>('excel');
  const [subject, setSubject] = useState(resolveInitialSubject);
  const [categoryMode, setCategoryMode] = useState<'existing' | 'new'>('existing');
  const [selectedCategory, setSelectedCategory] = useState(resolveInitialCategory);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [topic, setTopic] = useState('Impor Bank Soal');
  const [rawText, setRawText] = useState('');
  const [xmlFileName, setXmlFileName] = useState('');
  const [isDraggingXml, setIsDraggingXml] = useState(false);
  const [docxFile, setDocxFile] = useState<File | null>(null);
  const [docxFileName, setDocxFileName] = useState('');
  const [isDraggingDocx, setIsDraggingDocx] = useState(false);
  const [processingDocx, setProcessingDocx] = useState(false);
  const [docxUploadedCount, setDocxUploadedCount] = useState<number | null>(null);
  const [preview, setPreview] = useState<Array<Omit<Question, 'id' | 'createdAt'>>>([]);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const parseLockRef = useRef(false);
  const submitLockRef = useRef(false);

  // Sinkronkan Mata Pelajaran & Kategori default setiap kali modal dibuka atau filter berubah
  useEffect(() => {
    if (open) {
      const nextDefault = defaultSubject.trim() || normalizedOptions[0] || 'Umum';
      setSubject(nextDefault);
      setSelectedCategory(cleanQuestionCategoryName(defaultCategory) || DEFAULT_QUESTION_CATEGORY);
      setCategoryMode('existing');
      setNewCategoryInput('');
    }
  }, [open, defaultSubject, defaultCategory, normalizedOptions]);

  const activeSubjectForParse = subject.trim() || defaultSubject.trim() || 'Umum';

  const availableCategories = useMemo(
    () => getCategoriesForSubject(activeSubjectForParse, existingQuestions, categoriesBySubject),
    [activeSubjectForParse, existingQuestions, categoriesBySubject]
  );

  const effectiveTargetCategory = useMemo(() => {
    if (categoryMode === 'new') {
      return cleanQuestionCategoryName(newCategoryInput) || DEFAULT_QUESTION_CATEGORY;
    }
    return cleanQuestionCategoryName(selectedCategory) || DEFAULT_QUESTION_CATEGORY;
  }, [categoryMode, newCategoryInput, selectedCategory]);

  const handleSubjectChange = (nextSubject: string) => {
    setSubject(nextSubject);
    const trimmed = nextSubject.trim();
    if (trimmed) {
      setPreview((prev) =>
        prev.length > 0 ? prev.map((q) => ({ ...q, subject: trimmed })) : prev
      );
    }
  };

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      if (mode === 'excel') {
        const parsed = await parseQuestionsFromExcelFile(file, activeSubjectForParse);
        if (parsed.length === 0) {
          setError('Tidak ditemukan baris soal yang valid. Pastikan kolom Pertanyaan terisi.');
        }
        setPreview(parsed);
      } else if (mode === 'json') {
        const text = await file.text();
        const json = JSON.parse(text);
        const list = Array.isArray(json) ? json : json.questions;
        if (!Array.isArray(list)) {
          throw new Error('File JSON harus berisi array soal atau properti "questions".');
        }
        setPreview(
          list.map((q: Partial<Question>) => {
            const rawJsonSubj = String(q.subject ?? '').trim();
            const resolvedJsonSubj =
              rawJsonSubj &&
              !(
                rawJsonSubj.toLowerCase() === 'umum' &&
                activeSubjectForParse.toLowerCase() !== 'umum'
              )
                ? rawJsonSubj
                : activeSubjectForParse;
            return {
              subject: resolvedJsonSubj,
              topic: q.topic || topic,
              difficulty: q.difficulty || 'sedang',
              type: q.type || 'multiple_choice',
              stimulus: q.stimulus,
              prompt: String(q.prompt || ''),
              imageUrl: q.imageUrl,
              options: Array.isArray(q.options) ? q.options : [],
              optionImages: Array.isArray(q.optionImages) ? q.optionImages : undefined,
              correctAnswer: q.correctAnswer ?? 0,
              matchingPairs: q.matchingPairs,
              clozeBlanks: q.clozeBlanks,
              dragDropItems: q.dragDropItems,
              numericalConfig: q.numericalConfig,
              weight: Number(q.weight ?? (q.type === 'description' ? 0 : 10)),
              explanation: q.explanation || '',
            };
          })
        );
      } else if (mode === 'xml') {
        const text = await file.text();
        setXmlFileName(file.name);
        setRawText(text);
        runTextParser('xml', text);
      } else if (mode === 'docx') {
        setDocxFile(file);
        setDocxFileName(file.name);
        await runDocxParser(file);
      } else {
        const text = await file.text();
        setRawText(text);
        runTextParser(mode, text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runDocxParser = async (targetFile: File | null = docxFile) => {
    if (parseLockRef.current) return;
    if (!targetFile) {
      setError('Pilih atau seret file Microsoft Word (.docx) terlebih dahulu.');
      return;
    }
    parseLockRef.current = true;
    setError('');
    setDocxUploadedCount(null);
    setProcessingDocx(true);
    setUploadStatusMsg('Membaca struktur XML & gambar dokumen Word (.docx)...');
    try {
      const { questions: parsed, uniqueImagesUploaded } = await parseWordDocxFileWithStats(
        targetFile,
        activeSubjectForParse,
        topic,
        (status) => {
          setUploadStatusMsg(status);
        }
      );
      if (parsed.length === 0) {
        setError(
          'Belum ada soal yang terdeteksi dari dokumen Word ini. Pastikan soal diberi nomor (1., 2., ...) atau format tabel Benar/Salah.'
        );
      }
      setDocxUploadedCount(uniqueImagesUploaded);
      setPreview(parsed);
      console.info(
        `[Word .docx Importer] Berhasil mengunggah ${uniqueImagesUploaded} gambar unik & memproses ${parsed.length} soal.`
      );
    } catch (err) {
      setPreview([]);
      setDocxUploadedCount(null);
      setError(err instanceof Error ? err.message : 'Gagal membaca file Word (.docx).');
    } finally {
      parseLockRef.current = false;
      setProcessingDocx(false);
      setUploadStatusMsg('');
    }
  };

  const handleDocxDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingDocx(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    setDocxFile(file);
    setDocxFileName(file.name);
    await runDocxParser(file);
  };

  const handleXmlDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingXml(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      setXmlFileName(file.name);
      setRawText(text);
      runTextParser('xml', text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file XML.');
    }
  };

  const runTextParser = (activeMode: ImportMode, input: string) => {
    setError('');
    try {
      let parsed: Array<Omit<Question, 'id' | 'createdAt'>> = [];
      if (activeMode === 'aiken') {
        parsed = parseAikenFormat(input, activeSubjectForParse, topic);
      } else if (activeMode === 'gift') {
        parsed = parseGiftFormat(input, activeSubjectForParse, topic);
      } else if (activeMode === 'xml') {
        parsed = parseMoodleXmlFormat(input, activeSubjectForParse, topic);
      } else if (activeMode === 'smart_text') {
        parsed = parseSmartBulkText(input, activeSubjectForParse, topic);
      }
      if (parsed.length === 0) {
        setError('Belum ada soal yang terdeteksi. Periksa kembali format penulisan atau muat contoh.');
      }
      setPreview(parsed);
    } catch (err) {
      setPreview([]);
      setError(err instanceof Error ? err.message : 'Gagal memproses naskah soal.');
    }
  };

  const loadSample = () => {
    setError('');
    setXmlFileName('');
    if (mode === 'aiken') {
      setRawText(SAMPLE_AIKEN);
      setPreview(parseAikenFormat(SAMPLE_AIKEN, activeSubjectForParse, topic));
    } else if (mode === 'gift') {
      setRawText(SAMPLE_GIFT);
      setPreview(parseGiftFormat(SAMPLE_GIFT, activeSubjectForParse, topic));
    } else if (mode === 'xml') {
      setRawText(SAMPLE_MOODLE_XML);
      setPreview(parseMoodleXmlFormat(SAMPLE_MOODLE_XML, activeSubjectForParse, topic));
    } else if (mode === 'smart_text') {
      setRawText(SAMPLE_SMART_TEXT);
      setPreview(parseSmartBulkText(SAMPLE_SMART_TEXT, activeSubjectForParse, topic));
    }
  };

  const handleSaveImport = async () => {
    if (submitLockRef.current || preview.length === 0 || importing || processingDocx) return;
    const resolvedCategory =
      categoryMode === 'new'
        ? cleanQuestionCategoryName(newCategoryInput)
        : cleanQuestionCategoryName(selectedCategory) || DEFAULT_QUESTION_CATEGORY;
    if (categoryMode === 'new' && !resolvedCategory) {
      setError('Masukkan nama kategori baru terlebih dahulu atau pilih kategori yang sudah ada.');
      return;
    }

    submitLockRef.current = true;
    setError('');
    setImporting(true);
    try {
      const imageCache = new Map<string, string>();
      const prepared: Array<Omit<Question, 'id' | 'createdAt'>> = [];
      const totalWithImages = preview.filter((q) => questionHasBase64Images(q)).length;
      let uploadedCount = 0;

      const finalSelectedSubject = subject.trim() || defaultSubject.trim() || 'Umum';
      const normalizedCategoryValue = isDefaultQuestionCategory(resolvedCategory)
        ? undefined
        : resolvedCategory;

      if (normalizedCategoryValue && onRegisterCategory) {
        await onRegisterCategory(finalSelectedSubject, normalizedCategoryValue);
      }

      for (const q of preview) {
        const rawSubj = String(q.subject ?? '').trim();
        const ensuredSubject =
          rawSubj &&
          !(
            rawSubj.toLowerCase() === 'umum' &&
            finalSelectedSubject.toLowerCase() !== 'umum'
          )
            ? rawSubj
            : finalSelectedSubject;
        const normalizedQ: Omit<Question, 'id' | 'createdAt'> = {
          ...q,
          subject: ensuredSubject,
          category: normalizedCategoryValue,
        };
        if (questionHasBase64Images(normalizedQ)) {
          uploadedCount += 1;
          setUploadStatusMsg(
            `Mengunggah gambar ke cloud... (${uploadedCount}/${totalWithImages})`
          );
          prepared.push(await uploadQuestionImagesToCloudinary(normalizedQ, imageCache));
        } else {
          prepared.push(normalizedQ);
        }
      }

      const seenSignatures = new Set<string>();
      const dedupedPrepared = prepared.filter((q) => {
        const sig = [
          q.type,
          (q.prompt || '').replace(/\s+/g, ' ').trim().toLowerCase(),
          (q.options || []).map((opt) => opt.replace(/\s+/g, ' ').trim().toLowerCase()).join('|'),
          (q.stimulus || '').replace(/\s+/g, ' ').trim().toLowerCase(),
        ].join('::');
        if (seenSignatures.has(sig)) return false;
        seenSignatures.add(sig);
        return true;
      });

      setUploadStatusMsg('Menyimpan soal ke Server Cloud...');
      await onConfirmImport(dedupedPrepared);
      const targetCategoryLabel = normalizedCategoryValue || DEFAULT_QUESTION_CATEGORY;
      const summaryMessage =
        mode === 'docx' && docxUploadedCount !== null && docxUploadedCount > 0
          ? `Berhasil mengunggah ${docxUploadedCount} gambar unik & mengimpor ${dedupedPrepared.length} soal ke kategori "${targetCategoryLabel}"`
          : `Berhasil mengimpor ${dedupedPrepared.length} soal ke kategori "${targetCategoryLabel}"`;
      onImportSuccess?.(summaryMessage);
      setPreview([]);
      setRawText('');
      setXmlFileName('');
      setDocxFile(null);
      setDocxFileName('');
      setDocxUploadedCount(null);
      setNewCategoryInput('');
      setCategoryMode('existing');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal impor.');
    } finally {
      submitLockRef.current = false;
      setImporting(false);
      setUploadStatusMsg('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
      <div className="cbt-surface rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center">
              <CloudUpload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 font-display">
                Impor Soal Multi-Format
              </h2>
              <p className="text-xs text-slate-500">
                {targetExamTitle
                  ? `Soal akan langsung masuk ke Bank Soal & ujian "${targetExamTitle}"`
                  : 'Impor massal dari Excel, CSV, Aiken, GIFT, XML (Moodle), Word (.docx), atau Salin-Tempel'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#FDF7FB]">
          {/* Mode Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'excel', label: 'Excel / CSV (.xlsx)', icon: FileSpreadsheet },
                { id: 'aiken', label: 'Aiken (Moodle)', icon: FileText },
                { id: 'gift', label: 'GIFT (Moodle)', icon: FileText },
                { id: 'xml', label: 'XML (Moodle)', icon: FileCode2 },
                { id: 'docx', label: 'Word (.docx)', icon: FileText },
                { id: 'smart_text', label: 'Tempel Teks Word/PDF', icon: Sparkles },
                { id: 'json', label: 'Paket JSON Cloud', icon: CloudUpload },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setPreview([]);
                    setError('');
                    setXmlFileName('');
                    setDocxUploadedCount(null);
                    setIsDraggingXml(false);
                    setIsDraggingDocx(false);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-sm'
                      : 'bg-white text-slate-600 border border-pink-100 hover:bg-pink-50/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Default Subject & Topic */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Mata Pelajaran
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  list="cloud-import-subject-options"
                  value={subject}
                  onChange={(e) => handleSubjectChange(e.target.value)}
                  placeholder="Contoh: IPA, Bahasa Inggris"
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400/35"
                />
                {normalizedOptions.length > 0 && (
                  <select
                    aria-label="Pilih cepat Mata Pelajaran"
                    value={
                      normalizedOptions.find(
                        (opt) => opt.toLowerCase() === subject.trim().toLowerCase()
                      ) ?? ''
                    }
                    onChange={(e) => {
                      if (e.target.value) handleSubjectChange(e.target.value);
                    }}
                    className="px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 max-w-[165px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-pink-400/35"
                  >
                    <option value="">Pilih Mapel...</option>
                    {normalizedOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="Umum">Umum</option>
                  </select>
                )}
              </div>
              <datalist id="cloud-import-subject-options">
                {normalizedOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
                <option value="Umum" />
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Topik / Bab Materi
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400/35"
              />
            </div>
          </div>

          {/* Target Category / Packet Picker (Moodle-style) */}
          <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-sky-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <FolderTree className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Kategori / Paket Soal Tujuan
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pisahkan soal baru agar tidak tercampur dengan soal lama pada mapel{' '}
                    <span className="font-semibold text-indigo-700">{activeSubjectForParse}</span>
                  </p>
                </div>
              </div>
              <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setCategoryMode('existing')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    categoryMode === 'existing'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Pilih Kategori Tujuan
                </button>
                <button
                  type="button"
                  onClick={() => setCategoryMode('new')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    categoryMode === 'new'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <FolderPlus className="w-3 h-3" />
                  <span>Buat Kategori Baru</span>
                </button>
              </div>
            </div>

            {categoryMode === 'existing' ? (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
                <select
                  aria-label="Pilih Kategori Tujuan Impor"
                  value={
                    availableCategories.find(
                      (c) => c.toLowerCase() === selectedCategory.trim().toLowerCase()
                    ) ?? selectedCategory
                  }
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-indigo-200 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400/35"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  {!availableCategories.some(
                    (c) => c.toLowerCase() === selectedCategory.trim().toLowerCase()
                  ) &&
                    selectedCategory.trim() && (
                      <option value={selectedCategory}>{selectedCategory}</option>
                    )}
                </select>
                <span className="text-[11px] text-slate-500 px-1">
                  Semua soal hasil impor masuk ke kategori ini.
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={newCategoryInput}
                  onChange={(e) => setNewCategoryInput(e.target.value)}
                  placeholder='Contoh: "ASAS Kelas 7 - Paket A" atau "PTS Ganjil Kelas 8"'
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-emerald-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400/35"
                />
                <p className="text-[11px] text-emerald-700">
                  Kategori baru akan dibuat otomatis di dalam folder mapel{' '}
                  <strong>{activeSubjectForParse}</strong> saat tombol impor diklik.
                </p>
              </div>
            )}
          </div>

          {/* Input Zone */}
          {mode === 'excel' || mode === 'json' ? (
            <div className="rounded-2xl border-2 border-dashed border-pink-200 bg-white p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center mx-auto">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-800">
                  {mode === 'excel'
                    ? 'Unggah File Excel (.xlsx, .xls) atau CSV'
                    : 'Unggah File Paket Soal JSON'}
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
                  {mode === 'excel'
                    ? 'Mendukung kolom: Mata Pelajaran, Topik, Kesulitan, Tipe, Pertanyaan, Opsi A–E, Kunci, Bobot, dan Pembahasan. Mendukung rumus $...$ dan teks Arab.'
                    : 'Gunakan file ekspor JSON dari Bank Soal Syahill CBT Online.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <label className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2 shadow-sm">
                  <Upload className="w-4 h-4" />
                  <span>Pilih File {mode === 'excel' ? 'Excel / CSV' : 'JSON'}</span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={mode === 'excel' ? '.xlsx,.xls,.csv' : '.json'}
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {mode === 'excel' && (
                  <button
                    type="button"
                    onClick={downloadQuestionExcelTemplate}
                    className="px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Template Excel</span>
                  </button>
                )}
              </div>
            </div>
          ) : mode === 'xml' ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingXml(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingXml(false);
                }}
                onDrop={handleXmlDrop}
                className={`rounded-2xl border-2 border-dashed p-5 text-center space-y-3 transition-colors ${
                  isDraggingXml
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-blue-200 bg-white'
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                  <FileCode2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Seret &amp; Lepas File Moodle XML (.xml) atau Pilih File
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-xl mx-auto">
                    Mendukung ekspor Moodle XML standar: Pilihan Ganda, PG Kompleks, Benar/Salah, Mencocokkan, Isian Singkat, Numerik, Esai, Deskripsi, serta gambar bawaan Base64.
                  </p>
                  {xmlFileName && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>File dimuat: {xmlFileName}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <label className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2 shadow-sm">
                    <Upload className="w-4 h-4" />
                    <span>Pilih File .XML</span>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".xml,text/xml,application/xml"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={loadSample}
                    className="px-3.5 py-2 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                  >
                    Muat Contoh Moodle XML
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Atau tempel kode XML Moodle secara langsung:
                </label>
                <textarea
                  rows={6}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Tempel kode Moodle XML (<quiz><question type=&quot;multichoice&quot;>...</question></quiz>) di sini..."
                  className="w-full p-4 rounded-2xl bg-white border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => runTextParser('xml', rawText)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Proses &amp; Pratinjau Soal
                </button>
              </div>
            </div>
          ) : mode === 'docx' ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingDocx(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingDocx(false);
                }}
                onDrop={handleDocxDrop}
                className={`rounded-2xl border-2 border-dashed p-6 text-center space-y-3.5 transition-colors ${
                  isDraggingDocx
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-blue-200 bg-white'
                }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Seret &amp; Lepas File Microsoft Word (.docx) atau Pilih File
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-xl mx-auto leading-relaxed">
                    Gambar di dalam Word otomatis diekstrak menjadi gambar soal (termasuk gambar di atas teks bacaan/stimulus untuk beberapa nomor soal sekaligus). Mendeteksi Pilihan Ganda (<code className="text-slate-700">A–D</code>), PG Kompleks (<code className="text-slate-700">☐</code>), tabel <code className="text-slate-700">Pernyataan | Benar | Salah</code>, dan tabel Kisi-Kisi &amp; Kunci Jawaban di bagian bawah dokumen.
                  </p>
                  {docxFileName && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                      <FileText className="w-3.5 h-3.5" />
                      <span>File dimuat: {docxFileName}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <label className="px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2 shadow-sm">
                    <Upload className="w-4 h-4" />
                    <span>Pilih File .DOCX</span>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!docxFile || processingDocx}
                    onClick={() => runDocxParser()}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    {processingDocx ? 'Memproses Dokumen...' : 'Proses & Pratinjau Soal'}
                  </button>
                </div>
                {processingDocx && uploadStatusMsg && (
                  <p className="text-xs font-medium text-blue-600 animate-pulse">
                    {uploadStatusMsg}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  {mode === 'aiken' && 'Tempel teks format Aiken (A. / B. / ANSWER: C) atau unggah file .txt'}
                  {mode === 'gift' && 'Tempel teks format GIFT Moodle ({=Benar ~Salah}) atau unggah file .txt'}
                  {mode === 'smart_text' && 'Tempel soal bernomor dari Word/PDF (beri tanda * pada opsi benar atau tulis Kunci: A)'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadSample}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                  >
                    Muat Contoh Format
                  </button>
                  <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer">
                    Unggah .TXT
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".txt"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <textarea
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Tempel naskah soal di sini..."
                className="w-full p-4 rounded-2xl bg-white border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => runTextParser(mode, rawText)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Proses &amp; Pratinjau Soal
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Preview List */}
          {preview.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {mode === 'docx' && docxUploadedCount !== null && docxUploadedCount > 0
                      ? `Berhasil mengunggah ${docxUploadedCount} gambar unik & mendeteksi ${preview.length} soal`
                      : `${preview.length} soal siap diimpor`}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {preview.map((q, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-xl border border-slate-200 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-blue-700">
                        Soal #{idx + 1} · {q.subject}
                        {q.topic ? ` (${q.topic})` : ''}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">
                          {effectiveTargetCategory}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-semibold">
                          {formatQuestionTypeLabel(q.type)}
                        </span>
                        <span className="text-slate-500">Bobot {q.weight}</span>
                      </div>
                    </div>

                    {(q.stimulus || q.imageUrl) && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 text-xs text-slate-700 space-y-2">
                        <div className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">
                          {q.stimulus ? 'Wacana / Stimulus' : 'Gambar / Ilustrasi Soal'}
                        </div>
                        {q.imageUrl && (
                          <div>
                            <img
                              src={q.imageUrl}
                              alt={`Ilustrasi Wacana Soal ${idx + 1}`}
                              className="max-h-36 rounded-lg border border-slate-200 bg-white object-contain p-1"
                            />
                          </div>
                        )}
                        {q.stimulus && (
                          <MathText text={q.stimulus} className="block text-left" />
                        )}
                      </div>
                    )}

                    <div className="text-sm font-medium text-slate-800">
                      <MathText text={q.prompt} />
                    </div>

                    {q.type === 'true_false' && q.options.length > 0 ? (
                      <div className="space-y-1 pt-1">
                        {q.options.map((stmt, sIdx) => {
                          const keyArr = Array.isArray(q.correctAnswer)
                            ? q.correctAnswer.map(Number)
                            : [Number(q.correctAnswer) || 0];
                          const isTrue = (keyArr[sIdx] ?? 0) === 0;
                          return (
                            <div
                              key={sIdx}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2"
                            >
                              <MathText text={stmt} />
                              <span
                                className={`font-bold shrink-0 ${
                                  isTrue ? 'text-emerald-700' : 'text-rose-600'
                                }`}
                              >
                                {isTrue ? 'Benar' : 'Salah'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'matching' && (q.matchingPairs?.length ?? 0) > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(q.matchingPairs ?? []).map((p, pIdx) => (
                          <span
                            key={pIdx}
                            className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                          >
                            {p.left} → <strong className="text-emerald-700">{p.right}</strong>
                          </span>
                        ))}
                      </div>
                    ) : q.type === 'numerical' && q.numericalConfig ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                        <span>
                          Kunci Numerik: {q.numericalConfig.answer}
                          {q.numericalConfig.tolerance > 0 ? ` (±${q.numericalConfig.tolerance})` : ''}
                          {q.numericalConfig.unit ? ` ${q.numericalConfig.unit}` : ''}
                        </span>
                      </div>
                    ) : q.type === 'short_answer' ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                        <span>Kunci Isian: {String(q.correctAnswer || '-')}</span>
                      </div>
                    ) : (
                      q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {q.options.map((opt, oIdx) => {
                            const isKey = Array.isArray(q.correctAnswer)
                              ? q.correctAnswer.includes(oIdx)
                              : Number(q.correctAnswer) === oIdx;
                            const optImg = q.optionImages?.[oIdx];
                            return (
                              <div
                                key={oIdx}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 ${
                                  isKey
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-semibold'
                                    : 'bg-slate-50 border-slate-200 text-slate-600'
                                }`}
                              >
                                {q.type === 'multiple_select' ? (
                                  <span
                                    className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${
                                      isKey
                                        ? 'bg-emerald-600 border-emerald-600 text-white'
                                        : 'bg-white border-slate-400'
                                    }`}
                                  >
                                    {isKey && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                ) : (
                                  <span>{String.fromCharCode(65 + oIdx)}.</span>
                                )}
                                <div className="flex flex-col gap-1 min-w-0">
                                  {opt && <MathText text={opt} />}
                                  {optImg && (
                                    <img
                                      src={optImg}
                                      alt={`Gambar Opsi ${oIdx + 1}`}
                                      className="max-h-16 rounded border border-slate-200 bg-white object-contain p-0.5 self-start"
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )
                    )}

                    {q.explanation && (
                      <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 p-2 text-[11px] text-amber-900">
                        <span className="font-bold text-amber-800">Pembahasan: </span>
                        <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200/80 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-blue-600 min-h-[1rem]">
            {importing && uploadStatusMsg ? (
              <span className="animate-pulse">{uploadStatusMsg}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={preview.length === 0 || importing || processingDocx}
              onClick={handleSaveImport}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {importing
                ? uploadStatusMsg || 'Mengimpor ke Cloud...'
                : `Impor ${preview.length > 0 ? preview.length : ''} Soal Sekarang`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
