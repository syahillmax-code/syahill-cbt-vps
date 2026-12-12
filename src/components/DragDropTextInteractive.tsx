import React, { useEffect, useId, useRef, useState } from 'react';
import { GripVertical, RotateCcw, X } from 'lucide-react';
import type { ClozeBlank, DragDropTextConfig } from '../types';
import { flattenRichHtmlBlocksForInlineSlots, stripHtmlToText } from '../utils/mathAndText';
import { MathText } from './MathText';

const MAX_BLANK_INDEX = 50;
const DEFAULT_PLACEHOLDER_WORD_REGEX = /^kata\s+kunci\s*(?:\[\[\s*\d+\s*\]\]|\(\s*\d+\s*\))$/i;

export type InlineSlotToken =
  | { kind: 'text'; content: string }
  | { kind: 'blank'; index: number; raw: string; explicit: boolean };

export function isValidDragDropWord(raw?: string | null): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return false;
  if (DEFAULT_PLACEHOLDER_WORD_REGEX.test(trimmed)) return false;
  return true;
}

export function isValidClozeChoice(raw?: string | null): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return false;
  if (DEFAULT_PLACEHOLDER_WORD_REGEX.test(trimmed)) return false;
  return true;
}

/**
 * Determines which parenthesized `(n)` indices should be treated as active dropzone slots
 * for Drag & Drop questions:
 * - If at least one answer key is filled (non-empty and not placeholder `Kata kunci [[...]]`),
 *   ONLY those filled indices are active for `(n)` so stray `(3)` or empty keys are ignored.
 * - In `strict` mode (live student exam), ALWAYS requires a valid configured answer key.
 * - In non-strict preview mode when NO key has been filled yet, returns `null` (allow standalone `(n)`
 *   markers while drafting).
 */
export function resolveDragDropAllowedParenIndices(
  config?: DragDropTextConfig,
  strict = false
): Set<number> | null {
  const validAnswers = (config?.answers ?? []).filter((a) => isValidDragDropWord(a.text));
  if (strict || validAnswers.length > 0) {
    return new Set(validAnswers.map((a) => a.index));
  }
  return null;
}

/**
 * Determines which parenthesized `(n)` indices should be treated as active dropdown slots
 * for Cloze Dropdown questions:
 * - If at least one blank has valid non-empty choices (or in `strict` exam mode),
 *   ONLY blanks with at least one valid choice are active for `(n)`.
 * - In non-strict drafting preview when no choices have been typed yet, returns `null`.
 */
export function resolveClozeAllowedParenIndices(
  clozeBlanks?: ClozeBlank[],
  strict = false
): Set<number> | null {
  const validBlanks = (clozeBlanks ?? []).filter((b) =>
    (b.choices ?? []).some((choice) => isValidClozeChoice(choice))
  );
  if (strict || validBlanks.length > 0) {
    return new Set(validBlanks.map((b) => b.index));
  }
  return null;
}

/**
 * Tokenizes flattened rich HTML or plain text into alternating text and blank slot tokens.
 * Recognizes BOTH `[[1]]`, `[[2]]`, ... AND standalone `(1)`, `(2)`, ... while safely
 * ignoring HTML tag attributes, LaTeX `$...$` math, function calls like `f(1)`, and years like `(2026)`.
 * If an explicit `[[n]]` already exists for index `n`, `(n)` for that same `n` is kept as plain text
 * to avoid duplicate slots on numbered lists.
 */
