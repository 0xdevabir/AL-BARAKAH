'use client';

import { useLang } from './LangButton.js';
import { say, num } from './lang.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from './api.js';
import { T } from './Bi.js';
import { type FaceBox, faceFinder, type Fit, fitOf } from './face.js';
import { haptic, toast } from './feedback.js';

/**
 * Sends the picture taken before a visit to private storage and returns its key for the session. A picture that
 * will not go through in 20 seconds is left out and the person told: it must never keep someone from a doctor.
 */
export async function uploadVisitPhoto(api: ApiClient, blob: Blob): Promise<string | undefined> {
  try {
    return await send(api, blob);
  } catch {
    toast('The picture could not be sent. The doctor will see you on the call.', 'bad');
    return undefined;
  }
}

async function send(api: ApiClient, blob: Blob): Promise<string> {
  const { key, url } = await api.post<{ key: string; url: string }>('/visit-photos/upload-url', { contentType: 'image/jpeg' });
  const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: blob, signal: AbortSignal.timeout(20_000) });
  if (!put.ok) throw new Error(`storage answered ${put.status}`);
  return key;
}

/** Square JPEG, up to 720 px: enough for the doctor to see a face or a rash, quick on mobile data. With a face in it, the square is cut around the face. */
async function square(src: CanvasImageSource, w: number, h: number, mirror: boolean, face?: FaceBox | null): Promise<Blob> {
  const full = Math.min(w, h);
  const side = face ? full * Math.min(1, Math.max(0.55, face.size * 2.5)) : full;
  const within = (middle: number, room: number) => Math.min(room - side, Math.max(0, middle - side / 2));
  const left = within(w / 2 + (face ? face.x - 0.5 : 0) * full, w);
  const top = within(h / 2 + (face ? face.y - 0.5 : 0) * full, h);
  const out = Math.min(720, side);
  const c = document.createElement('canvas');
  c.width = c.height = out;
  const g = c.getContext('2d')!;
  if (mirror) {
    g.translate(out, 0);
    g.scale(-1, 1);
  }
  g.drawImage(src, left, top, side, side, 0, 0, out, out);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
  if (!b) throw new Error('The picture could not be saved.');
  return b;
}

/** What to do now, for each place the face can be. "blind" is a browser where the finder could not start. */
const GUIDE: Record<Fit | 'blind', string> = {
  none: 'Put your face inside the line. The picture takes itself.', far: 'Come a little closer', near: 'Move back a little', side: 'Move your face to the middle', good: 'Very good, stay still',
  blind: 'Look at the camera, then press the button',
};
const LOOK_MS = 170;
/** Looks in a row before the count starts, and before it stops because the face has gone. */
const SETTLED = 3;
const LOST = 4;

/**
 * Takes the patient's picture with this device's own camera. It watches for a face, says how to stand, and once the
 * face is in place counts 3-2-1 and takes it by itself; the button is there for when that does not work. Without a
 * camera or permission it offers the system photo picker instead. `value` is the kept picture.
 */
