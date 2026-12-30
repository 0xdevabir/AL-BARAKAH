'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { type ReactNode, useEffect, useState } from 'react';
import { Icon } from './Icon.js';

/** The road home, drawn once: used wherever a page cannot be shown. */
function Road() {
  return (
    <svg className="road" viewBox="0 0 320 150" aria-hidden="true">
      <mask id="road-on" maskUnits="userSpaceOnUse" x="0" y="0" width="320" height="150">
        <path className="road-draw" pathLength="1" d="M8 128C60 134 92 118 84 92S40 62 72 42 160 40 158 78 150 128 206 126" />
      </mask>
      <path className="road-dash" mask="url(#road-on)" d="M8 128C60 134 92 118 84 92S40 62 72 42 160 40 158 78 150 128 206 126" />
      <g className="road-house">
        <path className="road-wall" d="M206 72 256 32l50 40v48a8 8 0 0 1-8 8h-84a8 8 0 0 1-8-8Z" />
        <path className="road-cross" d="M249 74h14v13h13v14h-13v13h-14v-13h-13V87h13Z" />
      </g>
    </svg>
  );
}

/** A page that does not exist, or no longer does. */
export function Lost({ title = 'We can’t find that page', children, action }: { title?: string; children?: ReactNode; action?: ReactNode }) {
  useLang();
  return (
    <main className="trouble">
      <Road />
      <h1>{say(title)}</h1>
      <p>{children ?? say('The link may be old, or the address may have a typing mistake.')}</p>
      <div className="trouble-do">{action ?? <button type="button" className="btn primary" onClick={() => location.assign(start())}>{say('Go to the home page')}</button>}</div>
    </main>
  );
}

/** Each part of the site starts at its own address: the partner desk, the admin, the doctor's and the rider's pages. */
const start = () => /^\/(partner|admin|doctor|delivery)(?=\/|$)/.exec(location.pathname)?.[0] ?? '/';

/** What people see when a page breaks while they use it. Give it to Next as `error.tsx`. */
export function Crashed({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useLang();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    console.error(error);
    setOffline(!navigator.onLine);
    // A page left open while a new version went live asks for files that are gone. Loading it again is the cure, once.
    if (!navigator.onLine || !/ChunkLoadError|Loading (CSS )?chunk|dynamically imported module/i.test(`${error.name} ${error.message}`)) return;
    const last = Number(sessionStorage.getItem('reloaded') ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem('reloaded', String(Date.now()));
    location.reload();
  }, [error]);
  useEffect(() => {
    const back = () => { setOffline(false); reset(); };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [reset]);
  return (
    <main className="trouble" role="alert">
      <span className="trouble-mark"><Icon name={offline ? 'phone' : 'undo'} size={30} /></span>
      <h1>{offline ? say('You are offline') : say('This page stopped working')}</h1>
      <p>{offline ? say('Check your internet. The page opens again by itself when you are back.') : say('Try again. If it happens a second time, start from the home page.')}</p>
      <div className="trouble-do">
        <button type="button" className="btn primary" onClick={reset}>{say('Try again')}</button>
        <button type="button" className="btn" onClick={() => location.assign(start())}>{say('Go to the home page')}</button>
      </div>
    </main>
  );
}
