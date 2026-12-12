import katex from 'katex';

const ARABIC_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const RICH_HTML_TAG_REGEX =
  /<\/?(?:b|strong|i|em|u|br|p|div|ul|ol|li|sub|sup|span|h[1-6]|blockquote|table|thead|tbody|tfoot|tr|th|td|caption|img|video|audio|source|a)(?:\s[^>]*)?>/i;

export function containsRichHtmlTags(text: string): boolean {
  return RICH_HTML_TAG_REGEX.test(text);
}

export function optimizeCloudinaryMediaUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (!trimmed.toLowerCase().includes('cloudinary.com')) return trimmed;
  if (!trimmed.includes('/video/upload/')) return trimmed;
  // Already has q_auto transformation right after /video/upload/
  if (/\/video\/upload\/[^/]*q_auto/i.test(trimmed)) return trimmed;
  return trimmed.replace('/video/upload/', '/video/upload/q_auto:eco/');
}

export function isAudioMedia(urlOrHtml: string): boolean {
  if (!urlOrHtml) return false;
  if (/<video\b/i.test(urlOrHtml)) return false;
  return (
    /<audio\b/i.test(urlOrHtml) ||
    /\.(mp3|wav|ogg|oga|opus|m4a|aac)(\?|$)/i.test(urlOrHtml) ||
    /\/audio\/upload\//i.test(urlOrHtml) ||
    /\/audio\//i.test(urlOrHtml) ||
    /cbt_audio_|rekaman_audio/i.test(urlOrHtml)
  );
}

export function isVideoMedia(urlOrHtml: string): boolean {
  if (!urlOrHtml) return false;
  if (/<video\b/i.test(urlOrHtml)) return true;
  if (isAudioMedia(urlOrHtml)) return false;
  return (
    /\.(mp4|webm|ogg|mov)(\?|$)/i.test(urlOrHtml) ||
    urlOrHtml.includes('/video/upload/')
  );
}

export function stripHtmlToText(input: string): string {
  if (!input) return '';
  if (!containsRichHtmlTags(input) && !/&(?:nbsp|lt|gt|amp|quot|#\d+);/i.test(input)) {
    return input;
  }
  const withBreaks = input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '');

  return withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\u200B/g, '');
}

export function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const ALLOWED_HTML_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'br',
  'p',
  'div',
  'span',
  'ul',
  'ol',
  'li',
  'sub',
  'sup',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'img',
  'video',
  'audio',
  'source',
  'a',
]);

const ALIGNABLE_BLOCK_TAGS = new Set([
  'p',
  'div',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
]);

const BLOCK_DROP_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'meta',
  'link',
  'col',
  'colgroup',
]);

export type SafeTextAlign = 'left' | 'center' | 'right' | 'justify';

function extractSafeTextAlign(el: Element): SafeTextAlign | null {
  const styleAttr = el.getAttribute('style') ?? '';
  const styleMatch = styleAttr.match(/text-align\s*:\s*(left|center|right|justify|start|end)/i);
  const rawAlign = (styleMatch?.[1] ?? el.getAttribute('align') ?? '').trim().toLowerCase();
  if (rawAlign === 'center') return 'center';
  if (rawAlign === 'right' || rawAlign === 'end') return 'right';
  if (rawAlign === 'justify') return 'justify';
  if (rawAlign === 'left' || rawAlign === 'start') return 'left';
  return null;
}

function extractSafeDimensions(el: Element): { width?: string; height?: string } {
  const styleAttr = el.getAttribute('style') ?? '';
  let width: string | undefined;
  let height: string | undefined;

  const widthMatch = styleAttr.match(/(?:^|;)\s*width\s*:\s*([0-9.]+(?:px|%|em|rem)|auto)/i);
  if (widthMatch) {
    width = widthMatch[1].toLowerCase();
  }

  const heightMatch = styleAttr.match(/(?:^|;)\s*height\s*:\s*([0-9.]+(?:px|%|em|rem)|auto)/i);
  if (heightMatch) {
    height = heightMatch[1].toLowerCase();
  }

  return { width, height };
}