export function CameraShot({ value, onShot }: { value: Blob | null; onShot: (b: Blob | null) => void }) {
  useLang();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'starting' | 'ready' | 'none'>('starting');
  const [why, setWhy] = useState('');
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [many, setMany] = useState(false);
  const [fit, setFit] = useState<Fit | 'blind'>('none');
  /** Nothing was taken for a while: the button steps forward. */
  const [slow, setSlow] = useState(false);
  const face = useRef<FaceBox | null>(null);
  /** Who started the count. Only one that started by itself stops when the face goes. */
  const by = useRef<'face' | 'hand' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!value) return setPreview(null);
    const u = URL.createObjectURL(value);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [value]);

  const has = !!value;
  useEffect(() => {
    if (has) return;
    let off = false;
    setState('starting');
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
        const m = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } } });
        if (off) return m.getTracks().forEach((t) => t.stop());
        stream.current = m;
        if (video.current) {
          video.current.srcObject = m;
          await video.current.play().catch(() => undefined);
        }
        setMany((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length > 1);
        if (!off) setState('ready');
      } catch (e) {
        if (off) return;
        setWhy((e as DOMException).name === 'NotAllowedError' ? say('Camera access is blocked. Allow it in the browser settings, or add a photo instead.') : say('No camera was found here. You can add a photo instead.'));
        setState('none');
      }
    })();
    return () => {
      off = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [facing, has]);

  const shoot = useCallback(async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 260);
    haptic('success');
    onShot(await square(v, v.videoWidth, v.videoHeight, facing === 'user', face.current));
  }, [facing, onShot]);

  useEffect(() => {
    if (!count) return;
    const t = setTimeout(() => {
      if (count === 1) void shoot();
      setCount(count - 1);
    }, 800);
    return () => clearTimeout(t);
  }, [count, shoot]);

  const watching = !has && state === 'ready';
  useEffect(() => {
    if (!watching) return;
    let off = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    face.current = null;
    setFit('none');
    setSlow(false);
    const late = setTimeout(() => setSlow(true), 9_000);
    // A breath first, so "Take it again" does not fire while the hand is still on the button.
    const opened = Date.now() + 1_200;
    faceFinder().then((find) => {
      if (off) return;
      let good = 0;
      let bad = 0;
      timer = setInterval(() => {
        if (!video.current) return;
        const f = find(video.current);
        const now = fitOf(f);
        if (f) face.current = f;
        if (now === 'good') { good++; bad = 0; } else { bad++; good = 0; }
        if (bad >= LOST) {
          face.current = f;
          if (by.current === 'face') { by.current = null; setCount(0); }
        }
        // One missed look is a blink, not a move.
        if (now === 'good' || bad >= 2) setFit(now);
        if (good >= SETTLED && !by.current && Date.now() > opened) {
          by.current = 'face';
          setCount(3);
        }
      }, LOOK_MS);
    }).catch(() => { if (!off) { setFit('blind'); setSlow(true); } });
    return () => {
      off = true;
      by.current = null;
      clearTimeout(late);
      clearInterval(timer);
      setCount(0);
    };
  }, [watching, facing]);

  async function picked(f: File | undefined) {
    if (picker.current) picker.current.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      onShot(await square(bmp, bmp.width, bmp.height, false));
      bmp.close();
    } catch {
      setWhy(say('That photo could not be opened. Try another one.'));
    }
  }

  return (
    <div className="cam">
      {watching ? <p className="cam-say" role="status" data-fit={fit}><T>{by.current === 'face' && count ? GUIDE.good : GUIDE[fit]}</T></p> : null}
      <div className={`cam-view${facing === 'user' ? ' mirror' : ''}`} data-state={value ? 'taken' : state} data-fit={watching ? fit : undefined}>
        {preview
          // eslint-disable-next-line @next/next/no-img-element -- local preview
          ? <img src={preview} alt={say('The picture just taken')} />
          : state === 'none'
            ? <p><T>{why}</T></p>
            : <video ref={video} playsInline muted aria-label={say('Camera view')} />}
        {!value && state === 'ready' ? <span className="cam-guide" aria-hidden="true" /> : null}
        {!value && state === 'starting' ? <p><T>Opening the camera…</T></p> : null}
        {count ? <b className="cam-count" key={count} aria-hidden="true">{num(count)}</b> : null}
        {flash ? <span className="cam-flash" aria-hidden="true" /> : null}
      </div>
      <input ref={picker} type="file" hidden accept="image/*" capture="user" onChange={(e) => void picked(e.target.files?.[0])} />
      <div className="cam-actions">
        {value ? (
          <button type="button" className="btn" onClick={() => onShot(null)}><T line>Take it again</T></button>
        ) : state === 'none' ? (
          <button type="button" className="btn primary" onClick={() => picker.current?.click()}><T line>Add a photo</T></button>
        ) : (
          <>
            <button type="button" className={`btn small ${slow ? 'primary' : 'ghost'}`} disabled={state !== 'ready' || count > 0} onClick={() => { by.current = 'hand'; setCount(3); }}><T line>Take the picture</T></button>
            {many ? <button type="button" className="btn small ghost cam-flip" disabled={count > 0} onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}><T line>Switch camera</T></button> : null}
          </>
        )}
      </div>
    </div>
  );
}
