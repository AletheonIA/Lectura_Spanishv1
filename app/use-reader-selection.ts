'use client';
import { useEffect, useRef, type RefObject } from 'react';
import { readerSelectionOffsets } from './reader-selection';
import type { SelectionRange } from './types';

export function useReaderSelection(rootRef: RefObject<HTMLElement | null>, onSelection: (range: SelectionRange) => boolean) {
  const callback = useRef(onSelection);
  const gesture = useRef({ pressed: false, touch: false, suppressClick: false });
  useEffect(() => { callback.current = onSelection; }, [onSelection]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const document = root.ownerDocument;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const capture = () => {
      const range = readerSelectionOffsets(root);
      return range ? callback.current(range) : false;
    };
    const changed = () => {
      clearTimeout(timer);
      if (!gesture.current.pressed) timer = setTimeout(capture, 120);
    };
    const begin = (event: PointerEvent) => {
      clearTimeout(timer);
      gesture.current = { pressed: true, touch: event.pointerType === 'touch', suppressClick: false };
    };
    const finish = () => {
      const pressed = gesture.current.pressed || gesture.current.touch;
      gesture.current.pressed = false;
      gesture.current.touch = false;
      if (pressed && capture()) gesture.current.suppressClick = true;
      changed();
    };
    const cancel = () => { gesture.current.pressed = false; if (gesture.current.touch) gesture.current.suppressClick = true; changed(); };
    root.addEventListener('pointerdown', begin);
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('selectionchange', changed);
    root.addEventListener('keyup', changed);
    root.addEventListener('touchend', finish);
    return () => {
      clearTimeout(timer);
      root.removeEventListener('pointerdown', begin);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('selectionchange', changed);
      root.removeEventListener('keyup', changed);
      root.removeEventListener('touchend', finish);
    };
  }, [rootRef]);
  return {
    consumeSelectionClick() {
      const suppress = gesture.current.suppressClick;
      gesture.current.suppressClick = false;
      return suppress;
    },
  };
}
