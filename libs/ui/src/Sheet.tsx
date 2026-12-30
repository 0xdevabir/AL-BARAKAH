'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useEffect, useRef, useState } from 'react';

/** The page behind may scroll again once no sheet is left open. */
function release() {
  if (!document.querySelector('dialog.sheet[open]')) document.documentElement.classList.remove('sheet-open');
}

/**
 * Bottom sheet on phones, centred card on wide screens. On touch it follows the finger
 * and dismisses past a threshold or a quick flick — the iOS card gesture.
 */
export function Sheet({
  open,
  onClose,
  title,
  heading,
  dismissible = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Shown in place of the title, when it is more than plain text. */
  heading?: React.ReactNode;
  dismissible?: boolean;
  children: React.ReactNode;
}) {
  useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  /** What was in the sheet, kept on screen while it slides away. */
  const kept = useRef<React.ReactNode>(null);
  if (open) kept.current = children;
  const [closing, setClosing] = useState(false);

  // React hands a nested sheet's events to this one too; only its own may close or drag it.
  const own = (e: React.SyntheticEvent) => (e.target as HTMLElement).closest('dialog') === dialog.current;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open) {
      setClosing(false);
      if (el.open) return;
      el.style.transform = '';
      el.style.transition = '';
      el.showModal();
      document.documentElement.classList.add('sheet-open');
      return;
    }
    const shut = () => {
      el.close();
      kept.current = null;
      setClosing(false);
      release();
    };
    // Already dragged off the screen, or closed by the browser: there is nothing left to slide away.
    if (!el.open || el.style.transform || matchMedia('(prefers-reduced-motion: reduce)').matches) return shut();
    setClosing(true);
    const t = setTimeout(shut, 240);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const el = dialog.current;
    return () => {
      el?.close();
      release();
    };
  }, []);

  function onTouchStart(e: React.TouchEvent) {
    if (!dismissible || !own(e) || window.matchMedia('(min-width: 720px)').matches) return;
    // Drag from the grabber/header any time, or from the content once it is scrolled to the top,
    // so inner scrolling still works.
    const onHandle = (e.target as HTMLElement).closest('.grab, .sheet-head');
    if (!onHandle && (body.current?.scrollTop ?? 0) > 0) return;
    drag.current = { y: e.touches[0]!.clientY, t: Date.now(), dy: 0 };
  }
  function onTouchMove(e: React.TouchEvent) {
    const d = drag.current;
    const el = dialog.current;
    if (!d || !el) return;
    const dy = e.touches[0]!.clientY - d.y;
    d.dy = dy;
    // Pulling up past the resting point resists, like a rubber band.
    const shown = dy >= 0 ? dy : -Math.sqrt(-dy) * 2.2;
    el.style.transition = 'none';
    el.style.transform = `translateY(${shown}px)`;
  }
  function onTouchEnd() {
    const d = drag.current;
    const el = dialog.current;
    drag.current = null;
    if (!d || !el) return;
    const velocity = d.dy / Math.max(1, Date.now() - d.t);
    if (d.dy > 140 || (d.dy > 40 && velocity > 0.6)) {
      el.style.transition = 'transform 0.26s cubic-bezier(0.32, 0.72, 0, 1)';
      el.style.transform = 'translateY(110%)';
      setTimeout(onClose, 220);
    } else {
      el.style.transition = 'transform 0.5s cubic-bezier(0.22, 1.25, 0.36, 1)';
      el.style.transform = '';
    }
  }

  return (
    <dialog
      ref={dialog}
      className={`sheet${closing ? ' closing' : ''}`}
      aria-label={title}
      onClose={(e) => {
        // The browser reports a close late; by then the sheet may have been opened again.
        if (e.target === dialog.current && !dialog.current.open) onClose();
      }}
      onCancel={(e) => {
        if (e.target !== dialog.current) return;
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && dismissible) onClose();
      }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div className="sheet-body" ref={body}>
        {dismissible ? <div className="grab" aria-hidden="true" /> : null}
        <div className="sheet-head">
          <h2>{heading ?? title}</h2>
          {dismissible ? (
            <button type="button" className="sheet-x" aria-label={say('Close')} onClick={onClose}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
            </button>
          ) : null}
        </div>
        {open ? children : kept.current}
      </div>
    </dialog>
  );
}
