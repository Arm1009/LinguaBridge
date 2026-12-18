/** Tiny synthesized ringtone (no audio asset needed). */
export function startRingtone(kind: 'incoming' | 'outgoing'): () => void {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }
  const c = ctx;
  const gain = c.createGain();
  gain.gain.value = kind === 'incoming' ? 0.12 : 0.05;
  gain.connect(c.destination);
  const tones = kind === 'incoming' ? [659.25, 783.99] : [440, 480];
  let stopped = false;

  const ring = () => {
    if (stopped) return;
    const t = c.currentTime;
    for (const [i, f] of tones.entries()) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const start = kind === 'incoming' ? t + i * 0.18 : t;
      const dur = kind === 'incoming' ? 0.35 : 1.2;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(1, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);
      o.connect(g).connect(gain);
      o.start(start);
      o.stop(start + dur + 0.05);
    }
  };
  ring();
  const timer = setInterval(ring, kind === 'incoming' ? 1500 : 3000);
  return () => {
    stopped = true;
    clearInterval(timer);
    void c.close().catch(() => {});
  };
}
