import clsx from 'clsx';
import { AlertTriangle, Hand, Loader2, Pause, Play } from 'lucide-react';
import { signLanguageLabel } from '@shared/signLanguages';
import { useSignBridge } from '../SignBridgeContext';
import type { EngineStatus } from '../engine';
import { S } from '../strings';

type Tone = 'on' | 'busy' | 'off' | 'error';

/** One line describing the signer's recognition state, plus warnings. */
export function describeRecognition(engine: EngineStatus | null, blocker: ReturnType<typeof useSignBridge>['blocker']): { tone: Tone; text: string; warnings: string[] } {
  if (blocker === 'needs-consent' || blocker === 'turned-off') return { tone: 'off', text: S.recognitionOff, warnings: [] };
  if (blocker === 'camera-off') return { tone: 'off', text: S.cameraOff, warnings: [] };
  if (blocker === 'no-camera') return { tone: 'off', text: S.noCamera, warnings: [] };
  if (!engine || engine.state === 'loading') return { tone: 'busy', text: S.recognitionLoading, warnings: [] };
  if (engine.state === 'unsupported') return { tone: 'off', text: S.unsupported, warnings: [] };
  if (engine.state === 'error') {
    const text = engine.errorCode === 'assets-missing' ? S.assetsMissing : engine.errorCode === 'camera-lost' ? S.cameraLost : S.initFailed;
    return { tone: 'error', text, warnings: [] };
  }
  if (engine.state === 'stopped') return { tone: 'off', text: S.recognitionPaused, warnings: [] };
  const warnings = engine.warnings.map((w) => (w === 'low-light' ? S.lowLight : w === 'reduced-load' ? S.reducedLoad : w === 'overloaded' ? S.overloaded : S.cameraMuted));
  return { tone: 'on', text: S.recognizing, warnings };
}

const DOT: Record<Tone, string> = {
  on: 'bg-emerald-400 motion-safe:animate-pulse',
  busy: 'bg-amber-400',
  off: 'bg-white/40',
  error: 'bg-rose-400',
};

/** Compact pill for the call's top bar: always shows whether recognition is running, with a stop/resume button. */
export function RecognitionPill() {
  const b = useSignBridge();
  const d = describeRecognition(b.engine, b.blocker);
  const running = d.tone === 'on' || d.tone === 'busy';
  const canToggle = b.consent && b.blocker !== 'camera-off' && b.blocker !== 'no-camera';
  return (
    <div className="flex max-w-full items-center gap-1 rounded-full glass py-1 pl-3 pr-1 text-xs font-medium text-white" role="status" aria-live="polite">
      <span className={clsx('h-2 w-2 shrink-0 rounded-full', DOT[d.tone])} aria-hidden />
      {d.tone === 'busy' && <Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden />}
      <span className="truncate px-1">{d.text}</span>
      {d.warnings.length > 0 && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label={d.warnings.join(' ')} />}
      {canToggle && (
        <button
          type="button"
          onClick={() => b.setRecognitionOn(!b.recognitionOn)}
          className="ml-1 flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 hover:bg-white/25"
          aria-label={running ? S.pause : S.resume}
          title={running ? S.pause : S.resume}
        >
          {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{running ? S.pause : b.recognitionOn ? S.resume : S.turnOn}</span>
        </button>
      )}
    </div>
  );
}

/** For the hearing participant: the peer communicates in sign language. */
export function PeerSignsPill({ name, signLanguage }: { name: string; signLanguage: string }) {
  return (
    <div className="flex max-w-full items-center gap-2 rounded-full glass px-3 py-1.5 text-xs font-medium text-white">
      <Hand className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />
      <span className="truncate">{S.peerSigns(name, signLanguageLabel(signLanguage))}</span>
    </div>
  );
}
