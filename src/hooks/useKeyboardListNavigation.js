import { useCallback, useEffect, useRef, useState } from 'react';

export const KEYBOARD_HIGHLIGHT_ROW_CLASS =
  'bg-blue-50/90 ring-2 ring-inset ring-blue-500/50';

export function useKeyboardListNavigation({
  itemsCount = 0,
  initialIndex = -1,
  onIndexChange = null,
  onEnter = null,
} = {}) {
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const rowRefs = useRef({});

  useEffect(() => {
    if (itemsCount <= 0) {
      setActiveIndex(-1);
    } else if (activeIndex >= itemsCount) {
      setActiveIndex(itemsCount - 1);
    }
  }, [itemsCount, activeIndex]);

  const registerRowRef = useCallback(
    (idx) => (el) => {
      if (el) rowRefs.current[idx] = el;
      else delete rowRefs.current[idx];
    },
    []
  );

  const focusIndex = useCallback(
    (nextIdx, triggerChange = true) => {
      if (itemsCount <= 0) return;
      const clamped = Math.max(0, Math.min(itemsCount - 1, nextIdx));
      setActiveIndex(clamped);
      const el = rowRefs.current[clamped];
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      if (triggerChange && onIndexChange) {
        onIndexChange(clamped);
      }
    },
    [itemsCount, onIndexChange]
  );

  const handleContainerKeyDown = useCallback(
    (e) => {
      if (itemsCount <= 0) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'select' || tag === 'textarea') return;
      if (tag === 'input') {
        const type = (e.target?.type || '').toLowerCase();
        if (type !== 'button' && type !== 'checkbox' && type !== 'radio') {
          if (e.key === 'ArrowDown' && activeIndex < 0) {
            e.preventDefault();
            focusIndex(0);
          }
          return;
        }
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusIndex(activeIndex < 0 ? 0 : activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusIndex(activeIndex <= 0 ? 0 : activeIndex - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        focusIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        focusIndex(itemsCount - 1);
      } else if (e.key === 'Enter' && activeIndex >= 0 && onEnter) {
        e.preventDefault();
        onEnter(activeIndex);
      }
    },
    [itemsCount, activeIndex, focusIndex, onEnter]
  );

  return {
    activeIndex,
    setActiveIndex,
    registerRowRef,
    focusIndex,
    handleContainerKeyDown,
  };
}