const SAFE_NAMED_CSS_COLORS = new Set([
  'black',
  'white',
  'red',
  'blue',
  'green',
  'yellow',
  'orange',
  'purple',
  'pink',
  'gray',
  'grey',
  'brown',
  'cyan',
  'magenta',
  'navy',
  'teal',
  'olive',
  'maroon',
  'lime',
  'aqua',
  'silver',
  'gold',
  'indigo',
  'violet',
  'crimson',
  'coral',
  'darkred',
  'darkblue',
  'darkgreen',
  'darkgray',
  'darkgrey',
  'lightgray',
  'lightgrey',
  'lightblue',
  'lightgreen',
  'lightyellow',
  'lightpink',
]);

export function extractSafeCssColor(rawValue: string | null | undefined): string | null {
  if (!rawValue) return null;
  const cleaned = rawValue.replace(/!important/gi, '').trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'transparent' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset' ||
    lower === 'currentcolor' ||
    lower === 'none'
  ) {
    return null;
  }

  // Hex: #RGB or #RRGGBB
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(cleaned)) {
    return cleaned.toUpperCase();
  }

  // rgb(r, g, b)
  const rgbMatch = cleaned.match(
    /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return `rgb(${r}, ${g}, ${b})`;
    }
    return null;
  }

  // rgba(r, g, b, a) — skip fully transparent
  const rgbaMatch = cleaned.match(
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?|\.\d+)\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const a = Number(rgbaMatch[4]);
    if (r <= 255 && g <= 255 && b <= 255 && a > 0 && a <= 1) {
      return a === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`;
    }
    return null;
  }

  if (SAFE_NAMED_CSS_COLORS.has(lower)) {
    return lower;
  }

  return null;
}

function extractSafeColorStylesFromElement(el: Element): {
  color: string | null;
  backgroundColor: string | null;
} {
  const styleAttr = el.getAttribute('style') ?? '';
  const colorMatch = styleAttr.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
  const bgMatch = styleAttr.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);

  const color =
    extractSafeCssColor(colorMatch?.[1]) ??
    (el.tagName.toLowerCase() === 'font' ? extractSafeCssColor(el.getAttribute('color')) : null);
  const backgroundColor = extractSafeCssColor(bgMatch?.[1]);

  return { color, backgroundColor };
}

export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (!/<[a-z!/][\s\S]*>/i.test(rawHtml)) {
    return rawHtml;
  }
  if (typeof DOMParser === 'undefined') {
    return rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  const doc = new DOMParser().parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const cleanNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtmlText(node.textContent ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (BLOCK_DROP_TAGS.has(tag)) {
      return '';
    }

    const inner = Array.from(el.childNodes).map(cleanNode).join('');

    if (tag === 'br') {
      return '<br>';
    }

    // Handle MS Word / CSS font-weight, font-style, text color, and highlight on spans/fonts/marks
    if (tag === 'span' || tag === 'font' || tag === 'mark') {
      const styleAttr = el.getAttribute('style') ?? '';
      const isBold = /font-weight\s*:\s*(bold|[6-9]00)/i.test(styleAttr);
      const isItalic = /font-style\s*:\s*italic/i.test(styleAttr);
      const { color, backgroundColor } = extractSafeColorStylesFromElement(el);
      const effectiveBg = backgroundColor ?? (tag === 'mark' ? '#FEF08A' : null);

      let wrapped = inner;
      if (isBold) wrapped = `<b>${wrapped}</b>`;
      if (isItalic) wrapped = `<i>${wrapped}</i>`;

      const safeStyles: string[] = [];
      if (color) safeStyles.push(`color: ${color}`);
      if (effectiveBg) safeStyles.push(`background-color: ${effectiveBg}`);

      if (safeStyles.length > 0) {
        return `<span style="${safeStyles.join('; ')}">${wrapped}</span>`;
      }
      return wrapped;
    }

    if (tag === 'img') {
      const src = (el.getAttribute('src') || '').trim();
      if (!src || src.toLowerCase().startsWith('javascript:')) return '';
      const alt = el.getAttribute('alt') || 'Gambar';
      return `<img src="${src}" alt="${escapeHtmlText(alt)}" class="max-w-full rounded-xl my-2.5 border border-slate-200 dark:border-slate-700 shadow-sm" />`;
    }

    if (tag === 'video') {
      const src = optimizeCloudinaryMediaUrl((el.getAttribute('src') || '').trim());
      const styleAttr = el.getAttribute('style') || 'max-height: 380px;';
      return `<video controls src="${src}" class="max-w-full rounded-xl my-3 border border-slate-200 dark:border-slate-700 shadow-sm" style="${styleAttr}">${inner}</video>`;
    }

    if (tag === 'audio') {
      const src = optimizeCloudinaryMediaUrl((el.getAttribute('src') || '').trim());
      return `<audio controls src="${src}" class="w-full my-2">${inner}</audio>`;
    }

    if (tag === 'source') {
      const src = optimizeCloudinaryMediaUrl((el.getAttribute('src') || '').trim());
      const type = el.getAttribute('type') || '';
      return `<source src="${src}"${type ? ` type="${type}"` : ''} />`;
    }

    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      if (!href || href.toLowerCase().startsWith('javascript:')) return inner;
      return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="text-blue-600 dark:text-blue-400 font-semibold underline hover:text-blue-800">${inner}</a>`;
    }

    if (tag === 'table') {
      const { width } = extractSafeDimensions(el);
      const widthStyle = width ? ` style="width: ${width};"` : '';
      return `<table class="border-collapse w-auto max-w-full my-2.5 border border-slate-300 dark:border-slate-700 text-xs"${widthStyle}>${inner}</table>`;
    }

    if (tag === 'th') {
      const colspan = el.getAttribute('colspan');
      const rowspan = el.getAttribute('rowspan');
      const align = extractSafeTextAlign(el);
      const { width, height } = extractSafeDimensions(el);
      const styles: string[] = [];
      if (align) styles.push(`text-align: ${align}`);
      if (width) styles.push(`width: ${width}`);
      if (height) styles.push(`height: ${height}`);
      const spanAttr = `${colspan ? ` colspan="${colspan}"` : ''}${rowspan ? ` rowspan="${rowspan}"` : ''}${
        styles.length > 0 ? ` style="${styles.join('; ')}"` : ''
      }`;
      const trimmed = inner.trim();
      const content = !trimmed || trimmed === '<br>' || trimmed === '<p><br></p>' ? '&nbsp;' : inner;
      return `<th class="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/90 px-3 py-1.5 font-bold text-left text-xs"${spanAttr}>${content}</th>`;
    }

    if (tag === 'td') {
      const colspan = el.getAttribute('colspan');
      const rowspan = el.getAttribute('rowspan');
      const align = extractSafeTextAlign(el);
      const { width, height } = extractSafeDimensions(el);
      const styles: string[] = [];
      if (align) styles.push(`text-align: ${align}`);
      if (width) styles.push(`width: ${width}`);
      if (height) styles.push(`height: ${height}`);
      const spanAttr = `${colspan ? ` colspan="${colspan}"` : ''}${rowspan ? ` rowspan="${rowspan}"` : ''}${
        styles.length > 0 ? ` style="${styles.join('; ')}"` : ''
      }`;
      const trimmed = inner.trim();
      const content = !trimmed || trimmed === '<br>' || trimmed === '<p><br></p>' ? '&nbsp;' : inner;
      return `<td class="border border-slate-300 dark:border-slate-700 px-3 py-1.5 align-top text-xs"${spanAttr}>${content}</td>`;
    }

    if (tag === 'tr') {
      const { height } = extractSafeDimensions(el);
      const styleAttr = height ? ` style="height: ${height};"` : '';
      return `<tr${styleAttr}>${inner}</tr>`;
    }

    if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot' || tag === 'caption') {
      return `<${tag}>${inner}</${tag}>`;
    }

    if (!ALLOWED_HTML_TAGS.has(tag)) {
      return inner;
    }

    const dir = el.getAttribute('dir');
    const dirAttr = dir === 'rtl' || dir === 'ltr' || dir === 'auto' ? ` dir="${dir}"` : '';
    const align = ALIGNABLE_BLOCK_TAGS.has(tag) ? extractSafeTextAlign(el) : null;
    const styleAttr = align ? ` style="text-align: ${align};"` : '';
    return `<${tag}${dirAttr}${styleAttr}>${inner}</${tag}>`;
  };

  return Array.from(root.childNodes).map(cleanNode).join('');
}

