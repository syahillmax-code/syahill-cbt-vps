import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Columns,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  Plus,
  Rows,
  Table,
  Trash2,
  X,
} from 'lucide-react';
import {
  escapeHtmlText,
  parseTabDelimitedTextToTableHtml,
  sanitizeRichHtml,
  stripHtmlToText,
  toEditorHtml,
  type SafeTextAlign,
} from '../utils/mathAndText';

const savedRangesMap = new WeakMap<HTMLDivElement, Range>();

export function saveEditorSelection(el: HTMLDivElement | null) {
  if (!el) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (el.contains(range.commonAncestorContainer)) {
    savedRangesMap.set(el, range.cloneRange());
  }
}

export function restoreEditorSelection(el: HTMLDivElement) {
  el.focus();
  const sel = window.getSelection();
  if (!sel) return;

  // If selection is already inside this editor, keep it
  if (sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    return;
  }

  const saved = savedRangesMap.get(el);
  if (saved && el.contains(saved.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(saved);
    return;
  }

  // Otherwise place caret at the end
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
  savedRangesMap.set(el, range.cloneRange());
}

export function getTextBeforeCaretInEditor(el: HTMLDivElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    return el.innerText ?? '';
  }
  const range = sel.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) {
    return el.innerText ?? '';
  }
  const preRange = range.cloneRange();
  preRange.selectNodeContents(el);
  preRange.setEnd(range.startContainer, range.startOffset);
  return preRange.toString();
}

