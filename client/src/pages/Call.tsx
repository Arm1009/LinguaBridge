import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  AudioLines, Captions, CaptionsOff, Hand, Loader2, Maximize, Mic, MicOff, Minimize, PhoneOff, ScrollText, Settings2, Video, VideoOff, WifiOff, X, AlertCircle, Languages,
} from 'lucide-react';
import { useCall } from '../context/CallContext';
import { useAuth } from '../context/AuthContext';
import { Avatar, LanguageBadge, LanguageSelect, Toggle, VoiceGenderPicker } from '../components/ui';
import { formatDuration } from '../lib/format';
import { getLanguage } from '@shared/languages';
import type { Caption, TranslationStatus } from '@shared/protocol';
import type { CallEndReason } from '@shared/protocol';
import { useSignBridge } from '../signbridge/SignBridgeContext';
import { SignBridgePanel } from '../signbridge/components/SignBridgePanel';
import { PeerSignsPill, RecognitionPill } from '../signbridge/components/RecognitionStatus';
import { SignModeControls } from '../signbridge/components/SignModeControls';
import { S as SB } from '../signbridge/strings';

const END_TEXT: Record<CallEndReason, string> = {
  hangup: 'Call ended',
  declined: 'Call declined',
  canceled: 'Call canceled',
  timeout: 'No answer',
  'peer-lost': 'Connection lost',
  busy: 'User is busy',
  error: 'Call failed',
};

function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

