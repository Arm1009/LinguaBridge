/**
 * RecognitionEngine (main thread): feeds downscaled camera frames to the recognition worker at a
 * limited rate, adapts the load to the device, watches lighting and the camera, and assembles
 * predictions into phrases.
 *
 * Backpressure: at most one frame is in flight; a slow device processes fewer frames instead of
 * queueing them (latency stays bounded).
 */
import { LoadGovernor, levelsFor, type LoadLevel } from '@shared/signbridge/governor';
import { PhraseAssembler, type FinalReason, type Phrase } from '@shared/signbridge/phrase';
import type { Features } from '@shared/protocol';
import type { RecognizerSummary, WorkerErrorCode, WorkerIn, WorkerOut } from './workerProtocol';

export type EngineState = 'loading' | 'running' | 'stopped' | 'unsupported' | 'error';
export type EngineWarning = 'low-light' | 'reduced-load' | 'overloaded' | 'camera-muted';
export type EngineErrorCode = WorkerErrorCode | 'camera-lost' | 'worker-crashed';

export interface EngineStatus {
  state: EngineState;
  errorCode?: EngineErrorCode;
  message?: string;
  recognizer?: RecognizerSummary;
  delegate?: 'GPU' | 'CPU';
  warnings: EngineWarning[];
  level?: LoadLevel;
}

export interface EngineCallbacks {
  onStatus(status: EngineStatus): void;
  onPartial(phrase: Phrase): void;
  onFinal(phrase: Phrase, reason: FinalReason): void;
}

export interface EngineOptions {
  track: MediaStreamTrack;
  signLanguage: string;
  config: Features['signBridge'];
}

const INIT_TIMEOUT_MS = 45_000;
const LIGHT_EVERY_N_FRAMES = 15;
const DARK_BELOW = 0.15;
const LIGHT_ABOVE = 0.22;
const DARK_WARN_AFTER_MS = 3000;
const MAX_FRAME_ERRORS = 10;

export class RecognitionEngine {
  private worker: Worker | null = null;
  private video: HTMLVideoElement | null = null;
  private governor: LoadGovernor;
  private assembler: PhraseAssembler;
  private status: EngineStatus = { state: 'loading', warnings: [] };
  private captureTimer: number | null = null;
  private tickTimer: number | null = null;
  private initTimer: number | null = null;
  private inFlight = false;
  private ready = false;
  private stopped = false;
  private muted = false;
  private lastSentAt = 0;
  private lastHandsAt = 0;
  private frameNo = 0;
  private frameErrors = 0;
  private darkSince: number | null = null;
  private cleanups: (() => void)[] = [];

  constructor(
    private opts: EngineOptions,
    private cb: EngineCallbacks,
  ) {
    this.governor = new LoadGovernor(levelsFor(opts.config.fps, 640));
    this.assembler = new PhraseAssembler({ onPartial: (p) => cb.onPartial(p), onFinal: (p, r) => cb.onFinal(p, r) });
  }

  async start(): Promise<void> {
    this.setStatus({ state: 'loading', warnings: [] });
    const { track } = this.opts;
    if (track.readyState === 'ended') return this.fail('camera-lost');

    const worker = new Worker(new URL('./landmarks.worker.ts', import.meta.url), { type: 'module', name: 'sign-recognition' });
    this.worker = worker;
    worker.onmessage = (e: MessageEvent<WorkerOut>) => this.onWorker(e.data);
    worker.onerror = (e) => {
      e.preventDefault();
      this.fail('worker-crashed', e.message);
    };
    this.post({ type: 'init', assetBase: this.opts.config.assetBase, signLanguage: this.opts.signLanguage, recognizer: this.opts.config.recognizer });
    this.initTimer = window.setTimeout(() => !this.ready && this.fail('init-failed', 'timed out loading the models'), INIT_TIMEOUT_MS);

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    this.video = video;
    void video.play().catch(() => {});

    const onEnded = () => this.fail('camera-lost');
    const onMute = () => {
      this.muted = true;
      this.warn('camera-muted', true);
    };
    const onUnmute = () => {
      this.muted = false;
      this.warn('camera-muted', false);
      this.schedule();
    };
    const onVisibility = () => !document.hidden && this.schedule();
    track.addEventListener('ended', onEnded);
    track.addEventListener('mute', onMute);
    track.addEventListener('unmute', onUnmute);
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => {
      track.removeEventListener('ended', onEnded);
      track.removeEventListener('mute', onMute);
      track.removeEventListener('unmute', onUnmute);
      document.removeEventListener('visibilitychange', onVisibility);
    });

