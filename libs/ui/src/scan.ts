/**
 * A document scanner in the browser: find the paper in a photo, straighten it, and clean it up so handwriting
 * reads like a photocopy. Everything runs on a canvas on the doctor's device; nothing leaves it until upload.
 */
import type { JpegPage } from './pdf.js';

export type Pt = { x: number; y: number };
/** Top-left, top-right, bottom-right, bottom-left, in the image's own pixels. */
export type Quad = [Pt, Pt, Pt, Pt];
export type ScanMode = 'document' | 'gray' | 'color';

const MAX_SIDE = 2200;

/** Decodes a photo at a size that keeps handwriting sharp without stalling a phone. EXIF rotation is applied. */
export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

/**
 * Finds the sheet of paper: the largest bright region (paper is lighter than a desk), and its four extreme
 * corners. Falls back to a small inset of the whole photo when nothing paper-like stands out.
 */
export function detectPaper(src: HTMLCanvasElement): Quad {
  const W = src.width;
  const H = src.height;
  const s = Math.min(1, 360 / Math.max(W, H));
  const w = Math.max(8, Math.round(W * s));
  const h = Math.max(8, Math.round(H * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) {
    const r = px[i * 4]!, g = px[i * 4 + 1]!, b = px[i * 4 + 2]!;
    // Paper is bright and low in colour; penalise saturation so a wooden desk does not count as paper.
    const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b - 0.35 * (Math.max(r, g, b) - Math.min(r, g, b)));
    gray[i] = Math.max(0, Math.min(255, v));
    hist[gray[i]!]!++;
  }
  const t = otsu(hist, w * h);
  // Largest bright connected region, by flood fill.
  const label = new Int32Array(w * h).fill(-1);
  let best = -1;
  let bestSize = 0;
  const stack: number[] = [];
  let id = 0;
  for (let i = 0; i < w * h; i++) {
    if (label[i] !== -1 || gray[i]! <= t) continue;
    let size = 0;
    stack.push(i);
    label[i] = id;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w, y = (p - x) / w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) {
        if (q >= 0 && label[q] === -1 && gray[q]! > t) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = id;
    }
    id++;
  }
  const inset = (): Quad => {
    const m = Math.round(Math.min(W, H) * 0.04);
    return [{ x: m, y: m }, { x: W - m, y: m }, { x: W - m, y: H - m }, { x: m, y: H - m }];
  };
  if (best < 0 || bestSize < w * h * 0.15) return inset();
  let tl = { v: Infinity, x: 0, y: 0 }, br = { v: -Infinity, x: 0, y: 0 }, tr = { v: -Infinity, x: 0, y: 0 }, bl = { v: Infinity, x: 0, y: 0 };
  for (let i = 0; i < w * h; i++) {
    if (label[i] !== best) continue;
    const x = i % w, y = (i - x) / w;
    if (x + y < tl.v) tl = { v: x + y, x, y };
    if (x + y > br.v) br = { v: x + y, x, y };
    if (x - y > tr.v) tr = { v: x - y, x, y };
    if (x - y < bl.v) bl = { v: x - y, x, y };
  }
  const up = (p: { x: number; y: number }): Pt => ({ x: Math.min(W, Math.max(0, (p.x + 0.5) / s)), y: Math.min(H, Math.max(0, (p.y + 0.5) / s)) });
  const q: Quad = [up(tl), up(tr), up(br), up(bl)];
  // A sliver or a triangle is a misdetection; use the whole photo instead.
  return area(q) < W * H * 0.15 ? inset() : q;
}

