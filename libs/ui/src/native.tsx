'use client';

import { useEffect } from 'react';

/** Inside the Android app, Capacitor puts its bridge on every page of the site. In a browser there is none. */
interface Shell {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, Record<string, (...args: never[]) => unknown> | undefined>;
}

/** Calls one of the app's native features. False means there is no app here, so do it the browser's way. */
export function native(plugin: string, method: string, options: object = {}): boolean {
  const shell = typeof window === 'undefined' ? undefined : (window as { Capacitor?: Shell }).Capacitor;
  const run = shell?.isNativePlatform?.() ? shell.Plugins?.[plugin]?.[method] : undefined;
  if (!run) return false;
  void Promise.resolve((run as (o: object) => unknown)(options)).catch(() => undefined);
  return true;
}

/** Prints the page on screen; the app opens Android's own print and "Save as PDF" screen. */
export function printPage(name = document.title) {
  if (!native('PagePrint', 'print', { name })) window.print();
}

/** Where Back leaves the app, as on any Android app's first screen, rather than walking back through old tabs. */
const FIRST_SCREENS = /^\/(doctor|delivery|admin|partner(\/(desk|overview|kiosk))?)?\/?$/;

function back(canGoBack: boolean) {
  // Back closes what is on top first. A sheet that has to be answered refuses, as it does for Escape.
  const top = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1);
  // Then a page laid over the others, which says itself which button leaves it.
  const screen = document.querySelector<HTMLElement>('[data-back]');
  if (top) {
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
  } else if (screen) screen.click();
  else if (canGoBack && !FIRST_SCREENS.test(location.pathname)) history.back();
  else native('App', 'minimizeApp');
}

/** Android's Back button, and links that open the app. Draws nothing, and does nothing in a browser. */
export function NativeShell() {
  useEffect(() => {
    const shell = (window as { Capacitor?: Shell }).Capacitor;
    const app = shell?.isNativePlatform?.() ? shell.Plugins?.App : undefined;
    if (!app?.addListener) return;
    const listen = app.addListener as unknown as (event: string, run: (e: { canGoBack?: boolean; url?: string }) => void) => Promise<{ remove: () => void }>;
    const held = [
      listen('backButton', (e) => back(!!e.canGoBack)),
      listen('appUrlOpen', (e) => {
        const to = /^barakabari:\/\/app(\/[^/].*)$/.exec(e.url ?? '')?.[1];
        if (to) location.assign(location.origin + to);
      }),
    ];
    // The keyboard makes the app's window shorter without moving the page, which can hide the box being typed in.
    const show = () => {
      const box = document.activeElement;
      if (!box?.matches('input, textarea, select, [contenteditable]')) return;
      const { top, bottom } = box.getBoundingClientRect();
      if (top < 0 || bottom > innerHeight - 8) box.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    addEventListener('resize', show);
    return () => {
      removeEventListener('resize', show);
      held.forEach((h) => void Promise.resolve(h).then((l) => l.remove()));
    };
  }, []);
  return null;
}