export function createEmptyTableHtml(rows = 3, cols = 3, hasHeader = true): string {
  const safeRows = Math.max(1, Math.min(25, rows));
  const safeCols = Math.max(1, Math.min(12, cols));
  let html =
    '<table class="border-collapse w-auto max-w-full my-2.5 border border-slate-300 dark:border-slate-700 text-xs">';
  if (hasHeader) {
    html += '<thead><tr class="bg-slate-100 dark:bg-slate-800/90">';
    for (let c = 1; c <= safeCols; c++) {
      html += `<th class="border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-bold text-left text-xs">Kolom ${c}</th>`;
    }
    html += '</tr></thead>';
  }
  html += '<tbody>';
  const dataRows = hasHeader ? Math.max(1, safeRows - 1) : safeRows;
  for (let r = 1; r <= dataRows; r++) {
    html += '<tr>';
    for (let c = 1; c <= safeCols; c++) {
      html += `<td class="border border-slate-300 dark:border-slate-700 px-3 py-1.5 align-top text-xs">Data ${r}.${c}</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  return html;
}

export function parseTabDelimitedTextToTableHtml(rawText: string): string | null {
  if (!rawText || !rawText.includes('\t')) return null;
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;

  const parsedRows = lines.map((line) => line.split('\t').map((c) => c.trim()));
  const maxCols = Math.max(...parsedRows.map((r) => r.length));
  if (maxCols < 2) return null;

  let html =
    '<table class="border-collapse w-auto max-w-full my-2.5 border border-slate-300 dark:border-slate-700 text-xs"><thead><tr class="bg-slate-100 dark:bg-slate-800/90">';
  const headerRow = parsedRows[0];
  for (let c = 0; c < maxCols; c++) {
    const val = headerRow[c] || `Kolom ${c + 1}`;
    html += `<th class="border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-bold text-left text-xs">${escapeHtmlText(
      val
    )}</th>`;
  }
  html += '</tr></thead><tbody>';

  for (let r = 1; r < parsedRows.length; r++) {
    html += '<tr>';
    const row = parsedRows[r];
    for (let c = 0; c < maxCols; c++) {
      const val = row[c] ?? '';
      html += `<td class="border border-slate-300 dark:border-slate-700 px-3 py-1.5 align-top text-xs">${
        val ? escapeHtmlText(val) : '&nbsp;'
      }</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  return html;
}

/**
 * Converts stored question/stimulus string (plain text, legacy **bold** and *italic*, or rich HTML)
 * into clean HTML ready for contentEditable WYSIWYG editing.
 */
export function toEditorHtml(value: string): string {
  if (!value) return '';
  if (containsRichHtmlTags(value)) {
    const clean = sanitizeRichHtml(value);
    if (/<br\s*\/?>/i.test(clean) && !/<(?:p|div|h[1-6]|li|blockquote)\b/i.test(clean)) {
      const parts = clean.split(/<br\s*\/?>/gi);
      if (parts.length > 1) {
        return parts.map((p) => (p === '' ? '<div><br></div>' : `<div>${p}</div>`)).join('');
      }
    }
    return clean;
  }
  // Plain text (possibly containing $...$ math and **bold** / *italic* markdown)
  const segments = parseMathSegments(value);
  const inlineHtmlWithNewlines = segments
    .map((seg) => {
      if (seg.kind === 'inline-math') {
        return `$${escapeHtmlText(seg.content)}$`;
      }
      if (seg.kind === 'block-math') {
        return `$$${escapeHtmlText(seg.content)}$$`;
      }
      return escapeHtmlText(seg.content)
        .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
        .replace(/\*([^*\n]+?)\*/g, '<i>$1</i>')
        .replace(/\r\n/g, '\n');
    })
    .join('');

  const lines = inlineHtmlWithNewlines.split('\n');
  if (lines.length <= 1) {
    return inlineHtmlWithNewlines;
  }
  return lines.map((line) => (line === '' ? '<div><br></div>' : `<div>${line}</div>`)).join('');
}

/**
 * Flattens block tags (<p>, <div>) to <br> so splitting around [[1]] inline slots
 * preserves balanced <b>/<i>/<u> tags inside each fragment.
 */
export function flattenRichHtmlBlocksForInlineSlots(input: string): string {
  if (!containsRichHtmlTags(input)) return input;
  let clean = sanitizeRichHtml(input);
  const inlineSlotHintRegex = /\[\[\d{1,2}\]\]|(?:^|[^a-zA-Z0-9_\\])\(\d{1,2}\)/;

  // Convert <ol>/<ul> lists that contain [[n]] or (n) slot markers into inline numbered/bulleted lines
  // so splitting around slot markers never produces broken unclosed list fragments.
  clean = clean.replace(/<ol(?:\s[^>]*)?>([\s\S]*?)<\/ol>/gi, (full, inner: string) => {
    if (!inlineSlotHintRegex.test(inner)) return full;
    let itemNum = 0;
    const lines: string[] = [];
    const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi;
    let m: RegExpExecArray | null;
    while ((m = liRegex.exec(inner)) !== null) {
      itemNum += 1;
      lines.push(`<b>${itemNum}.</b> ${m[1].trim()}`);
    }
    return lines.length > 0 ? `${lines.join('<br>')}<br>` : inner;
  });

  clean = clean.replace(/<ul(?:\s[^>]*)?>([\s\S]*?)<\/ul>/gi, (full, inner: string) => {
    if (!inlineSlotHintRegex.test(inner)) return full;
    const lines: string[] = [];
    const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi;
    let m: RegExpExecArray | null;
    while ((m = liRegex.exec(inner)) !== null) {
      lines.push(`• ${m[1].trim()}`);
    }
    return lines.length > 0 ? `${lines.join('<br>')}<br>` : inner;
  });

  return clean
    .replace(/<\/(?:p|div|blockquote|h[1-6])>\s*<(?:p|div|blockquote|h[1-6])(?:\s[^>]*)?>/gi, '<br>')
    .replace(/<(?:p|div|blockquote|h[1-6])(?:\s[^>]*)?>/gi, '')
    .replace(/<\/(?:p|div|blockquote|h[1-6])>/gi, '<br>')
    .replace(/(?:<br\s*\/?>\s*)+$/i, '');
}

export function containsArabic(text: string): boolean {
  return ARABIC_REGEX.test(stripHtmlToText(text));
}

export function isPurelyArabic(text: string): boolean {
  const plain = stripHtmlToText(text);
  const stripped = plain.replace(/[\s\d.,?!:;()"'«»\-]/g, '');
  if (!stripped) return false;
  const arabicMatches = stripped.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g);
  return Boolean(arabicMatches && arabicMatches.length / stripped.length > 0.5);
}

export interface TextSegment {
  kind: 'text' | 'inline-math' | 'block-math';
  content: string;
}

/**
 * Splits mixed text containing $...$ and $$...$$ into structured segments
 * so KaTeX can render formulas cleanly while preserving prose and Arabic text.
 */
export function parseMathSegments(input: string): TextSegment[] {
  if (!input) return [];
  const segments: TextSegment[] = [];
  const regex = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: 'text',
        content: input.slice(lastIndex, match.index),
      });
    }
    const token = match[0];
    if (token.startsWith('$$') && token.endsWith('$$')) {
      segments.push({
        kind: 'block-math',
        content: token.slice(2, -2).trim(),
      });
    } else {
      segments.push({
        kind: 'inline-math',
        content: token.slice(1, -1).trim(),
      });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      kind: 'text',
      content: input.slice(lastIndex),
    });
  }

  return segments;
}