/** Straightens the quad onto an upright page with the sheet's own proportions. */
export function warp(src: HTMLCanvasElement, q: Quad): HTMLCanvasElement {
  const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  let outW = Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])));
  let outH = Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])));
  const k = Math.min(1, MAX_SIDE / Math.max(outW, outH));
  outW = Math.max(16, Math.round(outW * k));
  outH = Math.max(16, Math.round(outH * k));
  const H = homography([{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }], q);
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  const sd = sctx.getImageData(0, 0, src.width, src.height).data;
  const sw = src.width, sh = src.height;
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(outW, outH);
  const od = img.data;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const den = H[6]! * x + H[7]! * y + 1;
      const fx = (H[0]! * x + H[1]! * y + H[2]!) / den;
      const fy = (H[3]! * x + H[4]! * y + H[5]!) / den;
      const x0 = Math.max(0, Math.min(sw - 2, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(sh - 2, Math.floor(fy)));
      const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * outW + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = sd[i00 + ch]! * (1 - ax) + sd[i10 + ch]! * ax;
        const bot = sd[i01 + ch]! * (1 - ax) + sd[i11 + ch]! * ax;
        od[o + ch] = top * (1 - ay) + bot * ay;
      }
      od[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/**
 * "Document": divides out the uneven lighting (shadows from the phone, a lamp) so the paper turns white and the ink
 * stays dark, like a photocopy. "Gray" keeps tones; "Color" only stretches the levels.
 */
export function enhance(page: HTMLCanvasElement, mode: ScanMode): HTMLCanvasElement {
  const w = page.width, h = page.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(page, 0, 0);
  if (mode === 'color') {
    ctx.filter = 'none';
    const d = ctx.getImageData(0, 0, w, h);
    levels(d.data, 0.01, 0.99, false);
    ctx.putImageData(d, 0, 0);
    return out;
  }
  // The lighting, estimated from a heavily blurred small copy.
  const bw = Math.max(4, Math.round(w / 16)), bh = Math.max(4, Math.round(h / 16));
  const bg = document.createElement('canvas');
  bg.width = bw;
  bg.height = bh;
  const bctx = bg.getContext('2d', { willReadFrequently: true })!;
  bctx.filter = 'blur(3px)';
  bctx.drawImage(page, 0, 0, bw, bh);
  const big = document.createElement('canvas');
  big.width = w;
  big.height = h;
  const gctx = big.getContext('2d', { willReadFrequently: true })!;
  gctx.imageSmoothingQuality = 'high';
  gctx.drawImage(bg, 0, 0, w, h);
  const light = gctx.getImageData(0, 0, w, h).data;
  const d = ctx.getImageData(0, 0, w, h);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = 0.299 * p[i]! + 0.587 * p[i + 1]! + 0.114 * p[i + 2]!;
    const l = Math.max(24, 0.299 * light[i]! + 0.587 * light[i + 1]! + 0.114 * light[i + 2]!);
    let n = Math.min(255, (v / l) * 255);
    if (mode === 'document') {
      // An S-curve: paper to white, ink to near-black, the strokes' edges kept smooth.
      const x = n / 255;
      n = 255 * (x < 0.55 ? Math.pow(x / 0.55, 1.6) * 0.42 : 0.42 + (1 - Math.pow((1 - x) / 0.45, 2.2)) * 0.58);
    }
    p[i] = p[i + 1] = p[i + 2] = Math.max(0, Math.min(255, n));
  }
  if (mode === 'gray') levels(p, 0.005, 0.995, true);
  ctx.putImageData(d, 0, 0);
  return out;
}

export async function toJpeg(c: HTMLCanvasElement, quality = 0.82): Promise<JpegPage & { blob: Blob }> {
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the page'))), 'image/jpeg', quality));
  return { blob, bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height };
}

// ---- maths -------------------------------------------------------------------------------------

function otsu(hist: Uint32Array, total: number) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]!;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i]!;
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      t = i;
    }
  }
  return t;
}

function levels(p: Uint8ClampedArray, lo: number, hi: number, gray: boolean) {
  const hist = new Uint32Array(256);
  const n = p.length / 4;
  for (let i = 0; i < p.length; i += 4) hist[Math.round(0.299 * p[i]! + 0.587 * p[i + 1]! + 0.114 * p[i + 2]!)]!++;
  let a = 0, b = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]!; if (acc >= n * lo) { a = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]!; if (acc >= n * (1 - hi)) { b = i; break; } }
  const span = Math.max(1, b - a);
  for (let i = 0; i < p.length; i += 4) {
    for (let ch = 0; ch < (gray ? 1 : 3); ch++) p[i + ch] = ((p[i + ch]! - a) * 255) / span;
    if (gray) p[i + 1] = p[i + 2] = p[i]!;
  }
}

function area(q: Quad) {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** The 3×3 projective map (h33 = 1) taking each `from` corner to its `to` corner. */
function homography(from: Pt[], to: Pt[]): number[] {
  const A: number[][] = [];
  const B: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }
  return solve(A, B);
}

/** Gaussian elimination with partial pivoting; 8×8 is tiny. */
function solve(A: number[][], B: number[]) {
  const n = B.length;
  const M = A.map((row, i) => [...row, B[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]! || 1e-12;
    for (let k = c; k <= n; k++) M[c]![k]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]!;
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row) => row[n]!);
}
