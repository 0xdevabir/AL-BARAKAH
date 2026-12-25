'use client';

import { Sheet, toast } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';

/** Everything is measured in frame widths, so the crop is the same on every screen. The frame is 1 wide, 4/3 tall. */
const TALL = 4 / 3;
const OUT_W = 900;
/** Fewer source pixels than this across the crop looks blurry on a profile page. */
const MIN_PX = 240;

interface View { x: number; y: number; z: number }
interface Source { url: string; img: HTMLImageElement; w: number; h: number; maxZ: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The photo's shown size when it covers the frame at zoom 1. */
const cover = (s: Source) => {
  const k = Math.max(1 / s.w, TALL / s.h);
  return { w: s.w * k, h: s.h * k };
};
const settle = (s: Source, v: View): View => {
  const c = cover(s);
  const z = clamp(v.z, 1, s.maxZ);
  return { z, x: clamp(v.x, 1 - c.w * z, 0), y: clamp(v.y, TALL - c.h * z, 0) };
};
/** Zoom while the point under the fingers stays where it is. */
const zoomAt = (v: View, z: number, fx: number, fy: number): View => ({ z, x: fx - ((fx - v.x) * z) / v.z, y: fy - ((fy - v.y) * z) / v.z });
/** Faces sit in the upper part of a portrait, so start near the top. */
const start = (s: Source): View => {
  const c = cover(s);
  return { z: 1, x: (1 - c.w) / 2, y: (TALL - c.h) * 0.2 };
};

async function open(file: File): Promise<Source> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('This photo can’t be opened here. Choose a JPG or PNG.');
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // Crop width in source pixels at zoom 1.
  const px = Math.min(w, h / TALL);
  if (px < MIN_PX) {
    URL.revokeObjectURL(url);
    throw new Error('This photo is too small. Choose one at least 240 by 320 pixels.');
  }
  return { url, img, w, h, maxZ: clamp(px / MIN_PX, 1, 4) };
}

async function cut(s: Source, v: View): Promise<Blob> {
  const c = cover(s);
  const k = s.w / (c.w * v.z); // source pixels per frame width
  const c2d = document.createElement('canvas');
  c2d.width = Math.round(Math.min(OUT_W, k));
  c2d.height = Math.round(c2d.width * TALL);
  const g = c2d.getContext('2d')!;
  g.fillStyle = '#fff'; // a see-through PNG would turn black as a JPEG
  g.fillRect(0, 0, c2d.width, c2d.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(s.img, -v.x * k, -v.y * k, k, k * TALL, 0, 0, c2d.width, c2d.height);
  const out = await new Promise<Blob | null>((r) => c2d.toBlob(r, 'image/jpeg', 0.86));
  if (!out) throw new Error('The photo could not be prepared. Please try again.');
  return out;
}

/** Position a photo in the tall frame patients see, then hand back a small JPEG of exactly that part. */
export function PhotoCropper({ file, onDone, onClose }: { file: File | null; onDone: (photo: Blob) => Promise<void>; onClose: () => void }) {
  const [src, setSrc] = useState<Source | null>(null);
  const [v, setV] = useState<View>({ x: 0, y: 0, z: 1 });
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    if (!file) return;
    let gone = false;
    let url = '';
    open(file).then(
      (s) => {
        url = s.url;
        if (gone) return URL.revokeObjectURL(url);
        setSrc(s);
        setV(start(s));
      },
      (e: Error) => { if (!gone) { toast(e.message, 'bad'); onClose(); } },
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
      setSrc(null);
      setHeld(false);
      fingers.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one photo, one opening
  }, [file]);

  // React's wheel listener is passive, so the page behind would scroll while zooming.
  useEffect(() => {
    const el = frame.current;
    if (!el || !src) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = point(e);
      setV((p) => settle(src, zoomAt(p, clamp(p.z * Math.exp(-e.deltaY * 0.002), 1, src.maxZ), at.x, at.y)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [src]);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width };
  };

  function down(e: React.PointerEvent) {
    if (!src || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, point(e));
    setHeld(true);
  }
  function move(e: React.PointerEvent) {
    const was = fingers.current.get(e.pointerId);
    if (!was || !src) return;
    const now = point(e);
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    setV((p) => {
      if (!other) {
        // Past the photo's edge it follows at a third of the speed, then springs back on release.
        const inside = settle(src, p);
        const slow = (at: number, edge: number) => (Math.abs(at - edge) > 0.001 ? 0.33 : 1);
        return { ...p, x: p.x + (now.x - was.x) * slow(p.x, inside.x), y: p.y + (now.y - was.y) * slow(p.y, inside.y) };
      }
      const gap = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(0.02, Math.hypot(was.x - other.x, was.y - other.y));
      const mid = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
      const z = zoomAt(p, clamp(p.z * gap, 0.85, src.maxZ * 1.15), mid.x, mid.y);
      return { ...z, x: z.x + (now.x - was.x) / 2, y: z.y + (now.y - was.y) / 2 };
    });
  }
  function up(e: React.PointerEvent) {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size || !src) return;
    setHeld(false);
    setV((p) => settle(src, p));
  }
  function key(e: React.KeyboardEvent) {
    if (!src || busy) return;
    const by = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }[e.key];
    if (!by) return;
    e.preventDefault();
    setV((p) => settle(src, { ...p, x: p.x + by[0]!, y: p.y + by[1]! }));
  }

  async function use() {
    if (!src) return;
    setBusy(true);
    try {
      await onDone(await cut(src, settle(src, v)));
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'The photo could not be saved. Please try again.', 'bad');
    } finally {
      setBusy(false);
    }
  }

  const size = src ? cover(src) : null;
  /** The same photo at the same place, `up` frame-widths higher: the round picture cuts a little off the top. */
  const layer = (up: number) => (src && size ? (
    <img src={src.url} alt="" draggable={false} style={{ width: `${size.w * 100}cqw`, height: `${size.h * 100}cqw`, transform: `translate(${v.x * 100}cqw, ${(v.y - up) * 100}cqw) scale(${v.z})` }} />
  ) : null);

  return (
    <Sheet open={!!file} onClose={() => { if (!busy) onClose(); }} title="Position the photo" dismissible={false}>
      <div className={`crop${held ? ' held' : ''}${src ? ' ready' : ''}`}>
        <div
          ref={frame} className="crop-frame" tabIndex={0} role="group" aria-label="Photo. Drag or use the arrow keys to move it."
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        >
          {layer(0)}
          <span className="crop-grid" aria-hidden="true" />
        </div>
        <div className="crop-zoom">
          <span className="crop-round" aria-hidden="true">{layer((TALL - 1) * 0.15)}</span>
          <label>
            <span>Zoom</span>
            <input
              type="range" min={1} max={src?.maxZ ?? 1} step={0.01} value={clamp(v.z, 1, src?.maxZ ?? 1)} disabled={!src || busy || src.maxZ <= 1.02}
              onChange={(e) => { const z = Number(e.target.value); if (src) setV((p) => settle(src, zoomAt(p, z, 0.5, TALL * 0.4))); }}
            />
          </label>
        </div>
        <p className="muted small crop-tip">Keep the whole face in the frame, with a little space above the head. The small circle is how it looks in lists.</p>
        <div className="crop-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={!src || busy} onClick={() => void use()}>{busy ? 'Saving…' : 'Use this photo'}</button>
        </div>
      </div>
    </Sheet>
  );
}
