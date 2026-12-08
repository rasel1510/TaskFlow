import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const DEFAULT_WIDTH = 520;
const MIN_WIDTH = 360;
const MAX_WIDTH = 920;
const WIDTH_STEP = 32;

function viewportMax() {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - 24));
}

export function useCopilotWidth(accountId: string) {
  const key = 'flowsync:copilot-width:' + accountId;
  const panelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number; current: number } | null>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [maximum, setMaximum] = useState(MAX_WIDTH);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      if (saved >= MIN_WIDTH && saved <= MAX_WIDTH) setWidth(saved);
    } catch {}
  }, [key]);

  useEffect(() => {
    const updateMaximum = () => setMaximum(viewportMax());
    updateMaximum();
    window.addEventListener('resize', updateMaximum);
    return () => window.removeEventListener('resize', updateMaximum);
  }, []);

  function commit(value: number) {
    setWidth(value);
    try { localStorage.setItem(key, String(value)); } catch {}
  }

  const visibleWidth = Math.min(width, maximum);

  function adjustWidth(direction: -1 | 1) {
    commit(Math.max(MIN_WIDTH, Math.min(maximum, visibleWidth + direction * WIDTH_STEP)));
  }

  return {
    panelRef,
    width,
    handle: {
      role: 'separator',
      tabIndex: 0,
      'aria-label': 'Resize FlowAi drawer',
      'aria-orientation': 'vertical' as const,
      'aria-valuemin': MIN_WIDTH,
      'aria-valuemax': maximum,
      'aria-valuenow': visibleWidth,
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0 || !event.isPrimary || !panelRef.current) return;
        const currentWidth = Math.round(panelRef.current.getBoundingClientRect().width);
        drag.current = { x: event.clientX, width: currentWidth, current: currentWidth };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const next = Math.max(MIN_WIDTH, Math.min(viewportMax(), drag.current.width + drag.current.x - event.clientX));
        drag.current.current = next;
        panelRef.current?.style.setProperty('--flowai-width', next + 'px');
      },
      onLostPointerCapture() {
        if (!drag.current) return;
        commit(drag.current.current);
        drag.current = null;
      },
      onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        switch (event.key) {
          case 'ArrowLeft':
          case 'ArrowRight':
            event.preventDefault();
            adjustWidth(event.key === 'ArrowLeft' ? 1 : -1);
            break;
          case 'Home':
          case 'End':
            event.preventDefault();
            commit(event.key === 'Home' ? MIN_WIDTH : maximum);
            break;
        }
      },
    },
  };
}
