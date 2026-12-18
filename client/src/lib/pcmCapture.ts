/**
 * An AudioContext created while handling a click/tap. Browsers (iOS Safari and
 * most mobile browsers especially) keep an AudioContext created outside a user
 * gesture suspended, so no microphone frames would ever reach the worklet.
 * The caller only starts capture when the callee accepts (a socket event, not a
 * gesture), so the context has to be created earlier, on the "Call" tap.
 */
let primed: AudioContext | null = null;

/** Call synchronously inside a click/tap handler, before any `await`. */
export function primeAudioContext() {
  try {
    if (!primed || primed.state === 'closed') primed = new AudioContext({ latencyHint: 'interactive' });
    void primed.resume().catch(() => {});
  } catch {
    primed = null;
  }
}

function takeContext(): AudioContext {
  const ctx = primed && primed.state !== 'closed' ? primed : new AudioContext({ latencyHint: 'interactive' });
  primed = null;
  return ctx;
}

/** If the context is still suspended, resume it on the next tap/click/key press. */
function resumeOnNextGesture(ctx: AudioContext) {
  const events = ['pointerdown', 'touchend', 'keydown'] as const;
  const handler = () => {
    void ctx.resume().catch(() => {});
    if (ctx.state !== 'suspended') events.forEach((e) => document.removeEventListener(e, handler, true));
  };
  events.forEach((e) => document.addEventListener(e, handler, true));
  ctx.addEventListener('statechange', () => {
    if (ctx.state !== 'suspended') events.forEach((e) => document.removeEventListener(e, handler, true));
  });
}

/** Streams 16 kHz PCM16 frames from a MediaStream's audio track. */
export class PcmCapture {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;

  constructor(private onFrame: (pcm: ArrayBuffer) => void) {}

  async start(stream: MediaStream) {
    await this.stop();
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error('No microphone track');
    const ctx = takeContext();
    await ctx.audioWorklet.addModule('/pcm-worklet.js');
    // Feed a dedicated stream so enabling/disabling the call track doesn't fight with us.
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const node = new AudioWorkletNode(ctx, 'pcm-downsampler', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => this.onFrame(e.data);
    // Must be pulled by the graph to process; route through a muted gain.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(node).connect(sink).connect(ctx.destination);
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    if (ctx.state === 'suspended') resumeOnNextGesture(ctx);
    this.ctx = ctx;
    this.node = node;
    this.source = source;
  }

  async stop() {
    this.source?.disconnect();
    this.node?.port.close();
    this.node?.disconnect();
    const ctx = this.ctx;
    this.ctx = this.node = this.source = null;
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => {});
  }
}
