'use client';

import { useSyncExternalStore } from 'react';
import { chosenLang, drawIn, firstLang, type Lang, onLang, setLang } from './lang.js';

/** Draws the component again when the language changes, and tells say() and the date helpers which one to use. */
export function useLang(): Lang {
  const l = useSyncExternalStore(onLang, chosenLang, firstLang);
  drawIn(l);
  return l;
}

/** The way to the other language, named in that language. It is on every screen. */
export function LangButton({ className = '' }: { className?: string }) {
  return (
    <button type="button" className={`lang-btn ${className}`} onClick={() => setLang(chosenLang() === 'bn' ? 'en' : 'bn')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" /></svg>
      <span className="bi"><span className="bi-bn" lang="en">English</span><span className="bi-en" lang="bn">বাংলা</span></span>
    </button>
  );
}