export function renderKatexHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex;
  }
}

/**
 * Checks whether an answer option should stay pinned at the end during option shuffling
 * (e.g. "Semua jawaban benar", "Tidak ada jawaban yang benar").
 */
export function isPinnedLastOption(optionText: string): boolean {
  const normalized = optionText.trim().toLowerCase();
  return (
    normalized.includes('semua jawaban benar') ||
    normalized.includes('semua benar') ||
    normalized.includes('tidak ada jawaban yang benar') ||
    normalized.includes('semua salah') ||
    normalized.includes('all of the above') ||
    normalized.includes('none of the above')
  );
}

/**
 * Deterministic or random Fisher-Yates shuffle returning index mapping.
 */
export function shuffleIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shuffles option indices while preserving "Semua jawaban benar" / "Tidak ada jawaban yang benar" at the bottom.
 */
export function shuffleOptionIndices(options: string[]): number[] {
  const movable: number[] = [];
  const pinned: number[] = [];

  options.forEach((opt, idx) => {
    if (isPinnedLastOption(opt)) {
      pinned.push(idx);
    } else {
      movable.push(idx);
    }
  });

  for (let i = movable.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [movable[i], movable[j]] = [movable[j], movable[i]];
  }

  return [...movable, ...pinned];
}

export function formatTimeClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatIndonesianDateTime(dateInput?: string | Date): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '-';
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  const dayName = days[d.getDay()];
  const day = d.getDate();
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dayName}, ${day} ${month} ${year}, ${hh}.${mm}`;
}

export function generateExamToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function formatQuestionTypeLabel(type: string): string {
  switch (type) {
    case 'multiple_choice':
      return 'Pilihan Ganda';
    case 'multiple_select':
      return 'Pilihan Ganda Kompleks';
    case 'true_false':
      return 'Benar / Salah';
    case 'short_answer':
      return 'Isian Singkat';
    case 'essay':
      return 'Esai / Uraian';
    case 'matching':
      return 'Mencocokkan';
    case 'ordering':
      return 'Mengurutkan';
    case 'cloze_select':
      return 'Rumpang (Dropdown)';
    case 'drag_drop_text':
      return 'Seret & Lepas ke Teks';
    case 'numerical':
      return 'Numerik Eksak';
    case 'description':
      return 'Deskripsi / Wacana';
    default:
      return 'Pilihan Ganda';
  }
}

/**
 * Parses pasted multi-option text (e.g. "A. ... B. ... C. ... D. ..." or "a) ... b) ...").
 * Returns cleaned option strings in order [A, B, ...] if >= 2 sequential options starting at A are detected,
 * otherwise returns null so normal paste behavior proceeds untouched.
 */
export function parseSmartPastedOptions(rawText: string): string[] | null {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  if (!text) return null;

  interface OptionMarker {
    labelStart: number;
    contentStart: number;
    letter: string;
  }

  const extractSequence = (markers: OptionMarker[]): string[] | null => {
    const sorted = [...markers].sort((a, b) => a.labelStart - b.labelStart);
    if (sorted.length < 2) return null;

    const first = sorted[0];
    if (first.letter !== 'A' || first.labelStart !== 0) return null;

    const expectedLetters = ['A', 'B', 'C', 'D', 'E'];
    const sequence: OptionMarker[] = [first];
    let expectedIdx = 1;

    for (let i = 1; i < sorted.length && expectedIdx < expectedLetters.length; i++) {
      if (sorted[i].letter === expectedLetters[expectedIdx]) {
        sequence.push(sorted[i]);
        expectedIdx += 1;
      }
    }

    if (sequence.length < 2) return null;

    const parsed = sequence.map((marker, idx) => {
      const end = idx + 1 < sequence.length ? sequence[idx + 1].labelStart : text.length;
      return text
        .slice(marker.contentStart, end)
        .replace(/\s*\n\s*/g, ' ')
        .trim();
    });

    if (parsed.filter((item) => item.length > 0).length < 2) {
      return null;
    }

    return parsed;
  };

  // Pass 1: Line-start markers (handles multiline pastes cleanly without mid-sentence false splits)
  const lineMarkers: OptionMarker[] = [];
  const lineRegex = /(?:^|\n)[ \t]*([A-Ea-e])[.)][ \t]*/g;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(text)) !== null) {
    const leadingNewlineLen = m[0].startsWith('\n') ? 1 : 0;
    const leadingSpacesLen = m[0].slice(leadingNewlineLen).match(/^[ \t]*/)?.[0].length ?? 0;
    const labelStart = m.index + leadingNewlineLen + leadingSpacesLen;
    lineMarkers.push({
      labelStart,
      contentStart: m.index + m[0].length,
      letter: m[1].toUpperCase(),
    });
  }

  const lineResult = extractSequence(lineMarkers);
  if (lineResult) return lineResult;

  // Pass 2: Combined line-start + inline whitespace-preceded markers (handles single-line "A. ... B. ... C. ... D. ...")
  const combinedByPos = new Map<number, OptionMarker>(
    lineMarkers.map((mk) => [mk.labelStart, mk])
  );
  const inlineRegex = /(?:^|\s)([A-Ea-e])[.)]\s+/g;
  while ((m = inlineRegex.exec(text)) !== null) {
    const full = m[0];
    const letterOffset = full.search(/[A-Ea-e][.)]/);
    const labelStart = m.index + (letterOffset >= 0 ? letterOffset : 0);
    if (!combinedByPos.has(labelStart)) {
      combinedByPos.set(labelStart, {
        labelStart,
        contentStart: m.index + full.length,
        letter: m[1].toUpperCase(),
      });
    }
  }

  return extractSequence(Array.from(combinedByPos.values()));
}