    // Phrases also end when frames stop arriving (hands out of view, tab hidden).
    this.tickTimer = window.setInterval(() => {
      const now = performance.now();
      this.assembler.tick(now, now - this.lastHandsAt < 300);
    }, 200);
  }

  /** Send the phrase in progress now. */
  flush(): void {
    this.assembler.flush('manual');
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.captureTimer !== null) window.clearTimeout(this.captureTimer);
    if (this.tickTimer !== null) window.clearInterval(this.tickTimer);
    if (this.initTimer !== null) window.clearTimeout(this.initTimer);
    this.cleanups.forEach((f) => f());
    this.cleanups = [];
    this.assembler.reset();
    if (this.worker) {
      this.post({ type: 'close' });
      const w = this.worker;
      window.setTimeout(() => w.terminate(), 500);
      this.worker = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.status.state === 'running' || this.status.state === 'loading') this.setStatus({ state: 'stopped', warnings: [] });
  }

  private post(msg: WorkerIn, transfer: Transferable[] = []) {
    this.worker?.postMessage(msg, transfer);
  }

  private onWorker(msg: WorkerOut) {
    if (this.stopped) return;
    switch (msg.type) {
      case 'ready':
        this.ready = true;
        if (this.initTimer !== null) window.clearTimeout(this.initTimer);
        this.setStatus({ ...this.status, state: 'running', recognizer: msg.recognizer, delegate: msg.delegate, level: this.governor.level });
        this.schedule();
        break;
      case 'unsupported':
        this.setStatus({ state: 'unsupported', warnings: [] });
        this.stop();
        break;
      case 'error':
        if (msg.code === 'frame-failed') {
          this.inFlight = false;
          if (++this.frameErrors >= MAX_FRAME_ERRORS) this.fail('frame-failed', msg.message);
          else this.schedule();
        } else {
          this.fail(msg.code, msg.message);
        }
        break;
      case 'result':
        this.onResult(msg);
        break;
    }
  }

  private onResult(msg: Extract<WorkerOut, { type: 'result' }>) {
    this.inFlight = false;
    this.frameErrors = 0;
    const now = performance.now();
    if (msg.hands > 0) this.lastHandsAt = now;
    for (const p of msg.predictions) this.assembler.push({ ...p, t: now });
    this.assembler.tick(now, msg.hands > 0);

    if (this.governor.report(msg.processingMs)) this.setStatus({ ...this.status, level: this.governor.level });
    this.warn('reduced-load', this.governor.state === 'reduced');
    this.warn('overloaded', this.governor.state === 'overloaded');

    if (msg.brightness !== null) {
      if (msg.brightness < DARK_BELOW) {
        this.darkSince ??= now;
        if (now - this.darkSince >= DARK_WARN_AFTER_MS) this.warn('low-light', true);
      } else if (msg.brightness > LIGHT_ABOVE) {
        this.darkSince = null;
        this.warn('low-light', false);
      }
    }
    this.schedule();
  }

  private schedule() {
    if (this.stopped || !this.ready || this.captureTimer !== null || this.inFlight) return;
    const interval = 1000 / this.governor.level.fps;
    const wait = Math.max(0, this.lastSentAt + interval - performance.now());
    this.captureTimer = window.setTimeout(() => {
      this.captureTimer = null;
      void this.capture();
    }, wait);
  }

  private async capture() {
    const v = this.video;
    // Paused states resume through unmute / visibilitychange.
    if (this.stopped || this.inFlight || !v || this.muted || document.hidden) return;
    if (v.readyState < 2 || !v.videoWidth) {
      this.lastSentAt = performance.now();
      return this.schedule();
    }
    const level = this.governor.level;
    const width = Math.min(level.width, v.videoWidth);
    const height = Math.round((width * v.videoHeight) / v.videoWidth);
    try {
      this.inFlight = true;
      this.lastSentAt = performance.now();
      const bitmap = await createImageBitmap(v, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' });
      if (this.stopped) return bitmap.close();
      this.post({ type: 'frame', bitmap, t: performance.now(), pose: level.pose, measureLight: this.frameNo++ % LIGHT_EVERY_N_FRAMES === 0 }, [bitmap]);
    } catch {
      this.inFlight = false;
      this.schedule();
    }
  }

  private warn(w: EngineWarning, on: boolean) {
    const has = this.status.warnings.includes(w);
    if (on === has) return;
    this.setStatus({ ...this.status, warnings: on ? [...this.status.warnings, w] : this.status.warnings.filter((x) => x !== w) });
  }

  private fail(code: EngineErrorCode, message?: string) {
    if (this.stopped && this.status.state === 'error') return;
    console.warn('[sign-bridge] recognition stopped:', code, message ?? '');
    this.setStatus({ state: 'error', errorCode: code, message, warnings: [] });
    this.stop();
  }

  private setStatus(s: EngineStatus) {
    this.status = s;
    this.cb.onStatus(s);
  }
}