export function tokenizeInlineBlankSlots(
  input: string,
  allowedParenthesizedIndices: Set<number> | null = null
): InlineSlotToken[] {
  if (!input) return [];

  const explicitIndices = new Set<number>();
  const explicitRegex = /\[\[(\d{1,2})\]\]/g;
  let em: RegExpExecArray | null;
  while ((em = explicitRegex.exec(input)) !== null) {
    const n = Number(em[1]);
    if (Number.isFinite(n) && n >= 1 && n <= MAX_BLANK_INDEX) {
      explicitIndices.add(n);
    }
  }

  const tokens: InlineSlotToken[] = [];
  let textBuf = '';
  let i = 0;
  let inTag = false;
  let mathMode: null | '$' | '$$' = null;

  const flushText = () => {
    if (textBuf) {
      tokens.push({ kind: 'text', content: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    const ch = input[i];

    if (inTag) {
      textBuf += ch;
      if (ch === '>') inTag = false;
      i += 1;
      continue;
    }

    if (ch === '<') {
      inTag = true;
      textBuf += ch;
      i += 1;
      continue;
    }

    // Track LaTeX math segments ($...$ and $$...$$) so (1) inside formulas is not parsed as a blank
    if (ch === '$' && (i === 0 || input[i - 1] !== '\\')) {
      if (input[i + 1] === '$') {
        if (mathMode === '$$') mathMode = null;
        else if (mathMode === null) mathMode = '$$';
        textBuf += '$$';
        i += 2;
        continue;
      } else {
        if (mathMode === '$') mathMode = null;
        else if (mathMode === null) mathMode = '$';
        textBuf += '$';
        i += 1;
        continue;
      }
    }

    // Check explicit [[n]] marker
    if (ch === '[' && input[i + 1] === '[') {
      const slice = input.slice(i);
      const match = slice.match(/^\[\[(\d{1,2})\]\]/);
      if (match) {
        const n = Number(match[1]);
        if (Number.isFinite(n) && n >= 1 && n <= MAX_BLANK_INDEX) {
          flushText();
          tokens.push({ kind: 'blank', index: n, raw: match[0], explicit: true });
          i += match[0].length;
          continue;
        }
      }
    }

    // Check parenthesized (n) marker (only outside LaTeX math and not glued to identifier/math fn like f(1))
    if (ch === '(' && mathMode === null) {
      const prevChar = i > 0 ? input[i - 1] : '';
      const isPrecededByWordOrEscape = prevChar !== '' && /[a-zA-Z0-9_\\]/.test(prevChar);
      if (!isPrecededByWordOrEscape) {
        const slice = input.slice(i);
        const match = slice.match(/^\((\d{1,2})\)/);
        if (match) {
          const n = Number(match[1]);
          const isValidRange = Number.isFinite(n) && n >= 1 && n <= MAX_BLANK_INDEX;
          const notShadowedByExplicit = !explicitIndices.has(n);
          const isAllowed =
            allowedParenthesizedIndices === null || allowedParenthesizedIndices.has(n);

          if (isValidRange && notShadowedByExplicit && isAllowed) {
            flushText();
            tokens.push({ kind: 'blank', index: n, raw: match[0], explicit: false });
            i += match[0].length;
            continue;
          }
        }
      }
    }

    textBuf += ch;
    i += 1;
  }

  flushText();
  return tokens;
}

export function hasInlineBlankMarkers(
  text?: string | null,
  allowedParenthesizedIndices: Set<number> | null = null
): boolean {
  if (!text) return false;
  const flattened = flattenRichHtmlBlocksForInlineSlots(text);
  return tokenizeInlineBlankSlots(flattened, allowedParenthesizedIndices).some(
    (tok) => tok.kind === 'blank'
  );
}

export function hasDragDropBlankMarkers(
  text?: string | null,
  allowedParenthesizedIndices: Set<number> | null = null
): boolean {
  return hasInlineBlankMarkers(text, allowedParenthesizedIndices);
}

export function extractInlineBlankNumbers(
  allowedParenthesizedIndices: Set<number> | null,
  ...texts: Array<string | undefined | null>
): number[] {
  const nums: number[] = [];
  for (const text of texts) {
    if (!text) continue;
    const flattened = flattenRichHtmlBlocksForInlineSlots(text);
    const tokens = tokenizeInlineBlankSlots(flattened, allowedParenthesizedIndices);
    for (const tok of tokens) {
      if (tok.kind === 'blank') {
        nums.push(tok.index);
      }
    }
  }
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

export function extractDragDropBlankNumbers(...texts: Array<string | undefined | null>): number[] {
  return extractInlineBlankNumbers(null, ...texts);
}

export function buildDragDropWordPool(
  config?: DragDropTextConfig,
  extraDistractorsCsv?: string
): string[] {
  const words: string[] = [];

  for (const ans of config?.answers ?? []) {
    const trimmed = (ans.text ?? '').trim();
    if (isValidDragDropWord(trimmed)) {
      words.push(trimmed);
    }
  }

  const rawDistractors: string[] = [];
  for (const d of config?.distractors ?? []) {
    rawDistractors.push(...String(d ?? '').split(/[,;\n]+/));
  }
  if (extraDistractorsCsv) {
    rawDistractors.push(...extraDistractorsCsv.split(/[,;\n]+/));
  }

  for (const item of rawDistractors) {
    const trimmed = item.trim();
    if (isValidDragDropWord(trimmed)) {
      words.push(trimmed);
    }
  }

  return words;
}

/* ============================================================================
 * POINTER / TOUCH DRAG & DROP COORDINATOR (TABLET + DESKTOP)
 * - Uses Pointer Events + setPointerCapture + window fallback listeners
 * - Direct GPU translate3d floating preview (0 React re-renders per pixel)
 * - Forgiving elementsFromPoint + bounding-rect hit-testing across Split-Screen
 * - Smooth snap-back animation when dropped outside valid targets
 * - Gentle edge auto-scroll for tall passages / split-screen panes
 * ========================================================================== */

interface SlotRegistration {
  scopeId: string;
  blankNum: number;
  element: HTMLElement;
  onDropWord: (blankNum: number, word: string, fromBlank?: number) => void;
  onClearBlank: (blankNum: number) => void;
}

interface BankRegistration {
  scopeId: string;
  element: HTMLElement;
}

interface PointerDragSnapshot {
  scopeId: string | null;
  isDragging: boolean;
  word: string | null;
  sourceKey: string | null;
  fromBlank?: number;
  hoveredBlank: number | null;
  hoveredSlotEl: HTMLElement | null;
  isOverBank: boolean;
}

interface ActivePointerDragSession {
  scopeId: string;
  pointerId: number;
  pointerType: string;
  word: string;
  sourceKey: string;
  fromBlank?: number;
  onTap: () => void;
  onClearSource?: () => void;
  highContrast: boolean;
  captureTarget: HTMLElement | null;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  originCenterX: number;
  originCenterY: number;
  hasMoved: boolean;
  hoveredSlotEl: HTMLElement | null;
  hoveredBlank: number | null;
  isOverBank: boolean;
}

const DRAG_MOVE_THRESHOLD_PX = 6;
const TOUCH_PREVIEW_LIFT_PX = 28;

const slotRegistry = new Map<HTMLElement, SlotRegistration>();
const bankRegistry = new Map<HTMLElement, BankRegistration>();
const dragListeners = new Set<() => void>();

let activeDragSession: ActivePointerDragSession | null = null;
let floatingPreviewEl: HTMLDivElement | null = null;
let snapBackTimerId: number | null = null;
let autoScrollRafId: number | null = null;
let suppressClickUntil = 0;

let currentSnapshot: PointerDragSnapshot = {
  scopeId: null,
  isDragging: false,
  word: null,
  sourceKey: null,
  fromBlank: undefined,
  hoveredBlank: null,
  hoveredSlotEl: null,
  isOverBank: false,
};

function notifyDragSubscribers() {
  const next: PointerDragSnapshot =
    activeDragSession && activeDragSession.hasMoved
      ? {
          scopeId: activeDragSession.scopeId,
          isDragging: true,
          word: activeDragSession.word,
          sourceKey: activeDragSession.sourceKey,
          fromBlank: activeDragSession.fromBlank,
          hoveredBlank: activeDragSession.hoveredBlank,
          hoveredSlotEl: activeDragSession.hoveredSlotEl,
          isOverBank: activeDragSession.isOverBank,
        }
      : {
          scopeId: null,
          isDragging: false,
          word: null,
          sourceKey: null,
          fromBlank: undefined,
          hoveredBlank: null,
          hoveredSlotEl: null,
          isOverBank: false,
        };

  if (
    next.scopeId === currentSnapshot.scopeId &&
    next.isDragging === currentSnapshot.isDragging &&
    next.word === currentSnapshot.word &&
    next.sourceKey === currentSnapshot.sourceKey &&
    next.fromBlank === currentSnapshot.fromBlank &&
    next.hoveredBlank === currentSnapshot.hoveredBlank &&
    next.hoveredSlotEl === currentSnapshot.hoveredSlotEl &&
    next.isOverBank === currentSnapshot.isOverBank
  ) {
    return;
  }

  currentSnapshot = next;
  dragListeners.forEach((listener) => listener());
}

function useDragDropPointerSnapshot(scopeId: string): PointerDragSnapshot {
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    const listener = () => forceUpdate((n) => n + 1);
    dragListeners.add(listener);
    return () => {
      dragListeners.delete(listener);
    };
  }, []);

  if (!currentSnapshot.isDragging || currentSnapshot.scopeId !== scopeId) {
    return {
      scopeId: null,
      isDragging: false,
      word: null,
      sourceKey: null,
      fromBlank: undefined,
      hoveredBlank: null,
      hoveredSlotEl: null,
      isOverBank: false,
    };
  }
  return currentSnapshot;
}

function removeFloatingPreviewImmediate() {
  if (snapBackTimerId !== null) {
    window.clearTimeout(snapBackTimerId);
    snapBackTimerId = null;
  }
  if (floatingPreviewEl) {
    floatingPreviewEl.remove();
    floatingPreviewEl = null;
  }
}

function createFloatingPreview(word: string, highContrast: boolean): HTMLDivElement {
  removeFloatingPreviewImmediate();
  const el = document.createElement('div');
  el.setAttribute('data-dd-floating-preview', 'true');
  el.style.position = 'fixed';
  el.style.left = '0px';
  el.style.top = '0px';
  el.style.zIndex = '99999';
  el.style.pointerEvents = 'none';
  el.style.userSelect = 'none';
  el.style.webkitUserSelect = 'none';
  el.style.touchAction = 'none';
  el.style.willChange = 'transform, opacity';
  el.style.display = 'inline-flex';
  el.style.alignItems = 'center';
  el.style.gap = '6px';
  el.style.padding = '8px 14px';
  el.style.borderRadius = '12px';
  el.style.fontSize = '14px';
  el.style.fontWeight = '700';
  el.style.lineHeight = '1.2';
  el.style.maxWidth = '260px';
  el.style.whiteSpace = 'nowrap';
  el.style.overflow = 'hidden';
  el.style.textOverflow = 'ellipsis';
  el.style.border = highContrast ? '2px solid #60A5FA' : '2px solid #1D4ED8';
  el.style.background = highContrast ? '#1E293B' : '#EFF6FF';
  el.style.color = highContrast ? '#FFFFFF' : '#1E3A8A';
  el.style.boxShadow =
    '0 18px 34px -8px rgba(29, 78, 216, 0.35), 0 6px 14px -4px rgba(15, 23, 42, 0.22)';
  el.style.opacity = '0.97';

  // Subtle grip dots + word text (using safe DOM nodes, no innerHTML)
  const grip = document.createElement('span');
  grip.textContent = '⋮⋮';
  grip.style.opacity = '0.55';
  grip.style.fontSize = '12px';
  grip.style.letterSpacing = '-2px';
  grip.style.flexShrink = '0';

  const label = document.createElement('span');
  label.textContent = word;
  label.style.overflow = 'hidden';
  label.style.textOverflow = 'ellipsis';

  el.appendChild(grip);
  el.appendChild(label);
  document.body.appendChild(el);
  floatingPreviewEl = el;
  return el;
}

function updateFloatingPreviewPosition(
  clientX: number,
  clientY: number,
  pointerType: string,
  hasTargetHighlight: boolean,
  highContrast: boolean
) {
  if (!floatingPreviewEl) return;
  const liftY = pointerType === 'touch' ? TOUCH_PREVIEW_LIFT_PX : 0;
  const x = Math.round(clientX);
  const y = Math.round(clientY - liftY);
  floatingPreviewEl.style.transition = 'none';
  floatingPreviewEl.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${
    hasTargetHighlight ? 1.07 : 1.04
  })`;
  if (hasTargetHighlight) {
    floatingPreviewEl.style.borderColor = '#2563EB';
    floatingPreviewEl.style.background = highContrast ? '#1D4ED8' : '#1D4ED8';
    floatingPreviewEl.style.color = '#FFFFFF';
    floatingPreviewEl.style.boxShadow =
      '0 20px 38px -8px rgba(29, 78, 216, 0.48), 0 0 0 4px rgba(59, 130, 246, 0.28)';
  } else {
    floatingPreviewEl.style.borderColor = highContrast ? '#60A5FA' : '#1D4ED8';
    floatingPreviewEl.style.background = highContrast ? '#1E293B' : '#EFF6FF';
    floatingPreviewEl.style.color = highContrast ? '#FFFFFF' : '#1E3A8A';
    floatingPreviewEl.style.boxShadow =
      '0 18px 34px -8px rgba(29, 78, 216, 0.35), 0 6px 14px -4px rgba(15, 23, 42, 0.22)';
  }
}

function animateFloatingPreviewSnapBack(originX: number, originY: number) {
  const el = floatingPreviewEl;
  if (!el) return;
  el.style.transition =
    'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out';
  el.style.transform = `translate3d(${Math.round(originX)}px, ${Math.round(
    originY
  )}px, 0) translate(-50%, -50%) scale(0.94)`;
  el.style.opacity = '0';
  snapBackTimerId = window.setTimeout(() => {
    if (floatingPreviewEl === el) {
      el.remove();
      floatingPreviewEl = null;
    } else {
      el.remove();
    }
    snapBackTimerId = null;
  }, 190);
}

function isRectVisibleInViewport(rect: DOMRect): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function hitTestSlotAtPoint(
  scopeId: string,
  x: number,
  y: number,
  paddingPx: number
): SlotRegistration | null {
  // 1. Direct DOM stack check via elementsFromPoint (accurate even with overlapping containers)
  try {
    const stack =
      typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(x, y)
        : (() => {
            const single = document.elementFromPoint(x, y);
            return single ? [single] : [];
          })();
    for (const node of stack) {
      const slotEl = (node as HTMLElement)?.closest?.('[data-dd-slot-blank]') as HTMLElement | null;
      if (slotEl) {
        const reg = slotRegistry.get(slotEl);
        if (reg && reg.scopeId === scopeId) {
          return reg;
        }
      }
    }
  } catch {
    // Fallback to bounding rect scan below
  }

  // 2. Forgiving bounding-rect scan for touch fingertips
  let bestMatch: SlotRegistration | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  slotRegistry.forEach((reg, el) => {
    if (reg.scopeId !== scopeId || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    if (!isRectVisibleInViewport(rect)) return;
    if (
      x >= rect.left - paddingPx &&
      x <= rect.right + paddingPx &&
      y >= rect.top - paddingPx &&
      y <= rect.bottom + paddingPx
    ) {
      const cx = (rect.left + rect.right) / 2;
      const cy = (rect.top + rect.bottom) / 2;
      const distSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestMatch = reg;
      }
    }
  });

  return bestMatch;
}

function findHoveredTargets(
  scopeId: string,
  clientX: number,
  clientY: number,
  pointerType: string,
  fromBlank?: number
): { slot: SlotRegistration | null; isOverBank: boolean } {
  const isTouch = pointerType === 'touch';
  const primaryPad = isTouch ? 12 : 4;

  // Check fingertip / cursor position first, then lifted preview pill center on touchscreens
  let slot = hitTestSlotAtPoint(scopeId, clientX, clientY, primaryPad);
  if (!slot && isTouch) {
    slot = hitTestSlotAtPoint(scopeId, clientX, clientY - TOUCH_PREVIEW_LIFT_PX, 8);
  }

  let isOverBank = false;
  if (!slot && fromBlank !== undefined) {
    const bankPad = isTouch ? 10 : 4;
    const probePoints: Array<[number, number]> = isTouch
      ? [
          [clientX, clientY],
          [clientX, clientY - TOUCH_PREVIEW_LIFT_PX],
        ]
      : [[clientX, clientY]];

    bankRegistry.forEach((reg, el) => {
      if (isOverBank || reg.scopeId !== scopeId || !el.isConnected) return;
      const rect = el.getBoundingClientRect();
      if (!isRectVisibleInViewport(rect)) return;
      for (const [px, py] of probePoints) {
        if (
          px >= rect.left - bankPad &&
          px <= rect.right + bankPad &&
          py >= rect.top - bankPad &&
          py <= rect.bottom + bankPad
        ) {
          isOverBank = true;
          break;
        }
      }
    });
  }

  return { slot, isOverBank };
}

function findScrollableContainerAt(x: number, y: number): HTMLElement | null {
  try {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const style = window.getComputedStyle(cur);
      const overflowY = style.overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        cur.scrollHeight > cur.clientHeight + 4
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
  } catch {
    // Ignore errors
  }
  return null;
}

function stopAutoScrollLoop() {
  if (autoScrollRafId !== null) {
    window.cancelAnimationFrame(autoScrollRafId);
    autoScrollRafId = null;
  }
}

function tickAutoScroll() {
  const session = activeDragSession;
  if (!session || !session.hasMoved) {
    stopAutoScrollLoop();
    return;
  }

  const edgeZone = 52;
  const maxSpeed = 10;
  let deltaY = 0;

  if (session.clientY < edgeZone) {
    deltaY = -Math.ceil(((edgeZone - session.clientY) / edgeZone) * maxSpeed);
  } else if (session.clientY > window.innerHeight - edgeZone) {
    deltaY = Math.ceil(((session.clientY - (window.innerHeight - edgeZone)) / edgeZone) * maxSpeed);
  }

  if (deltaY !== 0) {
    const scrollable = findScrollableContainerAt(session.clientX, session.clientY);
    if (scrollable) {
      const prev = scrollable.scrollTop;
      scrollable.scrollTop += deltaY;
      if (scrollable.scrollTop === prev) {
        window.scrollBy(0, deltaY);
      }
    } else {
      window.scrollBy(0, deltaY);
    }

    const { slot, isOverBank } = findHoveredTargets(
      session.scopeId,
      session.clientX,
      session.clientY,
      session.pointerType,
      session.fromBlank
    );
    session.hoveredSlotEl = slot?.element ?? null;
    session.hoveredBlank = slot?.blankNum ?? null;
    session.isOverBank = isOverBank;
    updateFloatingPreviewPosition(
      session.clientX,
      session.clientY,
      session.pointerType,
      Boolean(slot || isOverBank),
      session.highContrast
    );
    notifyDragSubscribers();
  }

  autoScrollRafId = window.requestAnimationFrame(tickAutoScroll);
}

function preventTouchScrollDuringDrag(ev: TouchEvent) {
  if (activeDragSession && activeDragSession.pointerType === 'touch') {
    if (ev.cancelable) {
      ev.preventDefault();
    }
  }
}

function detachGlobalDragListeners() {
  window.removeEventListener('pointermove', handleGlobalPointerMove);
  window.removeEventListener('pointerup', handleGlobalPointerUp);
  window.removeEventListener('pointercancel', handleGlobalPointerCancel);
  window.removeEventListener('blur', handleGlobalWindowBlur);
  window.removeEventListener('touchmove', preventTouchScrollDuringDrag);
  stopAutoScrollLoop();
}

function releaseActiveCapture(session: ActivePointerDragSession) {
  try {
    if (
      session.captureTarget &&
      session.captureTarget.isConnected &&
      session.captureTarget.hasPointerCapture?.(session.pointerId)
    ) {
      session.captureTarget.releasePointerCapture(session.pointerId);
    }
  } catch {
    // Ignore pointer capture release errors
  }
}

function handleGlobalPointerMove(ev: PointerEvent) {
  const session = activeDragSession;
  if (!session || ev.pointerId !== session.pointerId) return;

  session.clientX = ev.clientX;
  session.clientY = ev.clientY;

  if (!session.hasMoved) {
    const dist = Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY);
    if (dist < DRAG_MOVE_THRESHOLD_PX) return;
    session.hasMoved = true;
    createFloatingPreview(session.word, session.highContrast);
    if (autoScrollRafId === null) {
      autoScrollRafId = window.requestAnimationFrame(tickAutoScroll);
    }
  }

  if (ev.cancelable) {
    ev.preventDefault();
  }

  const { slot, isOverBank } = findHoveredTargets(
    session.scopeId,
    ev.clientX,
    ev.clientY,
    session.pointerType,
    session.fromBlank
  );
  session.hoveredSlotEl = slot?.element ?? null;
  session.hoveredBlank = slot?.blankNum ?? null;
  session.isOverBank = isOverBank;

  updateFloatingPreviewPosition(
    ev.clientX,
    ev.clientY,
    session.pointerType,
    Boolean(slot || isOverBank),
    session.highContrast
  );
  notifyDragSubscribers();
}

function finishPointerDrag(ev: PointerEvent | null, cancelled: boolean) {
  const session = activeDragSession;
  if (!session) return;
  if (ev && ev.pointerId !== session.pointerId) return;

  activeDragSession = null;
  detachGlobalDragListeners();
  releaseActiveCapture(session);

  // Prevent browser synthetic click from double-triggering right after pointerup
  suppressClickUntil = performance.now() + 400;

  if (!session.hasMoved) {
    removeFloatingPreviewImmediate();
    notifyDragSubscribers();
    if (!cancelled) {
      session.onTap();
    }
    return;
  }

  if (cancelled) {
    animateFloatingPreviewSnapBack(session.originCenterX, session.originCenterY);
    notifyDragSubscribers();
    return;
  }

  const finalX = ev ? ev.clientX : session.clientX;
  const finalY = ev ? ev.clientY : session.clientY;
  const { slot, isOverBank } = findHoveredTargets(
    session.scopeId,
    finalX,
    finalY,
    session.pointerType,
    session.fromBlank
  );

  if (slot) {
    removeFloatingPreviewImmediate();
    notifyDragSubscribers();
    if (session.fromBlank !== undefined && slot.blankNum === session.fromBlank) {
      // Dropped back onto its own slot — keep it smoothly in place
      return;
    }
    slot.onDropWord(slot.blankNum, session.word, session.fromBlank);
    return;
  }

  if (session.fromBlank !== undefined && isOverBank && session.onClearSource) {
    removeFloatingPreviewImmediate();
    notifyDragSubscribers();
    session.onClearSource();
    return;
  }

  // Released outside any drop target: smoothly return floating chip to origin
  animateFloatingPreviewSnapBack(session.originCenterX, session.originCenterY);
  notifyDragSubscribers();
}

function handleGlobalPointerUp(ev: PointerEvent) {
  finishPointerDrag(ev, false);
}

function handleGlobalPointerCancel(ev: PointerEvent) {
  finishPointerDrag(ev, true);
}

function handleGlobalWindowBlur() {
  finishPointerDrag(null, true);
}

function startPointerDragSession(params: {
  e: React.PointerEvent<HTMLElement>;
  scopeId: string;
  word: string;
  sourceKey: string;
  fromBlank?: number;
  onTap: () => void;
  onClearSource?: () => void;
  highContrast: boolean;
}) {
  const { e, scopeId, word, sourceKey, fromBlank, onTap, onClearSource, highContrast } = params;
  // Ignore non-primary mouse buttons (e.g., right-click)
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (activeDragSession) {
    finishPointerDrag(null, true);
  }

  const targetEl = e.currentTarget;
  const rect = targetEl.getBoundingClientRect();

  try {
    targetEl.setPointerCapture(e.pointerId);
  } catch {
    // Safe fallback to window listeners
  }

  activeDragSession = {
    scopeId,
    pointerId: e.pointerId,
    pointerType: e.pointerType || 'mouse',
    word,
    sourceKey,
    fromBlank,
    onTap,
    onClearSource,
    highContrast,
    captureTarget: targetEl,
    startX: e.clientX,
    startY: e.clientY,
    clientX: e.clientX,
    clientY: e.clientY,
    originCenterX: rect.left + rect.width / 2,
    originCenterY: rect.top + rect.height / 2,
    hasMoved: false,
    hoveredSlotEl: null,
    hoveredBlank: null,
    isOverBank: false,
  };

  window.addEventListener('pointermove', handleGlobalPointerMove, { passive: false });
  window.addEventListener('pointerup', handleGlobalPointerUp);
  window.addEventListener('pointercancel', handleGlobalPointerCancel);
  window.addEventListener('blur', handleGlobalWindowBlur);
  if (e.pointerType === 'touch') {
    window.addEventListener('touchmove', preventTouchScrollDuringDrag, { passive: false });
  }
}

interface DragDropInlineTextProps {
  text: string;
  placements: Record<string, string>;
  activeBlank: number | null;
  onSelectBlank: (blankNum: number | null) => void;
  onDropWord: (blankNum: number, word: string, fromBlank?: number) => void;
  onClearBlank: (blankNum: number) => void;
  allowedParenthesizedIndices?: Set<number> | null;
  expectedAnswersMap?: Record<string, string>;
  showKeyFeedback?: boolean;
  forceRtl?: boolean;
  highContrast?: boolean;
  className?: string;
  dragScopeId?: string;
}

export const DragDropInlineText: React.FC<DragDropInlineTextProps> = ({
  text,
  placements,
  activeBlank,
  onSelectBlank,
  onDropWord,
  onClearBlank,
  allowedParenthesizedIndices = null,
  expectedAnswersMap,
  showKeyFeedback = false,
  forceRtl,
  highContrast = false,
  className = '',
  dragScopeId = 'default',
}) => {
  const pointerDrag = useDragDropPointerSnapshot(dragScopeId);
  const callbacksRef = useRef({ onDropWord, onClearBlank });
  callbacksRef.current = { onDropWord, onClearBlank };

  const mountedSlotElsRef = useRef<Map<number, HTMLElement>>(new Map());

  useEffect(() => {
    return () => {
      mountedSlotElsRef.current.forEach((el) => {
        slotRegistry.delete(el);
      });
      mountedSlotElsRef.current.clear();
    };
  }, []);

  const registerSlotEl = (tokenIdx: number, blankNum: number, el: HTMLElement | null) => {
    const prevEl = mountedSlotElsRef.current.get(tokenIdx);
    if (prevEl && prevEl !== el) {
      slotRegistry.delete(prevEl);
      mountedSlotElsRef.current.delete(tokenIdx);
    }
    if (el) {
      mountedSlotElsRef.current.set(tokenIdx, el);
      slotRegistry.set(el, {
        scopeId: dragScopeId,
        blankNum,
        element: el,
        onDropWord: (b, w, from) => callbacksRef.current.onDropWord(b, w, from),
        onClearBlank: (b) => callbacksRef.current.onClearBlank(b),
      });
    }
  };

  const flattened = flattenRichHtmlBlocksForInlineSlots(text);
  const tokens = tokenizeInlineBlankSlots(flattened, allowedParenthesizedIndices);

  return (
    <div translate="no" className={`notranslate leading-loose ${className}`}>
      {tokens.map((token, pIdx) => {
        if (token.kind === 'text') {
          return <MathText key={pIdx} text={token.content} forceRtl={forceRtl} />;
        }

        const bNum = token.index;
        const placedWord = placements[String(bNum)] ?? '';
        const isTarget = activeBlank === bNum;
        const slotEl = mountedSlotElsRef.current.get(pIdx) ?? null;
        const isPointerHovered =
          pointerDrag.isDragging &&
          ((slotEl !== null && pointerDrag.hoveredSlotEl === slotEl) ||
            (pointerDrag.hoveredSlotEl === null && pointerDrag.hoveredBlank === bNum));
        const isBeingDraggedOut =
          pointerDrag.isDragging && pointerDrag.sourceKey === `slot:${bNum}`;
        const expectedWord = expectedAnswersMap?.[String(bNum)]?.trim() ?? '';
        const hasValidExpected = isValidDragDropWord(expectedWord);
        const isCorrectPlaced =
          Boolean(placedWord) &&
          showKeyFeedback &&
          hasValidExpected &&
          placedWord.trim().toLowerCase() === expectedWord.toLowerCase();
        const isWrongPlaced =
          Boolean(placedWord) &&
          showKeyFeedback &&
          hasValidExpected &&
          placedWord.trim().toLowerCase() !== expectedWord.toLowerCase();

        const handleSlotTap = () => {
          if (placedWord) {
            onClearBlank(bNum);
          } else {
            onSelectBlank(isTarget ? null : bNum);
          }
        };

        return (
          <span
            key={pIdx}
            ref={(el) => registerSlotEl(pIdx, bNum, el)}
            data-dd-slot-blank={bNum}
            data-dd-scope={dragScopeId}
            role="button"
            tabIndex={0}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => {
              if (placedWord) e.preventDefault();
            }}
            onPointerDown={(e) => {
              if (!placedWord) return;
              startPointerDragSession({
                e,
                scopeId: dragScopeId,
                word: placedWord,
                sourceKey: `slot:${bNum}`,
                fromBlank: bNum,
                onTap: handleSlotTap,
                onClearSource: () => onClearBlank(bNum),
                highContrast,
              });
            }}
            onClick={() => {
              if (performance.now() < suppressClickUntil) return;
              handleSlotTap();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSlotTap();
              }
            }}
            title={
              placedWord
                ? 'Seret untuk memindah/menarik keluar kata, atau ketuk untuk melepas'
                : 'Seret kata ke kotak ini, atau ketuk kotak lalu pilih kata di bank kata'
            }
            className={`inline-flex items-center justify-center gap-1.5 mx-1 my-0.5 px-3 py-0.5 min-w-[104px] min-h-[32px] rounded-lg border-2 text-xs sm:text-sm font-bold align-baseline transition-all select-none [-webkit-touch-callout:none] ${
              placedWord ? 'touch-none cursor-grab active:cursor-grabbing' : 'cursor-pointer'
            } ${isBeingDraggedOut ? 'opacity-40 scale-95' : ''} ${
              placedWord
                ? isPointerHovered && !isBeingDraggedOut
                  ? 'bg-blue-700 border-amber-400 text-white ring-2 ring-amber-400/60 scale-[1.04] shadow-md'
                  : isCorrectPlaced
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                    : isWrongPlaced
                      ? 'bg-rose-600 border-rose-600 text-white shadow-2xs'
                      : 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-2xs'
                : isPointerHovered
                  ? 'bg-blue-100 border-[#1D4ED8] border-dashed text-[#1D4ED8] ring-2 ring-blue-500/45 scale-[1.05] shadow-sm'
                  : isTarget
                    ? 'bg-amber-50 border-amber-500 border-dashed text-amber-800 ring-2 ring-amber-400/40'
                    : pointerDrag.isDragging
                      ? highContrast
                        ? 'bg-slate-800 border-blue-400/80 border-dashed text-blue-200'
                        : 'bg-blue-50/50 border-blue-400 border-dashed text-blue-500 shadow-2xs'
                      : highContrast
                        ? 'bg-slate-800 border-slate-500 border-dashed text-slate-300 hover:border-blue-400'
                        : 'bg-white border-blue-300 border-dashed text-slate-400 hover:border-[#1D4ED8] hover:bg-blue-50/60 shadow-2xs'
            }`}
          >
            {placedWord ? (
              <>
                <span className="truncate max-w-[200px]">{placedWord}</span>
                <X className="w-3.5 h-3.5 opacity-85 shrink-0" />
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide">
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-extrabold ${
                    isPointerHovered
                      ? 'bg-[#1D4ED8] text-white'
                      : isTarget
                        ? 'bg-amber-500 text-white'
                        : highContrast
                          ? 'bg-slate-700 text-slate-200'
                          : 'bg-blue-100 text-[#1D4ED8]'
                  }`}
                >
                  {bNum}
                </span>
                <span className="opacity-75">••••</span>
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
};

