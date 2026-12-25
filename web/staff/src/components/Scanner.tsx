'use client';

import { confirmAction, detectPaper, enhance, haptic, Icon, invalidate, loadPhoto, makePdf, type Quad, type ScanMode, Segmented, Sheet, toast, toJpeg, warp } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { message } from '@/lib/app';
import { EMPTY_ITEM, EMPTY_RX, useVisitDraft } from '@/lib/draft';
import type { Rx, RxItem } from '@/lib/types';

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

interface Reading { engine: 'claude' | 'local'; text: string; prescription: Rx }

const MAX_PAGES = 10;
/** Pages sent to be read. Longer scans are still saved whole; nobody writes a five-page prescription. */
const READ_PAGES = 4;
let seq = 0;

/**
 * Photograph a handwritten prescription (or a report), and it comes out like a scan: the paper is found and
 * straightened, shadows are lifted, and every page goes into one PDF the patient can open on any phone. With `read`,
 * the pages are then read and the doctor is asked "is this right?" before anything reaches the typed prescription.
 */
export function ScanSheet({ open, bookingId, read = false, onClose }: { open: boolean; bookingId: string; read?: boolean; onClose: () => void }) {
  const [pages, setPages] = useState<Page[]>([]);
  const [at, setAt] = useState(0);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<Reading | 'busy' | 'failed' | null>(null);
  const shots = useRef<Blob[]>([]);
  /** Which opening of the sheet a reading belongs to, so a late answer never lands on the next scan. */
  const run = useRef(0);

  useEffect(() => {
    run.current += 1;
    if (!open) {
      setReading(null);
      shots.current = [];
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

  async function readPages() {
    const mine = run.current;
    setReading('busy');
    try {
      const path = `/doctor/bookings/${bookingId}`;
      const keys = await Promise.all(shots.current.map(async (blob) => {
        const { key, url } = await api.post<{ key: string; url: string }>(`${path}/rx-photos/upload-url`, { contentType: 'image/jpeg' });
        const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: blob });
        if (!put.ok) throw new Error('The upload failed. Please try again.');
        return key;
      }));
      const r = await api.post<Reading>(`${path}/rx-read`, { keys });
      if (mine === run.current) setReading(r);
    } catch {
      if (mine === run.current) setReading('failed');
    }
  }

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
      await api.post(path, { key, contentType: 'application/pdf', name: `Scanned prescription, ${done.length} page${done.length === 1 ? '' : 's'}` });
      invalidate(path);
      haptic('success');
      toast(read ? 'Saved as a PDF' : 'Saved as a PDF. The patient can see it');
      if (!read) return onClose();
      shots.current = jpegs.slice(0, READ_PAGES).map((j) => (j instanceof Blob ? j : j.blob));
      void readPages();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(null);
    }
  }

  if (reading) {
    return (
      <Sheet open={open} onClose={onClose} title={reading === 'busy' ? 'Reading your handwriting' : reading === 'failed' ? 'Could not read it' : 'Is this right?'}>
        {typeof reading === 'string' ? (
          <div className="stack rx-reading">
            {pages[0]?.view ? (
              <span className={`rx-reading-page${reading === 'busy' ? ' busy' : ''}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
                <img src={pages[0].view} alt="Your scanned prescription" />
              </span>
            ) : null}
            <p role="status">{reading === 'busy' ? 'The PDF is saved. Typing it out for you to check…' : 'The PDF is saved with the visit, so the patient still gets it. You can try reading it again or type it yourself.'}</p>
            <div className="actions">
              <button type="button" className="btn" onClick={onClose}>Write it myself</button>
              {reading === 'failed' ? <button type="button" className="btn primary" onClick={() => void readPages()}>Read it again</button> : null}
            </div>
          </div>
        ) : (
          <ReadReview bookingId={bookingId} reading={reading} pages={pages.map((p) => p.view).filter((v): v is string => !!v)} onAgain={() => void readPages()} onClose={onClose} />
        )}
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={read ? 'Photograph your prescription' : 'Scan prescription'}>
      <div className="stack" style={{ gap: 14 }}>
        <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void add(e.target.files)} />
        {!pages.length ? (
          <div className="empty" style={{ padding: '32px 20px' }}>
            <span className="empty-icon" aria-hidden="true"><Icon name="doc" size={26} /></span>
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
                {busy ?? (read ? 'Save & read it' : `Save PDF, ${pages.length} page${pages.length === 1 ? '' : 's'}`)}
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The page beside what was read from it. Nothing is prescribed until the doctor has corrected it and says yes. */
function ReadReview({ bookingId, reading, pages, onAgain, onClose }: { bookingId: string; reading: Reading; pages: string[]; onAgain: () => void; onClose: () => void }) {
  const draft = useVisitDraft(bookingId);
  const [rx, setRx] = useState<Rx>(() => ({ ...EMPTY_RX, ...reading.prescription }));
  const items = rx.items;
  const setItem = (n: number, patch: Partial<RxItem>) => setRx((r) => ({ ...r, items: r.items.map((it, i) => (i === n ? { ...it, ...patch } : it)) }));
  const unsure = (v: string) => v.includes('[?]') || v.includes('?');
  const doubts = [rx.diagnosis, rx.advice, ...items.flatMap((i) => [i.medicine, i.dose, i.frequency, i.instructions])].filter(unsure).length;
  const nothing = !items.length && !rx.diagnosis && !rx.advice;

  async function use() {
    const cur = draft.rx;
    const typed = cur.diagnosis.trim() || cur.advice.trim() || cur.items.some((i) => i.medicine.trim());
    if (typed && !(await confirmAction({ title: 'Replace what you typed?', message: 'This visit already has a typed prescription. It will be replaced with this one.', confirm: 'Replace' }))) return;
    const kept = items.filter((i) => i.medicine.trim());
    draft.setRx({ ...rx, items: kept.length ? kept : [{ ...EMPTY_ITEM }] });
    haptic('success');
    toast('Added to the prescription. Check it once more, then send');
    onClose();
  }

  const mark = (v: string) => `input${unsure(v) ? ' unsure' : ''}`;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="rx-review">
        <div className="rx-review-pages">
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
          {pages.map((src, i) => <img key={src.length + i} src={src} alt={`Page ${i + 1}`} />)}
        </div>
        <div className="stack" style={{ gap: 10 }}>
          {nothing ? <p className="notice">No medicines could be made out. Type them below, or write it yourself.</p>
            : doubts ? <p className="notice bad">{doubts === 1 ? 'One field has' : `${doubts} fields have`} a word that could not be read, marked [?]. Compare with your page.</p>
              : <p className="muted small" style={{ margin: 0 }}>Compare each line with your page and correct anything wrong.</p>}
          <label className="field">
            <span>Diagnosis</span>
            <input className={mark(rx.diagnosis)} maxLength={300} value={rx.diagnosis} onChange={(e) => setRx({ ...rx, diagnosis: e.target.value })} />
          </label>
          {items.map((it, n) => (
            <div key={n} className="rx-read-item">
              <input className={mark(it.medicine)} aria-label={`Medicine ${n + 1}`} placeholder="Medicine" maxLength={160} value={it.medicine} onChange={(e) => setItem(n, { medicine: e.target.value, medicineId: undefined })} />
              <button type="button" className="bare-btn muted" aria-label={`Remove medicine ${n + 1}`} onClick={() => setRx((r) => ({ ...r, items: r.items.filter((_, i) => i !== n) }))}><Icon name="trash" size={18} /></button>
              <input className={mark(it.dose)} aria-label="Dose" placeholder="Dose" maxLength={60} value={it.dose} onChange={(e) => setItem(n, { dose: e.target.value, medicineId: undefined })} />
              <input className={mark(it.frequency)} aria-label="How often" placeholder="1+0+1" maxLength={40} value={it.frequency} onChange={(e) => setItem(n, { frequency: e.target.value })} />
              <input className="input" aria-label="Days" placeholder="Days" inputMode="numeric" value={it.days || ''} onChange={(e) => setItem(n, { days: Math.min(365, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
              <input className={mark(it.instructions)} aria-label="Instructions" placeholder="After food" maxLength={200} value={it.instructions} onChange={(e) => setItem(n, { instructions: e.target.value })} />
            </div>
          ))}
          {items.length < 20 ? <button type="button" className="btn small ghost" onClick={() => setRx((r) => ({ ...r, items: [...r.items, { ...EMPTY_ITEM, frequency: '', days: 0, instructions: '' }] }))}>+ Add a medicine</button> : null}
          <label className="field">
            <span>Advice</span>
            <textarea className={mark(rx.advice)} rows={2} maxLength={1000} value={rx.advice} onChange={(e) => setRx({ ...rx, advice: e.target.value })} />
          </label>
          {reading.text.trim() ? (
            <details className="rx-preview">
              <summary className="muted small">All the text on the page</summary>
              <pre className="rx-read-text">{reading.text}</pre>
            </details>
          ) : null}
          {reading.engine === 'local' ? <p className="muted small" style={{ margin: 0 }}>Read by the basic reader, which copes with print but often misreads handwriting.</p> : null}
        </div>
      </div>
      <div className="actions sticky-actions">
        <button type="button" className="btn ghost" onClick={onAgain}>Read again</button>
        <button type="button" className="btn" onClick={onClose}>Write it myself</button>
        <button type="button" className="btn primary" disabled={!items.some((i) => i.medicine.trim()) && !rx.diagnosis.trim() && !rx.advice.trim()} onClick={() => void use()}>Yes, use this</button>
      </div>
    </div>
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
