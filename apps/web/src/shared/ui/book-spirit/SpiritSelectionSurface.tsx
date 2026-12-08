import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BookSpiritWritingInput } from '../../book-spirit/bookSpiritBus';
import { writingInputForSelection } from '../../book-spirit/bookSpiritSelection';
import './spiritSelection.css';

export function SpiritSelectionSurface({ children, originalText, onPolish, onSummary }: {
  children: ReactNode;
  originalText: string;
  onPolish?: (input: BookSpiritWritingInput) => void;
  onSummary?: (input: BookSpiritWritingInput) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const dismissedSelection = useRef('');
  const [selection, setSelection] = useState<{ text: string; left: number; top: number }>();
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const hide = () => setSelection(undefined);
    const readSelection = () => {
      const active = document.activeElement;
      let text = '';
      let rect: DOMRect | undefined;
      if (active instanceof window.HTMLTextAreaElement && element.contains(active)) {
        text = active.value.slice(active.selectionStart, active.selectionEnd);
        rect = active.getBoundingClientRect();
      } else {
        const selected = window.getSelection();
        if (selected && !selected.isCollapsed && selected.rangeCount) {
          const range = selected.getRangeAt(0);
          const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
          const prose = start?.closest('[data-spirit-selection-prose]');
          if (prose && element.contains(prose) && prose.contains(range.endContainer)) {
            text = selected.toString();
            rect = range.getBoundingClientRect();
          }
        }
      }
      if (!rect || !writingInputForSelection('润色', text, originalText)) { hide(); return; }
      if (text === dismissedSelection.current) { hide(); return; }
      const next = {
        text,
        left: Math.max(12, Math.min(window.innerWidth - 308, rect.left + rect.width / 2 - 148)),
        top: Math.max(12, Math.min(window.innerHeight - 48, rect.top - 46)),
      };
      setSelection((current) => current?.text === next.text && current.left === next.left && current.top === next.top ? current : next);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && toolbar.current?.contains(event.relatedTarget)) return;
      hide();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && element.contains(event.target)) dismissedSelection.current = '';
      if (event.target instanceof Node && !element.contains(event.target) && !toolbar.current?.contains(event.target)) hide();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
      else dismissedSelection.current = '';
    };
    element.addEventListener('select', readSelection, true);
    element.addEventListener('pointerup', readSelection);
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') readSelection();
    };
    element.addEventListener('keyup', onKeyUp);
    element.addEventListener('focusout', onFocusOut);
    element.addEventListener('keydown', onKeyDown);
    // Native textarea blur does not bubble; listen during capture.
    element.addEventListener('blur', hide, true);
    document.addEventListener('selectionchange', readSelection);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      element.removeEventListener('select', readSelection, true);
      element.removeEventListener('pointerup', readSelection);
      element.removeEventListener('keyup', onKeyUp);
      element.removeEventListener('focusout', onFocusOut);
      element.removeEventListener('keydown', onKeyDown);
      element.removeEventListener('blur', hide, true);
      document.removeEventListener('selectionchange', readSelection);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
    };
  }, [originalText]);
  const run = (action: '润色' | '摘要', callback?: (input: BookSpiritWritingInput) => void) => {
    if (!selection || !callback) return;
    const input = writingInputForSelection(action, selection.text, originalText);
    dismissedSelection.current = selection.text;
    setSelection(undefined);
    if (input) callback(input);
  };
  return <div ref={host} className="spirit-selection-surface">
    {children}
    {selection && (onPolish || onSummary) ? createPortal(
      <div ref={toolbar} className="spirit-selection-bar" role="toolbar" aria-label="书灵划词微修"
        style={{ left: selection.left, top: selection.top }}
        onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()}>
        <span aria-hidden="true">灵</span>
        {onPolish ? <button type="button" onClick={() => run('润色', onPolish)}>请书灵润色这段</button> : null}
        {onSummary ? <button type="button" onClick={() => run('摘要', onSummary)}>按此段提炼摘要</button> : null}
      </div>, document.body,
    ) : null}
  </div>;
}