interface DragDropWordBankProps {
  words: string[];
  placements: Record<string, string>;
  blankNums: number[];
  activeBlank: number | null;
  onPlaceWord: (blankNum: number, word: string) => void;
  onResetAll?: () => void;
  highContrast?: boolean;
  compact?: boolean;
  title?: string;
  emptyMessage?: string;
  expectedAnswers?: Array<{ index: number; text: string }>;
  showKey?: boolean;
  dragScopeId?: string;
}

export const DragDropWordBank: React.FC<DragDropWordBankProps> = ({
  words,
  placements,
  blankNums,
  activeBlank,
  onPlaceWord,
  onResetAll,
  highContrast = false,
  compact = false,
  title,
  emptyMessage = 'Isi minimal satu kunci rumpang atau kata pengecoh untuk menampilkan bank kata.',
  expectedAnswers,
  showKey = false,
  dragScopeId = 'default',
}) => {
  const pointerDrag = useDragDropPointerSnapshot(dragScopeId);
  const bankContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = bankContainerRef.current;
    if (!el) return;
    bankRegistry.set(el, { scopeId: dragScopeId, element: el });
    return () => {
      bankRegistry.delete(el);
    };
  }, [dragScopeId]);

  const usedCount: Record<string, number> = {};
  Object.values(placements).forEach((w) => {
    if (w) usedCount[w] = (usedCount[w] ?? 0) + 1;
  });

  const renderedPoolCount: Record<string, number> = {};
  const visibleWords: Array<{ word: string; idx: number }> = [];
  words.forEach((word, idx) => {
    renderedPoolCount[word] = (renderedPoolCount[word] ?? 0) + 1;
    if (renderedPoolCount[word] > (usedCount[word] ?? 0)) {
      visibleWords.push({ word, idx });
    }
  });

  const filledCount = Object.values(placements).filter(Boolean).length;
  const validExpectedAnswers = (expectedAnswers ?? []).filter((a) => isValidDragDropWord(a.text));
  const isPullingOutFromSlot =
    pointerDrag.isDragging && pointerDrag.fromBlank !== undefined;

  return (
    <div
      ref={bankContainerRef}
      data-dd-bank-scope={dragScopeId}
      translate="no"
      className={`notranslate rounded-xl border transition-all ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-2.5'
      } ${
        isPullingOutFromSlot && pointerDrag.isOverBank
          ? highContrast
            ? 'bg-blue-950/60 border-blue-400 border-dashed ring-2 ring-blue-400/40'
            : 'bg-blue-50/95 border-[#1D4ED8] border-dashed ring-2 ring-blue-400/35'
          : isPullingOutFromSlot
            ? highContrast
              ? 'bg-slate-800/80 border-blue-400/60 border-dashed'
              : 'bg-blue-50/40 border-blue-300 border-dashed'
            : highContrast
              ? 'bg-slate-800/70 border-slate-700'
              : 'bg-slate-50/90 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`text-xs font-semibold ${
            isPullingOutFromSlot && pointerDrag.isOverBank
              ? highContrast
                ? 'text-blue-300'
                : 'text-[#1D4ED8]'
              : highContrast
                ? 'text-slate-300'
                : 'text-slate-600'
          }`}
        >
          {isPullingOutFromSlot
            ? 'Lepaskan kata di area Bank Kata ini untuk menariknya keluar dari kotak rumpang.'
            : (title ??
              `Bank Kata — Seret ke kotak kosong di atas atau ketuk kata untuk mengisi rumpang${
                activeBlank ? ` (target kotak #${activeBlank})` : ''
              }:`)}
        </div>
        {onResetAll && filledCount > 0 && (
          <button
            type="button"
            onClick={onResetAll}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              highContrast
                ? 'border-slate-600 bg-slate-900 text-slate-200 hover:border-blue-400'
                : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-[#1D4ED8]'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Uji Coba</span>
          </button>
        )}
      </div>

      {words.length === 0 ? (
        <div className="text-xs italic text-slate-400 py-1">{emptyMessage}</div>
      ) : visibleWords.length === 0 ? (
        <div
          className={`text-xs italic py-1 ${
            highContrast ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          Semua pilihan kata sudah ditempatkan. Seret kata keluar atau ketuk kotak jawaban di teks
          untuk melepas kata.
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {visibleWords.map(({ word, idx }) => {
            const chipKey = `bank:${word}:${idx}`;
            const isBeingDragged =
              pointerDrag.isDragging && pointerDrag.sourceKey === chipKey;

            const handleChipTap = () => {
              const targetBlank =
                activeBlank ??
                blankNums.find((num) => !placements[String(num)]) ??
                blankNums[0];
              if (targetBlank !== undefined) {
                onPlaceWord(targetBlank, word);
              }
            };

            return (
              <button
                key={`${word}-${idx}`}
                type="button"
                onDragStart={(e) => e.preventDefault()}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  startPointerDragSession({
                    e,
                    scopeId: dragScopeId,
                    word,
                    sourceKey: chipKey,
                    onTap: handleChipTap,
                    highContrast,
                  });
                }}
                onClick={() => {
                  if (performance.now() < suppressClickUntil) return;
                  handleChipTap();
                }}
                className={`inline-flex items-center gap-1.5 touch-none select-none [-webkit-touch-callout:none] ${
                  compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs md:text-sm'
                } rounded-xl border font-semibold shadow-2xs transition-all cursor-grab active:cursor-grabbing ${
                  isBeingDragged
                    ? 'opacity-35 scale-95 border-dashed border-[#1D4ED8]'
                    : highContrast
                      ? 'bg-slate-900 border-slate-600 text-white hover:border-blue-400 hover:bg-slate-800'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-[#1D4ED8] hover:bg-blue-50 hover:text-[#1D4ED8]'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5 opacity-45 shrink-0 pointer-events-none" />
                <span className="pointer-events-none">{word}</span>
              </button>
            );
          })}
        </div>
      )}

      {showKey && validExpectedAnswers.length > 0 && (
        <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-emerald-700 mr-1">Kunci Jawaban:</span>
          {validExpectedAnswers.map((a) => (
            <span
              key={a.index}
              className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
            >
              #{a.index} = {a.text.trim()}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface DragDropInteractivePreviewCardProps {
  stimulus?: string;
  prompt: string;
  dragDropItems?: DragDropTextConfig;
  extraDistractorsCsv?: string;
  forceRtl?: boolean;
  showKey?: boolean;
  compact?: boolean;
}

/**
 * Self-contained interactive preview for `PRATINJAU TAMPILAN SISWA` boxes inside QuestionBuilderView
 * so teachers can test clicking and dragging chips directly in the inline preview.
 */
export const DragDropInteractivePreviewCard: React.FC<DragDropInteractivePreviewCardProps> = ({
  stimulus,
  prompt,
  dragDropItems,
  extraDistractorsCsv,
  forceRtl,
  showKey = false,
  compact = true,
}) => {
  const previewScopeId = useId();
  const [placements, setPlacements] = useState<Record<string, string>>({});
  const [activeBlank, setActiveBlank] = useState<number | null>(null);

  const allowedParenIndices = resolveDragDropAllowedParenIndices(dragDropItems, false);
  const words = buildDragDropWordPool(dragDropItems, extraDistractorsCsv);
  const blankNums = Array.from(
    new Set([
      ...extractInlineBlankNumbers(allowedParenIndices, stimulus, prompt),
      ...(dragDropItems?.answers ?? [])
        .filter((a) => allowedParenIndices === null || isValidDragDropWord(a.text))
        .map((a) => a.index),
    ])
  ).sort((a, b) => a - b);

  const expectedMap: Record<string, string> = {};
  for (const a of dragDropItems?.answers ?? []) {
    if (isValidDragDropWord(a.text)) {
      expectedMap[String(a.index)] = a.text.trim();
    }
  }

  const handlePlaceWord = (blankNum: number, word: string, fromBlank?: number) => {
    setPlacements((prev) => {
      const next = { ...prev };
      if (fromBlank !== undefined && fromBlank !== blankNum) {
        const targetExisting = next[String(blankNum)];
        if (targetExisting) next[String(fromBlank)] = targetExisting;
        else delete next[String(fromBlank)];
      }
      next[String(blankNum)] = word;
      return next;
    });
    setActiveBlank(null);
  };

  const handleClearBlank = (blankNum: number) => {
    setPlacements((prev) => {
      const next = { ...prev };
      delete next[String(blankNum)];
      return next;
    });
  };

  const hasStimulus = Boolean(
    stimulus &&
      (stripHtmlToText(stimulus).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(stimulus))
  );
  const hasPrompt = Boolean(
    prompt &&
      (stripHtmlToText(prompt).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(prompt))
  );
  const stimulusHasBlanks = hasInlineBlankMarkers(stimulus, allowedParenIndices);
  const promptHasBlanks = hasInlineBlankMarkers(prompt, allowedParenIndices);

  return (
    <div className="space-y-3">
      {hasStimulus && stimulus && (
        <div className="rounded-xl bg-white border border-blue-200/70 p-3.5 sm:p-4 w-full max-w-full overflow-hidden text-left text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Teks Bacaan / Wacana
          </div>
          {stimulusHasBlanks ? (
            <DragDropInlineText
              text={stimulus}
              placements={placements}
              activeBlank={activeBlank}
              onSelectBlank={setActiveBlank}
              onDropWord={handlePlaceWord}
              onClearBlank={handleClearBlank}
              allowedParenthesizedIndices={allowedParenIndices}
              expectedAnswersMap={expectedMap}
              showKeyFeedback={showKey}
              dragScopeId={previewScopeId}
              className="w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          ) : (
            <MathText
              text={stimulus}
              className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          )}
        </div>
      )}

      {hasPrompt && (
        <div
          className={`w-full max-w-full overflow-hidden text-sm font-medium text-slate-900 break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
            forceRtl ? 'text-right' : 'text-left'
          }`}
        >
          {promptHasBlanks ? (
            <DragDropInlineText
              text={prompt}
              placements={placements}
              activeBlank={activeBlank}
              onSelectBlank={setActiveBlank}
              onDropWord={handlePlaceWord}
              onClearBlank={handleClearBlank}
              allowedParenthesizedIndices={allowedParenIndices}
              expectedAnswersMap={expectedMap}
              showKeyFeedback={showKey}
              forceRtl={forceRtl}
              dragScopeId={previewScopeId}
              className="w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          ) : (
            <MathText
              text={prompt}
              forceRtl={forceRtl}
              className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          )}
        </div>
      )}

      <DragDropWordBank
        words={words}
        placements={placements}
        blankNums={blankNums}
        activeBlank={activeBlank}
        onPlaceWord={(blankNum, word) => handlePlaceWord(blankNum, word)}
        onResetAll={() => {
          setPlacements({});
          setActiveBlank(null);
        }}
        compact={compact}
        expectedAnswers={dragDropItems?.answers}
        showKey={showKey}
        dragScopeId={previewScopeId}
      />
    </div>
  );
};

interface ClozeInlineTextProps {
  text: string;
  clozeBlanks?: ClozeBlank[];
  selections: Record<string, number>;
  onSelectChoice: (blankNum: number, choiceIndex: number | null) => void;
  optionOrders?: Record<number, number[]>;
  allowedParenthesizedIndices?: Set<number> | null;
  showKeyFeedback?: boolean;
  forceRtl?: boolean;
  highContrast?: boolean;
  className?: string;
}

export const ClozeInlineText: React.FC<ClozeInlineTextProps> = ({
  text,
  clozeBlanks,
  selections,
  onSelectChoice,
  optionOrders,
  allowedParenthesizedIndices = null,
  showKeyFeedback = false,
  forceRtl,
  highContrast = false,
  className = '',
}) => {
  const flattened = flattenRichHtmlBlocksForInlineSlots(text);
  const tokens = tokenizeInlineBlankSlots(flattened, allowedParenthesizedIndices);

  return (
    <div translate="no" className={`notranslate leading-loose ${className}`}>
      {tokens.map((token, pIdx) => {
        if (token.kind === 'text') {
          return <MathText key={pIdx} text={token.content} forceRtl={forceRtl} />;
        }

        const bNum = token.index;
        const blank = (clozeBlanks ?? []).find((b) => b.index === bNum);

        if (!blank) {
          // If it came from parenthesized (n) with no matching config, keep as plain text
          if (!token.explicit) {
            return <React.Fragment key={pIdx}>{token.raw}</React.Fragment>;
          }
          return (
            <select
              key={pIdx}
              disabled
              value=""
              className="inline-block mx-1 my-0.5 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-400 align-baseline"
            >
              <option value="">[ Pilih #{bNum} ]</option>
            </select>
          );
        }

        const selectedChoiceIdx = selections[String(bNum)];
        const order = optionOrders?.[bNum] ?? blank.choices.map((_, idx) => idx);
        const validOrder = order.filter((idx) => isValidClozeChoice(blank.choices[idx]));
        const displayOrder = validOrder.length > 0 ? validOrder : order;

        const hasSelection = selectedChoiceIdx !== undefined && selectedChoiceIdx !== null;
        const isCorrectSelection =
          showKeyFeedback && hasSelection && selectedChoiceIdx === blank.correctIndex;
        const isWrongSelection =
          showKeyFeedback && hasSelection && selectedChoiceIdx !== blank.correctIndex;

        return (
          <select
            key={pIdx}
            value={hasSelection ? String(selectedChoiceIdx) : ''}
            onChange={(e) => {
              const val = e.target.value;
              onSelectChoice(bNum, val === '' ? null : Number(val));
            }}
            className={`inline-block mx-1 my-0.5 px-2.5 py-1 rounded-lg border text-xs sm:text-sm font-semibold align-baseline cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
              isCorrectSelection
                ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                : isWrongSelection
                  ? 'bg-rose-50 border-rose-500 text-rose-900'
                  : hasSelection
                    ? highContrast
                      ? 'bg-blue-900 border-blue-400 text-white'
                      : 'bg-blue-50 border-[#1D4ED8] text-blue-900'
                    : highContrast
                      ? 'bg-slate-800 border-slate-600 text-slate-200'
                      : 'bg-white border-slate-300 text-slate-700 hover:border-blue-400'
            }`}
          >
            <option value="">[ Pilih #{bNum} ]</option>
            {displayOrder.map((origChoiceIdx) => {
              const rawText = blank.choices[origChoiceIdx] ?? '';
              const label = rawText.trim() || `(Opsi ${origChoiceIdx + 1} kosong)`;
              return (
                <option key={origChoiceIdx} value={String(origChoiceIdx)}>
                  {label}
                </option>
              );
            })}
          </select>
        );
      })}
    </div>
  );
};

interface ClozeInteractivePreviewCardProps {
  stimulus?: string;
  prompt: string;
  clozeBlanks?: ClozeBlank[];
  forceRtl?: boolean;
  showKey?: boolean;
}

/**
 * Self-contained interactive preview for `PRATINJAU TAMPILAN SISWA` boxes inside QuestionBuilderView
 * for `cloze_select` questions supporting both `[[n]]` and `(n)`.
 */
export const ClozeInteractivePreviewCard: React.FC<ClozeInteractivePreviewCardProps> = ({
  stimulus,
  prompt,
  clozeBlanks,
  forceRtl,
  showKey = false,
}) => {
  const [selections, setSelections] = useState<Record<string, number>>({});
  const allowedParenIndices = resolveClozeAllowedParenIndices(clozeBlanks, false);

  const handleSelectChoice = (blankNum: number, choiceIndex: number | null) => {
    setSelections((prev) => {
      const next = { ...prev };
      if (choiceIndex === null) delete next[String(blankNum)];
      else next[String(blankNum)] = choiceIndex;
      return next;
    });
  };

  const hasStimulus = Boolean(
    stimulus &&
      (stripHtmlToText(stimulus).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(stimulus))
  );
  const hasPrompt = Boolean(
    prompt &&
      (stripHtmlToText(prompt).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(prompt))
  );
  const stimulusHasBlanks = hasInlineBlankMarkers(stimulus, allowedParenIndices);
  const promptHasBlanks = hasInlineBlankMarkers(prompt, allowedParenIndices);
  const filledCount = Object.keys(selections).length;

  const validKeyBlanks = (clozeBlanks ?? []).filter((b) =>
    isValidClozeChoice(b.choices?.[b.correctIndex])
  );

  return (
    <div className="space-y-3">
      {hasStimulus && stimulus && (
        <div className="rounded-xl bg-white border border-blue-200/70 p-3.5 sm:p-4 w-full max-w-full overflow-hidden text-left text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Teks Bacaan / Wacana
          </div>
          {stimulusHasBlanks ? (
            <ClozeInlineText
              text={stimulus}
              clozeBlanks={clozeBlanks}
              selections={selections}
              onSelectChoice={handleSelectChoice}
              allowedParenthesizedIndices={allowedParenIndices}
              showKeyFeedback={showKey}
              className="w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          ) : (
            <MathText
              text={stimulus}
              className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          )}
        </div>
      )}

      {hasPrompt && (
        <div
          className={`w-full max-w-full overflow-hidden text-sm font-medium text-slate-900 break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
            forceRtl ? 'text-right' : 'text-left'
          }`}
        >
          {promptHasBlanks ? (
            <ClozeInlineText
              text={prompt}
              clozeBlanks={clozeBlanks}
              selections={selections}
              onSelectChoice={handleSelectChoice}
              allowedParenthesizedIndices={allowedParenIndices}
              showKeyFeedback={showKey}
              forceRtl={forceRtl}
              className="w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          ) : (
            <MathText
              text={prompt}
              forceRtl={forceRtl}
              className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
            />
          )}
        </div>
      )}

      {(filledCount > 0 || (showKey && validKeyBlanks.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {showKey && validKeyBlanks.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-emerald-700">Kunci Jawaban:</span>
              {validKeyBlanks.map((b) => (
                <span
                  key={b.index}
                  className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
                >
                  #{b.index} = {b.choices[b.correctIndex].trim()}
                </span>
              ))}
            </div>
          ) : (
            <span />
          )}
          {filledCount > 0 && (
            <button
              type="button"
              onClick={() => setSelections({})}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-[#1D4ED8] text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Uji Coba</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
