'use client';

import { useRouter } from '@albarakah/ui';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';

const OPEN_EVENT = 'staff:command';
/** Opens the search window from a button; the keyboard shortcut is ⌘K / Ctrl+K. */
export const openCommand = () => window.dispatchEvent(new Event(OPEN_EVENT));

export interface CommandItem { id: string; group: string; label: string; sub?: string; icon?: IconName; avatar?: string; href: string; keys?: string }

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The keyboard: ⌘K or "/" opens the search window, "G then a letter" jumps straight to a page. */
export function useCommand(jump: Record<string, string>) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // A sheet or a question on screen has to be answered first.
        setOpen((o) => !o && !document.querySelector('dialog[open]'));
        return;
      }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
      const to = jump[e.key.toLowerCase()];
      if (e.key === '/') {
        e.preventDefault();
        setOpen(true);
      } else if (Date.now() - g < 1200 && to) {
        g = 0;
        router.push(to);
      } else if (e.key.toLowerCase() === 'g') g = Date.now();
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [router, jump]);

  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  useEffect(() => setOpen(false), [pathname]);

  return { open, close: () => setOpen(false), q, setQ };
}

/** The search window itself. Mounted only while open, so it always starts fresh. */
export function CommandPalette({ items, q, setQ, close, placeholder, busy }: {
  items: CommandItem[];
  q: string;
  setQ: (q: string) => void;
  close: () => void;
  placeholder: string;
  /** Results are still on their way. */
  busy?: boolean;
}) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const cur = Math.min(at, Math.max(0, items.length - 1));

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  function step(by: number) {
    const next = (cur + by + items.length) % Math.max(1, items.length);
    setAt(next);
    list.current?.querySelectorAll('.cmdk-item')[next]?.scrollIntoView({ block: 'nearest' });
  }
  function go(it?: CommandItem) {
    if (!it) return;
    close();
    router.push(it.href);
  }

  return (
    <div className="cmdk-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search and jump">
        <label className="cmdk-input">
          <Icon name="search" size={19} />
          <input
            ref={input}
            value={q}
            placeholder={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={items[cur] ? `cmdk-${items[cur]!.id}` : undefined}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
              else if (e.key === 'Enter') { e.preventDefault(); go(items[cur]); }
              else if (e.key === 'Escape') close();
              else if (e.key === 'Tab') e.preventDefault();
            }}
          />
          <button type="button" className="cmdk-close" onClick={close} tabIndex={-1} aria-label="Close search"><kbd>esc</kbd></button>
        </label>
        <span className="cmdk-busy" data-on={!!busy} aria-hidden="true" />
        <ul id="cmdk-list" ref={list} role="listbox" aria-label="Results" className="cmdk-list">
          {items.map((it, i) => (
            <li key={it.id} role="presentation">
              {it.group !== items[i - 1]?.group ? <p className="cmdk-group">{it.group}</p> : null}
              <button
                id={`cmdk-${it.id}`}
                type="button"
                role="option"
                aria-selected={i === cur}
                tabIndex={-1}
                className="cmdk-item"
                onMouseMove={() => setAt(i)}
                onClick={() => go(it)}
              >
                {it.avatar ? <span className="avatar small" aria-hidden="true">{it.avatar}</span> : <Icon name={it.icon ?? 'list'} size={18} />}
                <span className="grow">
                  <strong>{it.label}</strong>
                  {it.sub ? <span className="muted small"> {it.sub}</span> : null}
                </span>
                {it.keys ? <kbd>{it.keys}</kbd> : null}
              </button>
            </li>
          ))}
          {!items.length ? <li role="presentation" className="muted small cmdk-empty">{busy ? 'Searching…' : `No matches for “${q}”`}</li> : null}
        </ul>
        <p className="cmdk-foot muted small"><kbd>↑</kbd><kbd>↓</kbd> move, <kbd>↵</kbd> open, <kbd>/</kbd> or <kbd>⌘K</kbd> search anywhere, <kbd>G</kbd> then a letter to jump</p>
      </div>
    </div>
  );
}
