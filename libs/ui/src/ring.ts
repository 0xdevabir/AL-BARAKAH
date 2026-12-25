/** Tones made on the spot, so no audio file has to ship. */
function context() {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctx();
}

function tone(ctx: AudioContext, freq: number, at: number, length: number, volume: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = freq;
  o.type = 'sine';
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + 0.02);
  g.gain.setValueAtTime(volume, at + length - 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  o.connect(g).connect(ctx.destination);
  o.start(at);
  o.stop(at + length + 0.05);
}

/** A short two-tone chime. */
export function chime() {
  try {
    const ctx = context();
    [659.25, 880].forEach((f, i) => tone(ctx, f, ctx.currentTime + i * 0.18, 0.5, 0.18));
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* no audio */
  }
}

/** Rings until the returned function is called: `in` for a call coming in, `out` for the soft tone while waiting. */
export function startRing(kind: 'in' | 'out'): () => void {
  let ctx: AudioContext | null = null;
  const ring = () => {
    try {
      ctx ??= context();
      const t = ctx.currentTime + 0.02;
      if (kind === 'out') tone(ctx, 425, t, 1, 0.05);
      else {
        [784, 988, 1175, 988].forEach((f, i) => tone(ctx!, f, t + i * 0.17, 0.24, 0.22));
        navigator.vibrate?.([300, 150, 300]);
      }
    } catch {
      /* no audio */
    }
  };
  ring();
  const timer = setInterval(ring, kind === 'out' ? 3500 : 1900);
  return () => {
    clearInterval(timer);
    if (kind === 'in') navigator.vibrate?.(0);
    void ctx?.close().catch(() => undefined);
  };
}
