import React, { useCallback, useEffect, useRef } from 'react';

interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
  minHeightPx?: number;
  inputRefCallback?: (el: HTMLTextAreaElement | null) => void;
}

export const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = React.memo(
  ({
    value,
    minHeightPx = 150,
    inputRefCallback,
    className = '',
    onChange,
    onFocus,
    ...rest
  }) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);
    const inputRefCallbackRef = useRef(inputRefCallback);
    inputRefCallbackRef.current = inputRefCallback;

    const setTextareaRef = useCallback((el: HTMLTextAreaElement | null) => {
      innerRef.current = el;
      inputRefCallbackRef.current?.(el);
    }, []);

    const syncHeight = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.max(minHeightPx, el.scrollHeight)}px`;
    }, [minHeightPx]);

    useEffect(() => {
      syncHeight();
    }, [value, syncHeight]);

    useEffect(() => {
      const onWinResize = () => syncHeight();
      window.addEventListener('resize', onWinResize);
      return () => window.removeEventListener('resize', onWinResize);
    }, [syncHeight]);

    return (
      <textarea
        {...rest}
        ref={setTextareaRef}
        value={value}
        onFocus={(e) => {
          inputRefCallbackRef.current?.(e.currentTarget);
          if (onFocus) onFocus(e);
        }}
        onChange={(e) => {
          if (onChange) onChange(e);
          syncHeight();
        }}
        style={{ minHeight: `${minHeightPx}px` }}
        className={`resize-none overflow-hidden leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}
      />
    );
  }
);

