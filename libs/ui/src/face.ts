/**
 * Finds a face in a camera picture, on the device itself: it says where a face is, never whose. A typed version of
 * picojs by Nenad Markus (MIT, https://github.com/nenadmarkus/picojs). Browsers have no face finder of their own that
 * works everywhere, and this one takes about 5 ms a look.
 */

/** The middle and the size of a face, brow to chin, each from 0 to 1 of the square that was looked at. */
export interface FaceBox { x: number; y: number; size: number }
/** Where the face sits: inside the outline, or what has to change first. */
export type Fit = 'none' | 'far' | 'near' | 'side' | 'good';

const N = 240;
/** Below this it is more likely a pattern on the wall than a person. */
const SURE = 10;

type Look = (row: number, col: number, size: number, px: Uint8Array) => number;

function unpack(bytes: Uint8Array): Look {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const depth = v.getInt32(8, true);
  const trees = v.getInt32(12, true);
  const leaves = 2 ** depth;
  const codes = new Int8Array(trees * leaves * 4);
  const preds = new Float32Array(trees * leaves);
  const least = new Float32Array(trees);
  let p = 16;
  for (let t = 0; t < trees; t++) {
    for (let i = 4; i < leaves * 4; i++) codes[t * leaves * 4 + i] = v.getInt8(p++);
    for (let i = 0; i < leaves; i++, p += 4) preds[t * leaves + i] = v.getFloat32(p, true);
    least[t] = v.getFloat32(p, true);
    p += 4;
  }
  return (row, col, s, px) => {
    const r = row * 256;
    const c = col * 256;
    let sum = 0;
    for (let t = 0; t < trees; t++) {
      const root = t * leaves * 4;
      let i = 1;
      for (let d = 0; d < depth; d++) {
        const k = root + 4 * i;
        const a = px[((r + codes[k]! * s) >> 8) * N + ((c + codes[k + 1]! * s) >> 8)]!;
        const b = px[((r + codes[k + 2]! * s) >> 8) * N + ((c + codes[k + 3]! * s) >> 8)]!;
        i = 2 * i + (a <= b ? 1 : 0);
      }
      sum += preds[t * leaves + i - leaves]!;
      if (sum <= least[t]!) return -1;
    }
    return sum - least[trees - 1]!;
  };
}

/** The clearest face in a grey N by N picture. Many overlapping hits are one face; their total is how sure it is. */
function find(look: Look, px: Uint8Array): FaceBox | null {
  const hits: [row: number, col: number, size: number, sure: number][] = [];
  for (let s = N * 0.15; s <= N * 0.96; s *= 1.1) {
    const step = Math.max(1, Math.floor(s * 0.1));
    const edge = Math.floor(s / 2 + 1);
    for (let r = edge; r <= N - edge; r += step) {
      for (let c = edge; c <= N - edge; c += step) {
        const q = look(r, c, s, px);
        if (q > 0) hits.push([r, c, s, q]);
      }
    }
  }
  hits.sort((a, b) => b[3] - a[3]);
  let best: FaceBox | null = null;
  let most = SURE;
  const used = new Set<number>();
  for (const [i, a] of hits.entries()) {
    if (used.has(i)) continue;
    let r = 0, c = 0, s = 0, q = 0, n = 0;
    for (let j = i; j < hits.length; j++) {
      const b = hits[j]!;
      const h = Math.max(0, Math.min(a[0] + a[2] / 2, b[0] + b[2] / 2) - Math.max(a[0] - a[2] / 2, b[0] - b[2] / 2));
      const w = Math.max(0, Math.min(a[1] + a[2] / 2, b[1] + b[2] / 2) - Math.max(a[1] - a[2] / 2, b[1] - b[2] / 2));
      if ((h * w) / (a[2] ** 2 + b[2] ** 2 - h * w) <= 0.2) continue;
      used.add(j);
      r += b[0]; c += b[1]; s += b[2]; q += b[3]; n++;
    }
    if (q > most) {
      most = q;
      best = { x: c / n / N, y: r / n / N, size: s / n / N };
    }
  }
  return best;
}

/** Room to spare on purpose: the picture is cut around the face afterwards, so nobody has to stand exactly right. */
export function fitOf(f: FaceBox | null): Fit {
  if (!f) return 'none';
  if (f.size < 0.22) return 'far';
  if (f.size > 0.64) return 'near';
  return Math.abs(f.x - 0.5) > 0.16 || Math.abs(f.y - 0.5) > 0.18 ? 'side' : 'good';
}

/** Gets the finder ready. Each call then looks at the middle square of a video, the part shown on screen. */
export async function faceFinder(): Promise<(v: HTMLVideoElement) => FaceBox | null> {
  const { MODEL } = await import('./face-model.js');
  const look = unpack(Uint8Array.from(atob(MODEL), (ch) => ch.charCodeAt(0)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no canvas');
  const px = new Uint8Array(N * N);
  return (v) => {
    const side = Math.min(v.videoWidth, v.videoHeight);
    if (!side) return null;
    g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, N, N);
    const { data } = g.getImageData(0, 0, N, N);
    for (let i = 0; i < px.length; i++) px[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
    return find(look, px);
  };
}
