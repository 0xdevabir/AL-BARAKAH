'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from './api.js';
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

/** Square JPEG, 720 px: enough for the doctor to see a face or a rash, quick on mobile data. */
async function square(src: CanvasImageSource, w: number, h: number, mirror: boolean): Promise<Blob> {
  const side = Math.min(w, h);
  const out = Math.min(720, side);
  const c = document.createElement('canvas');
  c.width = c.height = out;
  const g = c.getContext('2d')!;
  if (mirror) {
    g.translate(out, 0);
    g.scale(-1, 1);
  }
  g.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
  if (!b) throw new Error('The picture could not be saved.');
  return b;
}

/**
 * Takes the patient's picture with this device's own camera: live view, 3-2-1, then keep or retake. Without a camera
 * or permission it offers the system photo picker instead. `value` is the kept picture.
 */
export function CameraShot({ value, onShot }: { value: Blob | null; onShot: (b: Blob | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'starting' | 'ready' | 'none'>('starting');
  const [why, setWhy] = useState('');
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [many, setMany] = useState(false);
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
        setWhy((e as DOMException).name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the browser settings, or add a photo instead.' : 'No camera was found here. You can add a photo instead.');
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
    onShot(await square(v, v.videoWidth, v.videoHeight, facing === 'user'));
  }, [facing, onShot]);

  useEffect(() => {
    if (!count) return;
    const t = setTimeout(() => {
      if (count === 1) void shoot();
      setCount(count - 1);
    }, 800);
    return () => clearTimeout(t);
  }, [count, shoot]);

  async function picked(f: File | undefined) {
    if (picker.current) picker.current.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      onShot(await square(bmp, bmp.width, bmp.height, false));
      bmp.close();
    } catch {
      setWhy('That photo could not be opened. Try another one.');
    }
  }

  return (
    <div className="cam">
      <div className={`cam-view${facing === 'user' ? ' mirror' : ''}`} data-state={value ? 'taken' : state}>
        {preview
          // eslint-disable-next-line @next/next/no-img-element -- local preview
          ? <img src={preview} alt="The picture just taken" />
          : state === 'none'
            ? <p>{why}</p>
            : <video ref={video} playsInline muted aria-label="Camera view" />}
        {!value && state === 'ready' ? <span className="cam-guide" aria-hidden="true" /> : null}
        {!value && state === 'starting' ? <p>Opening the camera…</p> : null}
        {count ? <b className="cam-count" key={count} role="status">{count}</b> : null}
        {flash ? <span className="cam-flash" aria-hidden="true" /> : null}
      </div>
      <input ref={picker} type="file" hidden accept="image/*" capture="user" onChange={(e) => void picked(e.target.files?.[0])} />
      <div className="cam-actions">
        {value ? (
          <button type="button" className="btn" onClick={() => onShot(null)}>Take it again</button>
        ) : state === 'none' ? (
          <button type="button" className="btn primary" onClick={() => picker.current?.click()}>Add a photo</button>
        ) : (
          <>
            <button type="button" className="cam-shutter" aria-label="Take the picture" disabled={state !== 'ready' || count > 0} onClick={() => setCount(3)}><i /></button>
            {many ? <button type="button" className="btn small ghost cam-flip" disabled={count > 0} onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}>Switch camera</button> : null}
          </>
        )}
      </div>
    </div>
  );
}
