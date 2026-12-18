/**
 * LoadGovernor: keeps on-device recognition within the device's means.
 *
 * It watches how long each frame takes to process and steps the work down (fewer frames per
 * second, smaller input, no pose model) when the device cannot keep up, and back up when it
 * has headroom. If even the lowest level is too slow, the state becomes 'overloaded' and the
 * UI suggests typed messages instead.
 */

export interface LoadLevel {
  fps: number;
  /** Width of the frame handed to MediaPipe, in pixels. */
  width: number;
  /** Whether the pose model may run (only used by recognizers that need it). */
  pose: boolean;
}

export type LoadState = 'ok' | 'reduced' | 'overloaded';

export function levelsFor(baseFps = 15, baseWidth = 640): LoadLevel[] {
  const fps = (f: number) => Math.max(5, Math.round(baseFps * f));
  return [
    { fps: fps(1), width: baseWidth, pose: true },
    { fps: fps(0.8), width: Math.round(baseWidth * 0.75), pose: true },
    { fps: fps(0.66), width: Math.round(baseWidth * 0.75), pose: false },
    { fps: fps(0.5), width: Math.round(baseWidth * 0.5), pose: false },
  ];
}

export interface GovernorOptions {
  /** Samples averaged before deciding. */
  window: number;
  /** Step down when the mean processing time exceeds this share of the frame budget. */
  downRatio: number;
  /** Step up when the mean stays below this share of the budget for `upAfter` samples. */
  upRatio: number;
  upAfter: number;
}

const DEFAULTS: GovernorOptions = { window: 20, downRatio: 0.85, upRatio: 0.35, upAfter: 150 };

export class LoadGovernor {
  private samples: number[] = [];
  private calm = 0;
  private index = 0;
  private overloaded = false;
  private opts: GovernorOptions;

  constructor(
    readonly levels: LoadLevel[] = levelsFor(),
    options: Partial<GovernorOptions> = {},
  ) {
    this.opts = { ...DEFAULTS, ...options };
  }

  get level(): LoadLevel {
    return this.levels[this.index]!;
  }

  get levelIndex(): number {
    return this.index;
  }

  get state(): LoadState {
    if (this.overloaded) return 'overloaded';
    return this.index === 0 ? 'ok' : 'reduced';
  }

  /** Report the processing time of one frame. Returns true when the level changed. */
  report(processingMs: number): boolean {
    const budget = 1000 / this.level.fps;
    this.samples.push(processingMs);
    if (this.samples.length > this.opts.window) this.samples.shift();
    if (this.samples.length < this.opts.window) return false;
    const mean = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;

    if (mean > this.opts.downRatio * budget) {
      this.calm = 0;
      if (this.index < this.levels.length - 1) {
        this.index++;
        this.samples = [];
        return true;
      }
      this.overloaded = true;
      return false;
    }
    this.overloaded = false;
    if (mean < this.opts.upRatio * budget) {
      if (++this.calm >= this.opts.upAfter && this.index > 0) {
        this.index--;
        this.calm = 0;
        this.samples = [];
        return true;
      }
    } else {
      this.calm = 0;
    }
    return false;
  }
}
