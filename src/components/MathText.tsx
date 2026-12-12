import React from 'react';
import {
  containsRichHtmlTags,
  escapeHtmlText,
  isPurelyArabic,
  parseMathSegments,
  renderKatexHtml,
  sanitizeRichHtml,
} from '../utils/mathAndText';

interface MathTextProps {
  text: string;
  className?: string;
  forceRtl?: boolean;
}

/**
 * Renders simple inline markdown (**bold**, *italic*) safely within a plain text segment
 * while preserving whitespace and line breaks.
 */
function renderFormattedText(content: string): React.ReactNode {
  const tokenRegex = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      parts.push(content.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyCounter++}`} className="font-bold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`i-${keyCounter++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < content.length) {
    parts.push(content.slice(lastIdx));
  }

  return parts.length > 0 ? parts : content;
}

function renderFormattedTextToHtml(content: string): string {
  const escaped = escapeHtmlText(content);
  return escaped
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong class="font-bold">$1</strong>')
    .replace(/\*([^*\n]+?)\*/g, '<em class="italic">$1</em>');
}

/**
 * Sanitizes WYSIWYG rich HTML and transforms any $...$ / $$...$$ LaTeX inside text nodes
 * into KaTeX HTML while keeping <b>, <i>, <u>, <p>, <br>, lists, and RTL intact.
 */
function buildRichHtmlWithMath(rawHtml: string): string {
  const cleanHtml = sanitizeRichHtml(rawHtml);
  if (!cleanHtml || typeof DOMParser === 'undefined') {
    return cleanHtml;
  }

  const doc = new DOMParser().parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return cleanHtml;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    textNodes.push(cur as Text);
  }

  for (const textNode of textNodes) {
    const val = textNode.nodeValue ?? '';
    if (!val.includes('$') && !val.includes('*')) continue;

    const segments = parseMathSegments(val);
    const fragmentHtml = segments
      .map((seg) => {
        if (seg.kind === 'inline-math') {
          return `<span class="inline-block align-middle mx-0.5">${renderKatexHtml(
            seg.content,
            false
          )}</span>`;
        }
        if (seg.kind === 'block-math') {
          return `<span class="block my-2 overflow-x-auto">${renderKatexHtml(
            seg.content,
            true
          )}</span>`;
        }
        return renderFormattedTextToHtml(seg.content);
      })
      .join('');

    const holder = doc.createElement('span');
    holder.innerHTML = fragmentHtml;
    const parent = textNode.parentNode;
    if (parent) {
      while (holder.firstChild) {
        parent.insertBefore(holder.firstChild, textNode);
      }
      parent.removeChild(textNode);
    }
  }

  return root.innerHTML;
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '', forceRtl }) => {
  if (!text) return null;

  const rtl = forceRtl ?? isPurelyArabic(text);

  if (containsRichHtmlTags(text)) {
    const renderedHtml = buildRichHtmlWithMath(text);
    const hasBlockHtml =
      /<(?:p|div|h[1-6]|ul|ol|blockquote|table|video|audio)\b/i.test(renderedHtml);
    return (
      <span
        data-rich-text="true"
        translate="no"
        dir={rtl ? 'rtl' : 'auto'}
        className={`notranslate whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full leading-relaxed [&_b]:font-bold [&_strong]:font-bold [&_i]:italic [&_em]:italic [&_u]:underline [&_span[style*='background-color']]:rounded-[3px] [&_span[style*='background-color']]:px-0.5 [&_p]:mb-2 [&_p:last-child]:mb-0 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-auto [&_table]:max-w-full [&_table]:border-collapse [&_table]:my-2.5 [&_table]:text-xs [&_th]:border [&_th]:border-slate-300 [&_th]:dark:border-slate-700 [&_th]:bg-slate-100 [&_th]:dark:bg-slate-800/90 [&_th]:px-3 [&_th]:py-1.5 [&_th]:font-bold [&_th]:text-left [&_td]:border [&_td]:border-slate-300 [&_td]:dark:border-slate-700 [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-top [&_video]:max-w-full [&_video]:rounded-xl [&_video]:my-3 [&_video]:shadow-sm [&_audio]:w-full [&_audio]:max-w-md [&_audio]:my-2.5 [&_a]:text-blue-600 [&_a]:underline [&_a]:hover:text-blue-800 [&_img]:max-w-full [&_img]:rounded-xl [&_img]:my-2.5 ${
          hasBlockHtml ? 'block w-full overflow-x-auto' : ''
        } ${rtl ? (hasBlockHtml ? 'font-arabic' : 'font-arabic inline-block') : ''} ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  const segments = parseMathSegments(text);

  if (segments.length === 0) {
    return null;
  }

  return (
    <span
      translate="no"
      dir={rtl ? 'rtl' : 'auto'}
      className={`notranslate whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full leading-relaxed ${rtl ? 'font-arabic inline-block' : ''} ${className}`}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === 'inline-math') {
          return (
            <span
              key={idx}
              className="inline-block align-middle mx-0.5"
              dangerouslySetInnerHTML={{
                __html: renderKatexHtml(seg.content, false),
              }}
            />
          );
        }
        if (seg.kind === 'block-math') {
          return (
            <span
              key={idx}
              className="block my-2 overflow-x-auto"
              dangerouslySetInnerHTML={{
                __html: renderKatexHtml(seg.content, true),
              }}
            />
          );
        }
        return <React.Fragment key={idx}>{renderFormattedText(seg.content)}</React.Fragment>;
      })}
    </span>
  );
};
