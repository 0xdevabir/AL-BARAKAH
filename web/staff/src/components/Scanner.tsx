'use client';

import { detectPaper, enhance, haptic, invalidate, loadPhoto, makePdf, type Quad, type ScanMode, Segmented, Sheet, toast, toJpeg, warp } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { message } from '@/lib/app';

interface Page {
  key: number;
  src: HTMLCanvasElement;
  quad: Quad;
  mode: ScanMode;
  /** The straightened, cleaned page, made when the doctor previews or saves. */
  out?: HTMLCanvasElement;
  thumb?: string;
  view?: string;
}

const MAX_PAGES = 10;
let seq = 0;

/**
 * Photograph a handwritten prescription (or a report), and it comes out like a scan: the paper is found and
 * straightened, shadows are lifted, and every page goes into one PDF the patient can open on any phone.
 */
export function ScanSheet({ open, bookingId, onClose }: { open: boolean; bookingId: string; onClose: () => void }) {
  const [pages, setPages] = useState<Page[]>([]);
  const [at, setAt] = useState(0);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setPages([]);
      setAt(0);
      setPreview(false);
    }
  }, [open]);

  const page = pages[at];

  async function add(files: FileList | null) {
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith('image/')).slice(0, MAX_PAGES - pages.length);
    if (input.current) input.current.value = '';
    if (!list.length) return;
    setBusy('Finding the page…');
    try {
      const added: Page[] = [];
      for (const f of list) {
        const src = await loadPhoto(f);
        added.push({ key: ++seq, src, quad: detectPaper(src), mode: 'document' });
      }
      setPages((p) => [...p, ...added]);
      setAt(pages.length);
      setPreview(true);
      haptic('light');
    } catch {
      toast('That photo could not be opened. Try another.', 'bad');
    } finally {
      setBusy(null);
    }
  }

  function update(i: number, patch: Partial<Page>) {
    setPages((ps) => ps.map((p, n) => (n === i ? { ...p, ...patch, ...(patch.quad || patch.mode ? { out: undefined, thumb: undefined, view: undefined } : {}) } : p)));
  }

  /** Straightens and cleans a page once; edits to its corners or filter make it again. */
  function processed(p: Page): Page {
    if (p.out) return p;
    const out = enhance(warp(p.src, p.quad), p.mode);
    const shot = (w: number, q: number) => {
      const t = document.createElement('canvas');
      t.width = Math.min(w, out.width);
      t.height = Math.round(out.height * (t.width / out.width));
      t.getContext('2d')!.drawImage(out, 0, 0, t.width, t.height);
      return t.toDataURL('image/jpeg', q);
    };
    return { ...p, out, thumb: shot(160, 0.7), view: shot(1000, 0.82) };
  }

  // Scan pages in the background, the one on screen first, so previews and thumbnails are ready when looked at.
  useEffect(() => {
    const next = page && !page.out ? at : pages.findIndex((p) => !p.out);
    if (next < 0) return;
    const t = setTimeout(() => setPages((ps) => ps.map((p, n) => (n === next ? processed(p) : p))), 60);
    return () => clearTimeout(t);
  }, [pages, page, at]);

  async function save() {
    if (!pages.length) return;
    setBusy('Making the PDF…');
    try {
      const done = pages.map(processed);
      setPages(done);
      const jpegs = await Promise.all(done.map((p) => toJpeg(p.out!)));
      const pdf = makePdf(jpegs, 'Prescription');
      if (pdf.size > 10 * 1024 * 1024) throw new Error('The PDF is over 10 MB. Remove a page or two.');
      setBusy('Uploading…');
      const path = `/doctor/bookings/${bookingId}/rx-photos`;
      const { key, url } = await api.post<{ key: string; url: string }>(`${path}/upload-url`, { contentType: 'application/pdf' });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf });
      if (!put.ok) throw new Error('The upload failed. Please try again.');
      await api.post(path, { key, contentType: 'application/pdf', name: `Scanned prescription · ${done.length} page${done.length === 1 ? '' : 's'}` });
      invalidate(path);
      haptic('success');
      toast('Scanned prescription saved — the patient can see it');
      onClose();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Scan prescription">
      <div className="stack" style={{ gap: 14 }}>
        <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void add(e.target.files)} />
        {!pages.length ? (
          <div className="empty" style={{ padding: '32px 20px' }}>
            <span className="empty-icon" aria-hidden="true">📄</span>
            <strong className="empty-title">Photograph each page</strong>
            <p>Lay the paper on a dark surface, fill the frame and keep it flat. The page is found, straightened and cleaned up for you.</p>
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => input.current?.click()}>{busy ?? 'Take or choose photos'}</button>
          </div>
        ) : (
          <>
            {page ? (
              <>
                <Segmented
                  label="View"
                  value={preview ? 'result' : 'corners'}
                  onChange={(v) => setPreview(v === 'result')}
                  options={[{ value: 'corners', label: 'Adjust corners' }, { value: 'result', label: 'Scanned page' }]}
                />
                {preview ? (
                  <div className="scan-stage" style={{ background: 'var(--surface)', display: 'grid', placeItems: 'center', minHeight: 220 }}>
                    {page.view ? (
                      // eslint-disable-next-line @next/next/no-img-element -- local data URL
                      <img src={page.view} alt={`Page ${at + 1}, scanned`} style={{ maxWidth: '100%', maxHeight: '52dvh', boxShadow: '0 8px 24px rgb(0 0 0 / 0.2)' }} />
                    ) : <span className="spin" aria-label="Working" />}
                  </div>
                ) : (
                  <CornerEditor page={page} onChange={(quad) => update(at, { quad })} />
                )}
                <Segmented
                  label="Filter"
                  value={page.mode}
                  onChange={(mode) => update(at, { mode })}
                  options={[{ value: 'document', label: 'Document' }, { value: 'gray', label: 'Grayscale' }, { value: 'color', label: 'Colour' }]}
                />
              </>
            ) : null}
            <div className="scan-thumbs" aria-label="Pages">
              {pages.map((p, i) => (
                <button key={p.key} type="button" className="scan-thumb" aria-current={i === at} aria-label={`Page ${i + 1}`} onClick={() => setAt(i)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
                  {p.thumb ? <img src={p.thumb} alt="" /> : <span className="skel" style={{ width: '100%', height: '100%' }} />}
                  <b>{i + 1}</b>
                </button>
              ))}
              {pages.length < MAX_PAGES ? <button type="button" className="scan-add" aria-label="Add a page" disabled={!!busy} onClick={() => input.current?.click()}>+</button> : null}
            </div>
            <div className="row between wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn small ghost danger"
                disabled={!!busy}
                onClick={() => {
                  setPages((ps) => ps.filter((_, n) => n !== at));
                  setAt((a) => Math.max(0, a - 1));
                }}
              >
                Remove page {at + 1}
              </button>
              <button type="button" className="btn primary" disabled={!!busy} onClick={() => void save()}>
                {busy ?? `Save PDF · ${pages.length} page${pages.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The photo with the found page outlined; drag a corner to fix it. */
function CornerEditor({ page, onChange }: { page: Page; onChange: (q: Quad) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState<Quad>(page.quad);
  const W = page.src.width;
  const H = page.src.height;
  useEffect(() => setQ(page.quad), [page.quad, page.key]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const k = Math.min(1, 1100 / Math.max(W, H));
    c.width = Math.round(W * k);
    c.height = Math.round(H * k);
    c.getContext('2d')!.drawImage(page.src, 0, 0, c.width, c.height);
  }, [page.src, W, H]);

  function drag(i: number) {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      let latest = q;
      const move = (ev: PointerEvent) => {
        const r = stage.current!.getBoundingClientRect();
        const x = Math.max(0, Math.min(W, ((ev.clientX - r.left) / r.width) * W));
        const y = Math.max(0, Math.min(H, ((ev.clientY - r.top) / r.height) * H));
        latest = latest.map((p, n) => (n === i ? { x, y } : p)) as Quad;
        setQ(latest);
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        onChange(latest);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    };
  }

  return (
    <div className="scan-stage" ref={stage} style={{ maxHeight: '56dvh', aspectRatio: `${W} / ${H}`, marginInline: 'auto', width: `min(100%, calc(56dvh * ${W / H}))` }}>
      <canvas ref={canvas} aria-label="Photo of the page" />
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <polygon points={q.map((p) => `${p.x},${p.y}`).join(' ')} />
      </svg>
      {q.map((p, i) => (
        <span
          key={i}
          className="scan-handle"
          role="slider"
          aria-label={['Top-left corner', 'Top-right corner', 'Bottom-right corner', 'Bottom-left corner'][i]}
          aria-valuetext={`${Math.round((p.x / W) * 100)}%, ${Math.round((p.y / H) * 100)}%`}
          tabIndex={0}
          style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
          onPointerDown={drag(i)}
          onKeyDown={(e) => {
            const step = Math.max(W, H) / 100;
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
            if (!d) return;
            e.preventDefault();
            const next = q.map((pt, n) => (n === i ? { x: Math.max(0, Math.min(W, pt.x + d[0]!)), y: Math.max(0, Math.min(H, pt.y + d[1]!)) } : pt)) as Quad;
            setQ(next);
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}