export function insertTextInEditor(el: HTMLDivElement, text: string) {
  restoreEditorSelection(el);
  const inserted = document.execCommand('insertText', false, text);
  if (!inserted) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
  saveEditorSelection(el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function insertHtmlInEditor(el: HTMLDivElement, html: string) {
  restoreEditorSelection(el);
  const inserted = document.execCommand('insertHTML', false, html);
  if (!inserted) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = html;
      const frag = document.createDocumentFragment();
      while (temp.firstChild) {
        frag.appendChild(temp.firstChild);
      }
      range.insertNode(frag);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
  saveEditorSelection(el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function toggleCommandInEditor(el: HTMLDivElement, command: 'bold' | 'italic') {
  restoreEditorSelection(el);
  document.execCommand(command, false);
  saveEditorSelection(el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export type TextAlignCommand = 'justifyLeft' | 'justifyCenter' | 'justifyRight' | 'justifyFull';

export function applyAlignmentInEditor(el: HTMLDivElement, command: TextAlignCommand) {
  restoreEditorSelection(el);
  document.execCommand(command, false);
  saveEditorSelection(el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function unwrapEmptyStyledSpans(root: HTMLDivElement) {
  const candidates = Array.from(root.querySelectorAll('span, font'));
  for (const node of candidates) {
    const htmlEl = node as HTMLElement;
    const styleStr = (htmlEl.getAttribute('style') ?? '').trim();
    const colorAttr = htmlEl.getAttribute('color');
    const classAttr = htmlEl.getAttribute('class');
    if (!styleStr && !colorAttr && !classAttr) {
      const parent = htmlEl.parentNode;
      if (!parent) continue;
      while (htmlEl.firstChild) {
        parent.insertBefore(htmlEl.firstChild, htmlEl);
      }
      parent.removeChild(htmlEl);
    }
  }
}

export function applyColorInEditor(
  el: HTMLDivElement,
  kind: 'color' | 'backgroundColor',
  color: string | null
) {
  restoreEditorSelection(el);
  try {
    document.execCommand('styleWithCSS', false, 'true');
  } catch {
    // Ignore if browser does not support styleWithCSS
  }

  const sel = window.getSelection();
  const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;

  if (color) {
    if (kind === 'color') {
      document.execCommand('foreColor', false, color);
    } else {
      const ok = document.execCommand('hiliteColor', false, color);
      if (!ok) {
        document.execCommand('backColor', false, color);
      }
    }
  } else if (range && !range.collapsed) {
    if (kind === 'backgroundColor') {
      const ok = document.execCommand('hiliteColor', false, 'transparent');
      if (!ok) {
        document.execCommand('backColor', false, 'transparent');
      }
      el.querySelectorAll('span, mark, font').forEach((node) => {
        const htmlEl = node as HTMLElement;
        const bg = (htmlEl.style.backgroundColor || '').trim().toLowerCase();
        if (bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)' || bg === 'initial') {
          htmlEl.style.removeProperty('background-color');
          if (!(htmlEl.getAttribute('style') ?? '').trim()) {
            htmlEl.removeAttribute('style');
          }
        }
      });
      unwrapEmptyStyledSpans(el);
    } else {
      // Gunakan warna penanda sementara agar browser memecah span lintas-node secara presisi,
      // lalu hapus properti color saja tanpa memengaruhi bold/italic/stabilo.
      const sentinelHex = '#010203';
      document.execCommand('foreColor', false, sentinelHex);
      el.querySelectorAll('span, font').forEach((node) => {
        const htmlEl = node as HTMLElement;
        const inlineColor = (htmlEl.style.color || '').replace(/\s+/g, '').toLowerCase();
        const fontColorAttr = (htmlEl.getAttribute('color') || '').trim().toLowerCase();
        if (
          inlineColor === 'rgb(1,2,3)' ||
          inlineColor === '#010203' ||
          fontColorAttr === '#010203'
        ) {
          htmlEl.style.removeProperty('color');
          htmlEl.removeAttribute('color');
          if (!(htmlEl.getAttribute('style') ?? '').trim()) {
            htmlEl.removeAttribute('style');
          }
          htmlEl.querySelectorAll('span, font').forEach((child) => {
            const cEl = child as HTMLElement;
            cEl.style.removeProperty('color');
            cEl.removeAttribute('color');
            if (!(cEl.getAttribute('style') ?? '').trim()) {
              cEl.removeAttribute('style');
            }
          });
        }
      });
      unwrapEmptyStyledSpans(el);
    }
  } else if (range && range.collapsed) {
    // Jika kursor berada di dalam span berwarna/stabilo tanpa blok teks, hapus warna pada span aktif
    let curr: Node | null = range.startContainer;
    if (curr.nodeType === Node.TEXT_NODE) {
      curr = curr.parentElement;
    }
    while (curr && curr instanceof HTMLElement && curr !== el) {
      if (curr.tagName === 'SPAN' || curr.tagName === 'FONT' || curr.tagName === 'MARK') {
        if (kind === 'color') {
          curr.style.removeProperty('color');
          curr.removeAttribute('color');
        } else {
          curr.style.removeProperty('background-color');
        }
        if (!(curr.getAttribute('style') ?? '').trim()) {
          curr.removeAttribute('style');
        }
      }
      curr = curr.parentElement;
    }
    unwrapEmptyStyledSpans(el);
  }

  saveEditorSelection(el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function getEditorCommandStates(el: HTMLDivElement | null): {
  bold: boolean;
  italic: boolean;
  align: SafeTextAlign | null;
  textColor: string | null;
  bgColor: string | null;
} {
  if (!el || !el.isContentEditable) {
    return { bold: false, italic: false, align: null, textColor: null, bgColor: null };
  }

  const sel = window.getSelection();
  const isSelectionInside = Boolean(
    sel && sel.rangeCount > 0 && sel.anchorNode && el.contains(sel.anchorNode)
  );

  // If selection/caret is not inside this editor, formatting commands are inactive
  if (!isSelectionInside) {
    return { bold: false, italic: false, align: null, textColor: null, bgColor: null };
  }

  let bold = false;
  let italic = false;
  let align: SafeTextAlign | null = 'left';
  let textColor: string | null = null;
  let bgColor: string | null = null;

  try {
    bold = document.queryCommandState('bold');
    italic = document.queryCommandState('italic');

    // Supplementary DOM check for bold/italic/color/highlight if caret is inside tags or styles
    let node: Node | null = sel && sel.rangeCount > 0 ? sel.anchorNode : null;
    if (node && node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }
    if (node && node instanceof HTMLElement && el.contains(node)) {
      if (!bold) {
        const boldEl = node.closest('b, strong');
        if (boldEl && el.contains(boldEl)) {
          bold = true;
        }
      }
      if (!italic) {
        const italicEl = node.closest('i, em');
        if (italicEl && el.contains(italicEl)) {
          italic = true;
        }
      }
      let colorWalk: HTMLElement | null = node;
      while (colorWalk && colorWalk !== el) {
        if (!textColor) {
          const inlineCol = colorWalk.style.color || colorWalk.getAttribute('color');
          if (inlineCol && inlineCol.trim()) {
            textColor = inlineCol.trim();
          }
        }
        if (!bgColor) {
          const inlineBg = colorWalk.style.backgroundColor;
          if (
            inlineBg &&
            inlineBg.trim() &&
            inlineBg.trim().toLowerCase() !== 'transparent' &&
            inlineBg.trim().toLowerCase() !== 'rgba(0, 0, 0, 0)'
          ) {
            bgColor = inlineBg.trim();
          }
        }
        if (textColor && bgColor) break;
        colorWalk = colorWalk.parentElement;
      }
    }

    if (document.queryCommandState('justifyCenter')) {
      align = 'center';
    } else if (document.queryCommandState('justifyRight')) {
      align = 'right';
    } else if (document.queryCommandState('justifyFull')) {
      align = 'justify';
    } else if (document.queryCommandState('justifyLeft')) {
      align = 'left';
    } else if (node && node instanceof HTMLElement && el.contains(node)) {
      // Fallback: inspect closest block element around active selection inside el
      let curr: HTMLElement | null = node;
      while (curr && curr !== el) {
        const display = window.getComputedStyle(curr).display;
        if (
          display === 'block' ||
          display === 'list-item' ||
          /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|TD|TH)$/.test(curr.tagName)
        ) {
          const ta = (curr.style.textAlign || window.getComputedStyle(curr).textAlign || '').toLowerCase();
          if (ta === 'center') align = 'center';
          else if (ta === 'right' || ta === 'end') align = 'right';
          else if (ta === 'justify') align = 'justify';
          else align = 'left';
          break;
        }
        curr = curr.parentElement;
      }
    }
  } catch {
    // Ignore browser selection edge errors
  }

  return { bold, italic, align, textColor, bgColor };
}

interface ResizeTarget {
  type: 'col' | 'row';
  cell: HTMLTableCellElement;
  table: HTMLTableElement;
  row: HTMLTableRowElement;
}

function getResizeTarget(
  e: React.MouseEvent<HTMLDivElement> | MouseEvent,
  editorEl: HTMLDivElement
): ResizeTarget | null {
  const target = (e.target as HTMLElement | null)?.closest?.('th, td') as HTMLTableCellElement | null;
  if (!target || !editorEl.contains(target)) return null;

  const table = target.closest('table');
  const row = target.closest('tr');
  if (!table || !row) return null;

  const rect = target.getBoundingClientRect();
  const distRight = Math.abs(rect.right - e.clientX);
  const distBottom = Math.abs(rect.bottom - e.clientY);

  // If within 6px of right vertical border of this cell
  if (distRight <= 6 && e.clientY >= rect.top && e.clientY <= rect.bottom) {
    return { type: 'col', cell: target, table, row };
  }

  // If within 6px of bottom horizontal border of this row
  if (distBottom <= 6 && e.clientX >= rect.left && e.clientX <= rect.right) {
    return { type: 'row', cell: target, table, row };
  }

  return null;
}

interface ActiveTableInfo {
  table: HTMLTableElement;
  cell: HTMLTableCellElement;
  top: number;
  left: number;
}

interface RichTextEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
  minHeightPx?: number;
  className?: string;
  onFocus?: (el: HTMLDivElement) => void;
  onSelectionStateChange?: () => void;
  editorRefCallback?: (el: HTMLDivElement | null) => void;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = React.memo(({
  value,
  onChange,
  placeholder = '',
  minHeightPx = 150,
  className = '',
  onFocus,
  onSelectionStateChange,
  editorRefCallback,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isResizingRef = useRef<boolean>(false);
  const lastEmittedRef = useRef<string | null>(null);
  const editorRefCallbackRef = useRef(editorRefCallback);
  editorRefCallbackRef.current = editorRefCallback;

  const setEditorNode = useCallback((el: HTMLDivElement | null) => {
    editorRef.current = el;
    editorRefCallbackRef.current?.(el);
  }, []);

  const [isEmpty, setIsEmpty] = useState<boolean>(
    () =>
      stripHtmlToText(value).trim().length === 0 &&
      !/<(img|video|audio|table|iframe)\b/i.test(value)
  );
  const [activeTable, setActiveTable] = useState<ActiveTableInfo | null>(null);

  // Sync DOM only when external value changes (initial load, reset, programmatic update)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const hasEmbeddedMediaOrTable = /<(img|video|audio|table|iframe)\b/i.test(value);
    const plainEmpty = stripHtmlToText(value).trim().length === 0 && !hasEmbeddedMediaOrTable;
    setIsEmpty(plainEmpty);

    if (lastEmittedRef.current === value) {
      return;
    }

    const targetHtml = toEditorHtml(value);
    if (el.innerHTML !== targetHtml) {
      el.innerHTML = targetHtml;
    }
    lastEmittedRef.current = value;
  }, [value]);

  // Close floating table toolbar when clicking outside editor container
  useEffect(() => {
    if (!activeTable) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(ev.target as Node)) {
        setActiveTable(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activeTable]);

  const emitFromDom = () => {
    const el = editorRef.current;
    if (!el) return;

    const plainText = el.innerText.replace(/\u200B/g, '').trim();
    const hasEmbeddedMediaOrTable = Boolean(
      el.querySelector('img, video, audio, table, iframe')
    );
    if (!plainText && !hasEmbeddedMediaOrTable) {
      setIsEmpty(true);
      if (lastEmittedRef.current !== '') {
        lastEmittedRef.current = '';
        onChange('');
      }
      return;
    }

    setIsEmpty(false);
    const cleaned = sanitizeRichHtml(el.innerHTML);
    if (lastEmittedRef.current !== cleaned) {
      lastEmittedRef.current = cleaned;
      onChange(cleaned);
    }
  };

  const updateActiveTableFromTarget = (target: EventTarget | null) => {
    const el = editorRef.current;
    const container = containerRef.current;
    if (!el || !container) return;

    const cell = (target as HTMLElement | null)?.closest?.('th, td') as HTMLTableCellElement | null;
    if (!cell || !el.contains(cell)) {
      setActiveTable(null);
      return;
    }

    const table = cell.closest('table');
    const row = cell.closest('tr');
    if (!table || !row) {
      setActiveTable(null);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const top = Math.max(0, tableRect.top - containerRect.top - 42);
    const left = Math.max(0, Math.min(tableRect.left - containerRect.left, Math.max(0, containerRect.width - 340)));
    setActiveTable({ table, cell, top, left });
  };

  const handleSetTableWidth = (width: string) => {
    if (!activeTable) return;
    activeTable.table.style.width = width;
    emitFromDom();
    updateActiveTableFromTarget(activeTable.cell);
  };

  const handleAddRow = () => {
    if (!activeTable) return;
    const currentTr = activeTable.cell.closest('tr');
    if (!currentTr) return;
    const rowIndex = currentTr.rowIndex;
    const numCells = currentTr.cells.length || 1;
    const newRow = activeTable.table.insertRow(rowIndex + 1);

    for (let i = 0; i < numCells; i++) {
      const newCell = newRow.insertCell(i);
      newCell.className = 'border border-slate-300 px-3 py-1.5 align-top text-xs';
      newCell.innerHTML = '<br>';
      const refCell = currentTr.cells[i];
      if (refCell?.style.width) {
        newCell.style.width = refCell.style.width;
        newCell.style.minWidth = refCell.style.minWidth;
      }
    }

    emitFromDom();
    if (newRow.cells[0]) {
      updateActiveTableFromTarget(newRow.cells[0]);
    }
  };

  const handleAddColumn = () => {
    if (!activeTable) return;
    const colIndex = activeTable.cell.cellIndex;
    const rows = activeTable.table.rows;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const isHeader = r.parentElement?.tagName === 'THEAD' || r.cells[0]?.tagName === 'TH';
      let newCell: HTMLTableCellElement;
      if (isHeader) {
        newCell = document.createElement('th');
        newCell.className = 'border border-slate-300 bg-slate-100/90 px-3 py-1.5 font-bold text-left text-xs';
        newCell.textContent = `Kolom ${r.cells.length + 1}`;
        const nextSibling = r.cells[colIndex + 1];
        if (nextSibling) {
          r.insertBefore(newCell, nextSibling);
        } else {
          r.appendChild(newCell);
        }
      } else {
        newCell = r.insertCell(colIndex + 1);
        newCell.className = 'border border-slate-300 px-3 py-1.5 align-top text-xs';
        newCell.innerHTML = '<br>';
      }
      newCell.style.width = '120px';
      newCell.style.minWidth = '120px';
    }

    emitFromDom();
    updateActiveTableFromTarget(activeTable.cell);
  };

  const handleDeleteRow = () => {
    if (!activeTable) return;
    const currentTr = activeTable.cell.closest('tr');
    if (!currentTr) return;
    if (activeTable.table.rows.length <= 1) {
      handleDeleteTable();
      return;
    }
    const rowIndex = currentTr.rowIndex;
    activeTable.table.deleteRow(rowIndex);
    setActiveTable(null);
    emitFromDom();
  };

  const handleDeleteColumn = () => {
    if (!activeTable) return;
    const colIndex = activeTable.cell.cellIndex;
    const rows = activeTable.table.rows;
    if (!rows[0] || rows[0].cells.length <= 1) {
      handleDeleteTable();
      return;
    }
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].cells[colIndex]) {
        rows[i].deleteCell(colIndex);
      }
    }
    setActiveTable(null);
    emitFromDom();
  };

  const handleDeleteTable = () => {
    if (!activeTable) return;
    activeTable.table.remove();
    setActiveTable(null);
    emitFromDom();
  };

  const handleEditorMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isResizingRef.current) return;
    const el = editorRef.current;
    if (!el) return;

    const resize = getResizeTarget(e, el);
    if (resize?.type === 'col') {
      el.style.cursor = 'col-resize';
    } else if (resize?.type === 'row') {
      el.style.cursor = 'row-resize';
    } else {
      if (el.style.cursor === 'col-resize' || el.style.cursor === 'row-resize') {
        el.style.cursor = '';
      }
    }
  };

  const handleEditorMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = editorRef.current;
    if (!el) return;

    const resize = getResizeTarget(e, el);
    if (!resize) return;

    // Resizing active: prevent caret placement and accidental text selection
    e.preventDefault();
    e.stopPropagation();
    isResizingRef.current = true;

    const { type, cell, table, row } = resize;
    const startX = e.clientX;
    const startY = e.clientY;
    const colIndex = cell.cellIndex;
    const initialWidth = cell.getBoundingClientRect().width;
    const initialHeight = row.getBoundingClientRect().height;

    document.body.style.cursor = type === 'col' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const onMouseMove = (ev: MouseEvent) => {
      if (type === 'col') {
        const deltaX = ev.clientX - startX;
        const newWidth = Math.max(35, Math.round(initialWidth + deltaX));
        const rows = table.rows;
        for (let i = 0; i < rows.length; i++) {
          const c = rows[i].cells[colIndex];
          if (c) {
            c.style.width = `${newWidth}px`;
            c.style.minWidth = `${newWidth}px`;
          }
        }
      } else {
        const deltaY = ev.clientY - startY;
        const newHeight = Math.max(26, Math.round(initialHeight + deltaY));
        row.style.height = `${newHeight}px`;
        for (let i = 0; i < row.cells.length; i++) {
          row.cells[i].style.height = `${newHeight}px`;
        }
      }
    };

    const onMouseUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);

      emitFromDom();
      if (cell.isConnected) {
        updateActiveTableFromTarget(cell);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = editorRef.current;
    if (!el) return;

    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');

    // 1. If HTML contains table or structured content, sanitize and preserve
    if (html && html.trim()) {
      const cleaned = sanitizeRichHtml(html);
      if (cleaned) {
        insertHtmlInEditor(el, cleaned);
        emitFromDom();
        onSelectionStateChange?.();
        return;
      }
    }

    // 2. If plain text has tab-delimited tabular structure (e.g. from Word/Excel/Sheets), convert to HTML table
    if (plain && plain.includes('\t')) {
      const tableHtml = parseTabDelimitedTextToTableHtml(plain);
      if (tableHtml) {
        insertHtmlInEditor(el, tableHtml);
        emitFromDom();
        onSelectionStateChange?.();
        return;
      }
    }

    // 3. Otherwise standard plain text with newlines
    if (plain) {
      const normalized = plain.replace(/\r\n/g, '\n');
      const safeHtml = normalized.includes('\n')
        ? normalized
        .split('\n')
        .map((line) => (line === '' ? '<div><br></div>' : `<div>${escapeHtmlText(line)}</div>`))
        .join('')
        : escapeHtmlText(normalized);
      insertHtmlInEditor(el, safeHtml);
      emitFromDom();
      onSelectionStateChange?.();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Floating mini toolbar when a table cell is clicked / focused */}
      {activeTable && (
        <div
          style={{ top: `${activeTable.top}px`, left: `${activeTable.left}px` }}
          className="absolute z-30 flex flex-wrap items-center gap-1 p-1 bg-white/95 backdrop-blur-md border border-pink-300 shadow-xl rounded-xl text-xs text-slate-700 animate-in fade-in zoom-in-95 duration-150 select-none max-w-full"
          onMouseDown={(e) => {
            // Prevent blur from contentEditable editor
            e.preventDefault();
          }}
        >
          {/* Label Table */}
          <div className="flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-bold text-pink-700 bg-pink-50 rounded-lg">
            <Table className="w-3.5 h-3.5" />
            <span>Tabel</span>
          </div>

          <div className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* Width presets */}
          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg">
            <button
              type="button"
              title="Lebar Padat (Sesuai Isi Teks)"
              onClick={() => handleSetTableWidth('auto')}
              className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
            >
              Padat
            </button>
            <button
              type="button"
              title="Lebar Sedang (75%)"
              onClick={() => handleSetTableWidth('75%')}
              className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
            >
              Sedang
            </button>
            <button
              type="button"
              title="Lebar Penuh (100%)"
              onClick={() => handleSetTableWidth('100%')}
              className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
            >
              Penuh
            </button>
          </div>

          <div className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* Row and Col modifiers */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="Tambah Baris Baru di Bawah"
              onClick={handleAddRow}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Rows className="w-3.5 h-3.5 text-blue-600" />
              <span>+Baris</span>
            </button>
            <button
              type="button"
              title="Tambah Kolom Baru di Kanan"
              onClick={handleAddColumn}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Columns className="w-3.5 h-3.5 text-blue-600" />
              <span>+Kolom</span>
            </button>
            <button
              type="button"
              title="Hapus Baris Ini"
              onClick={handleDeleteRow}
              className="px-1.5 py-0.5 rounded text-[11px] font-medium text-amber-700 hover:bg-amber-50 transition-colors"
            >
              -Baris
            </button>
            <button
              type="button"
              title="Hapus Kolom Ini"
              onClick={handleDeleteColumn}
              className="px-1.5 py-0.5 rounded text-[11px] font-medium text-amber-700 hover:bg-amber-50 transition-colors"
            >
              -Kolom
            </button>
          </div>

          <div className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* Delete Table */}
          <button
            type="button"
            title="Hapus Seluruh Tabel Ini"
            onClick={handleDeleteTable}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-red-600 hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus</span>
          </button>

          {/* Close toolbar */}
          <button
            type="button"
            title="Tutup Menu Pengaturan Tabel"
            onClick={() => setActiveTable(null)}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors ml-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isEmpty && placeholder && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 p-4 text-sm text-slate-400 leading-relaxed select-none overflow-hidden"
        >
          {placeholder}
        </div>
      )}
      <div
        ref={setEditorNode}
        contentEditable
        suppressContentEditableWarning
        dir="auto"
        role="textbox"
        aria-multiline="true"
        onFocus={() => {
          saveEditorSelection(editorRef.current);
          if (editorRef.current) onFocus?.(editorRef.current);
          onSelectionStateChange?.();
        }}
        onBlur={() => {
          saveEditorSelection(editorRef.current);
          emitFromDom();
        }}
        onClick={(e) => {
          updateActiveTableFromTarget(e.target);
        }}
        onMouseMove={handleEditorMouseMove}
        onMouseDown={handleEditorMouseDown}
        onMouseLeave={() => {
          if (editorRef.current && !isResizingRef.current) {
            if (
              editorRef.current.style.cursor === 'col-resize' ||
              editorRef.current.style.cursor === 'row-resize'
            ) {
              editorRef.current.style.cursor = '';
            }
          }
        }}
        onInput={() => {
          emitFromDom();
          saveEditorSelection(editorRef.current);
        }}
        onKeyUp={() => {
          saveEditorSelection(editorRef.current);
          onSelectionStateChange?.();
          const sel = window.getSelection();
          if (sel && sel.anchorNode) {
            const target =
              sel.anchorNode instanceof HTMLElement
                ? sel.anchorNode
                : sel.anchorNode.parentElement;
            updateActiveTableFromTarget(target);
          }
        }}
        onMouseUp={(e) => {
          saveEditorSelection(editorRef.current);
          onSelectionStateChange?.();
          updateActiveTableFromTarget(e.target);
        }}
        onPaste={handlePaste}
        style={{ minHeight: `${minHeightPx}px` }}
        className={`whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere] max-w-full overflow-hidden outline-none [&_b]:font-bold [&_strong]:font-bold [&_i]:italic [&_em]:italic [&_u]:underline [&_p]:mb-1.5 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-auto [&_table]:max-w-full [&_table]:border-collapse [&_table]:my-2.5 [&_table]:text-xs [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100/90 [&_th]:px-3 [&_th]:py-1.5 [&_th]:font-bold [&_th]:text-left [&_td]:border [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-top [&_video]:max-w-full [&_video]:rounded-xl [&_video]:my-2 [&_audio]:w-full [&_audio]:my-2 [&_a]:text-blue-600 [&_a]:underline [&_img]:max-w-full [&_img]:rounded-xl [&_img]:my-2 ${className}`}
      />
    </div>
  );
});