function VideoEl({ stream, muted, mirrored, className, volume = 1, onVideoState, onSoundBlocked }: { stream: MediaStream | null; muted?: boolean; mirrored?: boolean; className?: string; volume?: number; onVideoState?(hasVideo: boolean): void; onSoundBlocked?(blocked: boolean): void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (!stream) return;
    let unlock: (() => void) | null = null;
    if (!muted) v.muted = false; // undo an earlier autoplay fallback; it is re-applied below if still needed
    v.play().catch((err: DOMException) => {
      // Autoplay with sound is blocked until the user interacts (e.g. right after a page reload):
      // play muted so the video shows, and turn the sound on at the first click or key press.
      if (err?.name !== 'NotAllowedError' || muted) return;
      v.muted = true;
      void v.play().catch(() => {});
      onSoundBlocked?.(true);
      unlock = () => {
        v.muted = false;
        void v.play().catch(() => {});
        onSoundBlocked?.(false);
        window.removeEventListener('pointerdown', unlock!);
        window.removeEventListener('keydown', unlock!);
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
    });
    return () => {
      if (unlock) {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
  }, [stream, muted, onSoundBlocked]);
  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);
  // Track remote camera on/off via track mute events.
  useEffect(() => {
    if (!stream || !onVideoState) return;
    const update = () => {
      const t = stream.getVideoTracks()[0];
      onVideoState(!!t && t.readyState === 'live' && !t.muted);
    };
    update();
    const tracks = stream.getVideoTracks();
    tracks.forEach((t) => {
      t.addEventListener('mute', update);
      t.addEventListener('unmute', update);
      t.addEventListener('ended', update);
    });
    stream.addEventListener('addtrack', update);
    return () => {
      tracks.forEach((t) => {
        t.removeEventListener('mute', update);
        t.removeEventListener('unmute', update);
        t.removeEventListener('ended', update);
      });
      stream.removeEventListener('addtrack', update);
    };
  }, [stream, onVideoState]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={clsx(className, mirrored && '-scale-x-100')} />;
}

function StatusPill({ status, label }: { status: TranslationStatus | undefined; label: string }) {
  const state = status?.state ?? 'idle';
  const map = {
    listening: { dot: 'bg-emerald-400 animate-pulse', text: label },
    starting: { dot: 'bg-amber-400 animate-pulse', text: 'Starting translation…' },
    idle: { dot: 'bg-white/40', text: 'Translation paused' },
    error: { dot: 'bg-rose-400', text: status?.message ?? 'Translation error' },
    unavailable: { dot: 'bg-rose-400', text: 'Translation unavailable' },
  } as const;
  const m = map[state];
  return (
    <div className="flex max-w-full items-center gap-2 rounded-full glass px-3 py-1.5 text-xs font-medium text-white" title={status?.message}>
      <span className={clsx('h-2 w-2 shrink-0 rounded-full', m.dot)} />
      <span className="truncate">{m.text}</span>
    </div>
  );
}

function CaptionBubble({ c, name, showOriginal, mine }: { c: Caption; name: string; showOriginal: boolean; mine: boolean }) {
  const target = getLanguage(c.targetLang);
  const rtl = !!target?.rtl;
  const main = mine ? c.original : c.translated || c.original;
  const pending = !mine && !c.translated;
  return (
    <div className={clsx('animate-fade-up rounded-2xl px-4 py-3 text-white glass', mine ? 'ml-auto max-w-[85%] bg-black/25 sm:max-w-[60%]' : 'max-w-full')}>
      <div className="mb-0.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-white/55">
        {name}
        {!c.final && <span className="flex gap-0.5"><span className="h-1 w-1 animate-pulse rounded-full bg-white/60" /><span className="h-1 w-1 animate-pulse rounded-full bg-white/60 [animation-delay:.2s]" /><span className="h-1 w-1 animate-pulse rounded-full bg-white/60 [animation-delay:.4s]" /></span>}
      </div>
      <p dir={mine ? 'auto' : rtl ? 'rtl' : 'auto'} className={clsx('caption-text leading-snug', mine ? 'text-sm text-white/80' : 'text-lg font-semibold sm:text-2xl', pending && 'text-white/70', !c.final && !mine && 'opacity-90')}>
        {main}
      </p>
      {!mine && showOriginal && c.translated && c.translated !== c.original && (
        <p dir="auto" className="mt-1 text-sm text-white/55">{c.original}</p>
      )}
      {mine && c.translated && c.translated !== c.original && showOriginal && (
        <p dir="auto" className="mt-1 text-xs text-white/45">→ {c.translated}</p>
      )}
    </div>
  );
}

export function CallPage() {
  const call = useCall();
  const bridge = useSignBridge();
  const { user } = useAuth();
  const navigate = useNavigate();
  const now = useNow();
  const containerRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showOriginal, setShowOriginal] = useState(user?.showOriginal ?? true);
  const [panel, setPanel] = useState<'none' | 'settings' | 'transcript'>('none');
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const transcriptEnd = useRef<HTMLDivElement>(null);

  const { phase, peer, peerSettings, peerMedia, settings, localStream, remoteStream, micOn, camOn, reconnecting, peerReconnecting, endReason, startedAt, captions, statuses, voicePlaying } = call;

  useEffect(() => {
    const h = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  // Auto-hide controls during an active call; any interaction shows them.
  useEffect(() => {
    if (phase !== 'active' || panel !== 'none') return setControlsVisible(true);
    let t = setTimeout(() => setControlsVisible(false), 4000);
    const show = () => {
      setControlsVisible(true);
      clearTimeout(t);
      t = setTimeout(() => setControlsVisible(false), 4000);
    };
    window.addEventListener('pointermove', show);
    window.addEventListener('pointerdown', show);
    window.addEventListener('keydown', show);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', show);
      window.removeEventListener('pointerdown', show);
      window.removeEventListener('keydown', show);
    };
  }, [phase, panel]);

  useEffect(() => {
    if (panel === 'transcript') transcriptEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [captions, panel]);

  // Exit fullscreen when the call ends.
  useEffect(() => {
    if (phase === 'ended' && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [phase]);

  if (phase === 'idle' || !peer || !user) return <Navigate to="/app" replace />;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void containerRef.current?.requestFullscreen?.().catch(() => {});
  };

  if (phase === 'ended') {
    const duration = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-ink-900 to-black px-6 text-center text-white">
        <Avatar name={peer.name} src={peer.avatarUrl} size={104} />
        <h1 className="mt-6 font-display text-2xl font-bold">{END_TEXT[endReason ?? 'hangup']}</h1>
        <p className="mt-2 text-sm text-ink-400">
          {peer.name}
          {startedAt ? ` · ${formatDuration(duration)}` : ''}
        </p>
        <div className="mt-10 flex gap-3">
          <button
            className="btn bg-white/10 text-white hover:bg-white/15"
            onClick={() => {
              call.reset();
              navigate('/app');
            }}
          >
            Back to home
          </button>
          <button className="btn-primary" onClick={() => void call.startCall(peer)}>
            <Video className="h-4 w-4" /> Call again
          </button>
        </div>
      </div>
    );
  }

  const peerLang = peerSettings?.spokenLanguage ?? peer.nativeLanguage;
  const peerCaptions = captions.filter((c) => c.speakerId === peer.id && (!c.final || now - c.ts < 9000)).slice(-2);
  const myCaption = captions.filter((c) => c.speakerId === user.id && (!c.final || now - c.ts < 5000)).slice(-1)[0];
  const peerStatus = statuses[peer.id];
  const myStatus = statuses[user.id];
  const connectingText = phase === 'outgoing' ? 'Calling…' : phase === 'connecting' ? 'Connecting…' : reconnecting ? 'Reconnecting…' : null;
  const peerLangName = peerLang === 'auto' ? 'their language' : getLanguage(peerLang)?.name;
  const myLangName = getLanguage(settings.subtitleLanguage)?.name;
  const showRemoteVideo = remoteHasVideo && peerMedia.video && phase === 'active';

  return (
    <div ref={containerRef} className={clsx('relative h-dvh w-full overflow-hidden bg-ink-950 text-white', !controlsVisible && 'cursor-none')}>
      {/* Remote video / placeholder */}
      <VideoEl stream={remoteStream} className={clsx('absolute inset-0 h-full w-full object-cover transition-opacity duration-500', showRemoteVideo ? 'opacity-100' : 'opacity-0')} volume={voicePlaying ? 0.15 : 1} onVideoState={setRemoteHasVideo} onSoundBlocked={setSoundBlocked} />
      {!showRemoteVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(79,102,251,.35),transparent_55%),radial-gradient(circle_at_70%_80%,rgba(236,72,153,.2),transparent_50%)]">
          <div className="relative">
            {connectingText && <span className="absolute inset-0 animate-ring-pulse rounded-full bg-brand-500/40" />}
            <Avatar name={peer.name} src={peer.avatarUrl} size={128} className="relative" />
          </div>
          <h2 className="mt-6 font-display text-2xl font-bold">{peer.name}</h2>
          <p className="mt-1 flex items-center gap-2 text-sm text-white/60">
            {connectingText ?? (phase === 'active' ? 'Camera is off' : '')}
          </p>
        </div>
      )}

      {/* Gradient scrims for legibility */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/75 to-transparent" />

      {/* Top bar */}
      <div className={clsx('absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4 pr-36 pt-[max(1rem,env(safe-area-inset-top))] transition-opacity sm:p-6 sm:pr-48 md:pr-52 duration-300', controlsVisible ? 'opacity-100' : 'opacity-0')}>
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-semibold">{peer.name}</h1>
            {phase === 'active' && !peerMedia.audio && (
              <span className="flex items-center gap-1 rounded-full bg-rose-500/90 px-2 py-0.5 text-xs" title={`${peer.name} is muted`}>
                <MicOff className="h-3 w-3" /> Muted
              </span>
            )}
            {phase === 'active' && startedAt && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs tabular-nums">{formatDuration((now - startedAt) / 1000)}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/75">
            <LanguageBadge code={peerLang} className="!bg-white/15 !text-white" />
            <Languages className="h-3.5 w-3.5" />
            <LanguageBadge code={settings.subtitleLanguage} className="!bg-white/15 !text-white" />
          </div>
          {phase === 'active' &&
            (bridge.active && bridge.peerSigns ? (
              <PeerSignsPill name={peer.name} signLanguage={peerSettings?.signLanguage ?? 'ase'} />
            ) : (
              <StatusPill status={peerStatus} label={`Translating ${peerLangName} → ${myLangName}`} />
            ))}
          {phase === 'active' && bridge.iSign && <RecognitionPill />}
        </div>
      </div>

      {/* Local preview (PiP) */}
      <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 h-40 w-28 overflow-hidden rounded-2xl border border-white/15 bg-ink-800 shadow-2xl sm:right-6 sm:top-6 sm:h-48 sm:w-36 md:h-[200px] md:w-[150px]">
        {camOn && localStream?.getVideoTracks().length ? (
          <VideoEl stream={localStream} muted mirrored className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Avatar name={user.name} src={user.avatarUrl} size={56} />
          </div>
        )}
        {!micOn && (
          <div className="absolute bottom-2 left-2 rounded-full bg-rose-500 p-1">
            <MicOff className="h-3 w-3" />
          </div>
        )}
      </div>

      {/* Banners */}
      <div className="absolute inset-x-0 top-[200px] flex flex-col items-center gap-2 px-4 sm:top-28 sm:px-56">
        {(reconnecting || peerReconnecting) && phase !== 'outgoing' && (
          <div className="flex items-center gap-2 rounded-full bg-amber-500/90 px-4 py-2 text-xs font-semibold shadow-lg">
            <WifiOff className="h-4 w-4" /> {peerReconnecting ? `${peer.name} is reconnecting…` : 'Network unstable, reconnecting…'}
          </div>
        )}
        {phase === 'active' && !bridge.iSign && (myStatus?.state === 'error' || myStatus?.state === 'unavailable') && (
          <div className="flex max-w-lg items-start gap-2 rounded-2xl bg-rose-500/90 px-4 py-2 text-xs font-medium shadow-lg">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {myStatus.message ?? 'Your speech is not being translated right now.'}
          </div>
        )}
        {soundBlocked && phase === 'active' && (
          <div className="flex items-center gap-2 rounded-full bg-brand-500/90 px-4 py-2 text-xs font-semibold shadow-lg">
            <AudioLines className="h-4 w-4" /> Tap anywhere to turn on {peer.name.split(' ')[0]}'s sound
          </div>
        )}
        {voicePlaying && (
          <div className="flex items-center gap-2 rounded-full glass px-4 py-2 text-xs font-medium">
            <AudioLines className="h-4 w-4 animate-pulse text-violet-300" /> Playing voice translation
          </div>
        )}
      </div>

      {/* Live subtitles */}
      {/* For a signer the Sign Bridge panel replaces the overlay (large, adjustable, with history). */}
      {showCaptions && phase === 'active' && !(bridge.iSign && bridge.active && bridge.panelOpen) && (
        <div className={clsx('pointer-events-none absolute inset-x-0 bottom-32 flex flex-col gap-2 px-4 sm:bottom-36 sm:px-10', bridge.active && bridge.panelOpen && 'max-sm:hidden sm:pl-[min(470px,45vw)]')} aria-live="polite">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
            {peerCaptions.map((c) => (
              <CaptionBubble key={c.id} c={c} name={peer.name} showOriginal={showOriginal} mine={false} />
            ))}
            {myCaption && <CaptionBubble c={myCaption} name="You" showOriginal={showOriginal} mine />}
          </div>
        </div>
      )}

      {/* Controls */}
      <div className={clsx('absolute inset-x-0 bottom-0 flex justify-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] transition-all duration-300', controlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0')}>
        <div className="flex items-center gap-2 rounded-full glass p-2 sm:gap-3 sm:p-2.5">
          <CtrlButton on={micOn} onClick={call.toggleMic} label={micOn ? 'Mute microphone' : 'Unmute microphone'} icon={micOn ? Mic : MicOff} danger={!micOn} />
          <CtrlButton on={camOn} onClick={call.toggleCam} label={camOn ? 'Turn camera off' : 'Turn camera on'} icon={camOn ? Video : VideoOff} danger={!camOn} />
          <CtrlButton on={showCaptions} onClick={() => setShowCaptions((s) => !s)} label={showCaptions ? 'Hide subtitles' : 'Show subtitles'} icon={showCaptions ? Captions : CaptionsOff} className="hidden sm:flex" />
          {bridge.active && <CtrlButton on={!bridge.panelOpen} onClick={() => bridge.setPanelOpen(!bridge.panelOpen)} label={SB.panelToggle} icon={Hand} active={bridge.panelOpen} />}
          <CtrlButton on={panel !== 'transcript'} onClick={() => setPanel((p) => (p === 'transcript' ? 'none' : 'transcript'))} label="Transcript" icon={ScrollText} active={panel === 'transcript'} />
          <CtrlButton on={panel !== 'settings'} onClick={() => setPanel((p) => (p === 'settings' ? 'none' : 'settings'))} label="Language settings" icon={Settings2} active={panel === 'settings'} />
          <CtrlButton on onClick={toggleFullscreen} label={fullscreen ? 'Exit full screen' : 'Full screen'} icon={fullscreen ? Minimize : Maximize} className="hidden sm:flex" />
          <button onClick={call.hangUp} className="call-btn bg-rose-500 shadow-lg shadow-rose-500/30 hover:bg-rose-600" aria-label="End call" title="End call">
            <PhoneOff className="h-6 w-6" />
          </button>
        </div>
      </div>

      <SignBridgePanel showOriginal={showOriginal} />

      {/* Side panel */}
      {panel !== 'none' && (
        <aside className="absolute inset-x-0 bottom-0 z-20 flex max-h-[75dvh] animate-fade-up flex-col overflow-hidden rounded-t-[2rem] border border-white/10 bg-ink-900/95 backdrop-blur-2xl sm:inset-x-auto sm:bottom-28 sm:right-6 sm:top-32 sm:max-h-none sm:w-[380px] sm:rounded-[2rem] [&>div:last-of-type]:min-h-0 [&>div:last-of-type]:flex-1">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <h2 className="font-semibold">{panel === 'settings' ? 'Call language settings' : 'Live transcript'}</h2>
            <button onClick={() => setPanel('none')} className="rounded-full p-1.5 text-white/60 hover:bg-white/10" aria-label="Close panel">
              <X className="h-5 w-5" />
            </button>
          </div>
          {panel === 'settings' ? (
            <div className="space-y-5 overflow-y-auto p-5 [&_.input]:border-white/10 [&_.input]:bg-white/5 [&_.input]:text-white">
              <div>
                <label className="label !text-white/50" htmlFor="call-spoken">I'm speaking</label>
                <LanguageSelect id="call-spoken" allowAuto value={settings.spokenLanguage} onChange={(v) => call.updateSettings({ spokenLanguage: v })} />
              </div>
              <div>
                <label className="label !text-white/50" htmlFor="call-subtitle">Translate {peer.name.split(' ')[0]} into</label>
                <LanguageSelect id="call-subtitle" value={settings.subtitleLanguage} onChange={(v) => call.updateSettings({ subtitleLanguage: v })} />
              </div>
              <div className="divide-y divide-white/10 [&_.text-ink-500]:!text-white/50">
                <Toggle checked={settings.voiceTranslation} onChange={(v) => call.updateSettings({ voiceTranslation: v })} label="AI voice translation" description="Hear translations spoken aloud. The original voice is lowered while it plays." />
                {settings.voiceTranslation && (
                  <div className="py-3">
                    <div className="label !text-white/50">Voice</div>
                    <VoiceGenderPicker value={settings.voiceGender ?? 'female'} onChange={(v) => call.updateSettings({ voiceGender: v })} className="[&_button]:!border-white/10 [&_button[aria-checked=true]]:!border-brand-500" />
                  </div>
                )}
                <Toggle checked={showOriginal} onChange={setShowOriginal} label="Show original text" />
                <Toggle checked={showCaptions} onChange={setShowCaptions} label="Show subtitles" />
              </div>
              {bridge.enabled && (
                <div className="rounded-2xl bg-white/5 p-3">
                  <div className="mb-1 text-sm font-semibold text-white/90">{SB.title}</div>
                  <SignModeControls
                    idPrefix="call"
                    onDark
                    signMode={!!settings.signMode}
                    signLanguage={settings.signLanguage ?? 'ase'}
                    recognizer={bridge.config.recognizer}
                    onChange={(patch) => call.updateSettings(patch)}
                  />
                </div>
              )}
              {!bridge.iSign && (
                <div className="rounded-2xl bg-white/5 p-3 text-xs text-white/60">
                  <div className="mb-1 font-semibold text-white/80">Your speech</div>
                  <StatusPill status={myStatus} label={`Translating your ${settings.spokenLanguage === 'auto' ? 'speech' : getLanguage(settings.spokenLanguage)?.name} for ${peer.name.split(' ')[0]}`} />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto p-5">
              {captions.filter((c) => c.final).length === 0 && <p className="py-8 text-center text-sm text-white/50">Finished sentences will appear here.</p>}
              {captions
                .filter((c) => c.final)
                .map((c) => {
                  const mine = c.speakerId === user.id;
                  return (
                    <div key={c.id} className={clsx('rounded-2xl px-4 py-2.5', mine ? 'ml-6 bg-brand-500/20' : 'mr-6 bg-white/[.07]')}>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-white/45">{mine ? 'You' : peer.name}</div>
                      <p dir="auto" className="text-sm">{mine ? c.original : c.translated || c.original}</p>
                      {(mine ? c.translated : c.original) && c.translated !== c.original && <p dir="auto" className="mt-0.5 text-xs text-white/45">{mine ? c.translated : c.original}</p>}
                    </div>
                  );
                })}
              <div ref={transcriptEnd} />
            </div>
          )}
        </aside>
      )}

      {phase !== 'active' && !connectingText && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}
    </div>
  );
}

function CtrlButton({ on, onClick, label, icon: Icon, danger, active, className }: { on: boolean; onClick(): void; label: string; icon: React.ComponentType<{ className?: string }>; danger?: boolean; active?: boolean; className?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={!on}
      className={clsx('call-btn', danger ? 'bg-white text-ink-900' : active ? 'bg-white/30 text-white' : 'bg-white/10 text-white hover:bg-white/20', className)}
    >
      <Icon className="h-[22px] w-[22px]" />
    </button>
  );
}
