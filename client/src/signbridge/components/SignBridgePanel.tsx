import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { AArrowDown, AArrowUp, AlertTriangle, Check, Hand, Pencil, Send, ShieldCheck, Trash2, X } from 'lucide-react';
import { glossToPlainText } from '@shared/signbridge/gloss';
import type { BridgeEvent } from '@shared/signbridge/events';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { FONT_SCALES, useSignBridge } from '../SignBridgeContext';
import { describeRecognition } from './RecognitionStatus';
import { S } from '../strings';

const isFinal = (e: BridgeEvent) => e.type === 'sign.final' || e.type === 'speech.final';
const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function sourceTag(e: BridgeEvent) {
  return e.source === 'typed' ? S.typed : e.source === 'recognized' ? S.signed : S.spoken;
}

function Entry({ e, mine, name, peerFirst, scale, showOriginal }: { e: BridgeEvent; mine: boolean; name: string; peerFirst: string; scale: number; showOriginal: boolean }) {
  // Mine: what I signed/said/typed, and what the other side was shown. Theirs: text in my language, original underneath.
  const main = mine ? (e.original?.text ?? e.text) : e.text;
  const sub = mine ? (e.original ? `${S.shownTo(peerFirst)} ${e.text}` : null) : showOriginal && e.original ? e.original.text : null;
  return (
    <article className={clsx('rounded-2xl px-3 py-2', mine ? 'ml-8 bg-brand-500/10 dark:bg-brand-500/25' : 'mr-8 bg-ink-100 dark:bg-white/[.12]')}>
      <header className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-ink-700 dark:text-white/80">
        <span>{name}</span>
        <time dateTime={new Date(e.timestamp).toISOString()}>{fmtTime(e.timestamp)}</time>
        <span className="font-normal">· {sourceTag(e)}</span>
        {e.uncertain && <span className="rounded bg-amber-200 px-1.5 font-semibold text-amber-950 dark:bg-amber-400/25 dark:text-amber-100">{S.lowConfidence}</span>}
      </header>
      <p dir="auto" className="mt-0.5 font-semibold leading-snug" style={{ fontSize: `${1.125 * scale}rem` }}>
        {main}
      </p>
      {sub && (
        <p dir="auto" className="mt-1 text-sm text-ink-700 dark:text-white/80">
          {sub}
        </p>
      )}
    </article>
  );
}

function Tentative({ label, text, note, scale }: { label: string; text: string; note?: string; scale: number }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-ink-300 px-3 py-2 dark:border-white/30">
      <div className="text-xs font-semibold text-ink-700 dark:text-white/80">
        {label}
        {note && <span className="font-normal"> · {note}</span>}
      </div>
      <p dir="auto" className="mt-0.5 italic leading-snug text-ink-800 dark:text-white/90" style={{ fontSize: `${1.05 * scale}rem` }}>
        {text}
      </p>
    </div>
  );
}

function ReviewCard() {
  const b = useSignBridge();
  const r = b.review!;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setEditing(false);
    setText(glossToPlainText(r.gloss));
  }, [r.id, r.gloss]);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) b.correctReview(text);
  };

  return (
    <section aria-labelledby={titleId} className="mx-4 mb-3 rounded-2xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-950 dark:border-amber-400 dark:bg-amber-950/60 dark:text-amber-50">
      <h3 id={titleId} role="alert" className="flex items-center gap-2 text-sm font-bold">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {S.reviewTitle}
      </h3>
      <p className="mt-1 text-xs">{S.reviewBody}</p>
      <p dir="auto" className="mt-2 font-semibold" style={{ fontSize: `${1.05 * b.fontScale}rem` }}>
        {r.gloss}
      </p>
      {editing ? (
        <form onSubmit={submit} className="mt-2 space-y-2">
          <label className="block text-xs font-semibold" htmlFor={`${titleId}-fix`}>
            {S.correctionLabel}
          </label>
          <input
            ref={inputRef}
            id={`${titleId}-fix`}
            dir="auto"
            className="input !bg-white !text-ink-950 dark:!bg-black dark:!text-white"
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn bg-amber-600 !px-3 !py-1.5 text-white hover:bg-amber-700" disabled={!text.trim()}>
              <Send className="h-4 w-4" aria-hidden /> {S.sendCorrection}
            </button>
            <button type="button" className="btn !px-3 !py-1.5 hover:bg-amber-200/60 dark:hover:bg-white/10" onClick={() => setEditing(false)}>
              {S.cancel}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn bg-amber-600 !px-3 !py-1.5 text-white hover:bg-amber-700" onClick={b.confirmReview}>
            <Check className="h-4 w-4" aria-hidden /> {S.sendAnyway}
          </button>
          <button type="button" className="btn border border-amber-600 !px-3 !py-1.5 hover:bg-amber-200/60 dark:hover:bg-white/10" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" aria-hidden /> {S.edit}
          </button>
          <button type="button" className="btn !px-3 !py-1.5 hover:bg-amber-200/60 dark:hover:bg-white/10" onClick={b.discardReview}>
            <Trash2 className="h-4 w-4" aria-hidden /> {S.discard}
          </button>
        </div>
      )}
    </section>
  );
}

function Composer() {
  const b = useSignBridge();
  const [text, setText] = useState('');
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (b.sendTyped(text)) setText('');
  };
  return (
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-ink-200 px-4 py-3 dark:border-white/15">
      <label htmlFor={id} className="sr-only">
        {S.typeLabel}
      </label>
      <input
        id={id}
        dir="auto"
        className="input !py-2.5 !text-base dark:!bg-white/10"
        placeholder={S.typePlaceholder}
        value={text}
        maxLength={500}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn-primary !px-4 !py-2.5" disabled={!text.trim()} aria-label={S.send} title={S.send}>
        <Send className="h-4 w-4" aria-hidden />
      </button>
    </form>
  );
}

function ConsentCard() {
  const b = useSignBridge();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mx-4 mt-3 rounded-2xl border-2 border-brand-500 bg-brand-50 p-3 text-ink-950 dark:bg-brand-500/15 dark:text-white">
      <h3 id={titleId} className="flex items-center gap-2 text-sm font-bold">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> {S.consentTitle}
      </h3>
      <p className="mt-1 text-sm">{S.consentBody}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-primary !px-3 !py-1.5" onClick={b.giveConsent}>
          {S.consentAccept}
        </button>
        <button type="button" className="btn !px-3 !py-1.5 hover:bg-ink-100 dark:hover:bg-white/10" onClick={() => b.setRecognitionOn(false)}>
          {S.consentDecline}
        </button>
      </div>
    </section>
  );
}

/** The two-way Sign Bridge conversation: history with names and times, tentative phrases, review, typing. */
export function SignBridgePanel({ showOriginal }: { showOriginal: boolean }) {
  const b = useSignBridge();
  const { peer } = useCall();
  const { user } = useAuth();
  const logEnd = useRef<HTMLDivElement>(null);
  const headingId = useId();

  const finals = b.entries.filter(isFinal);
  const tentative = b.entries.filter((e) => !isFinal(e) && !(e.speakerId === user?.id && e.type === 'sign.partial'));

  useEffect(() => {
    logEnd.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'end' });
  }, [b.entries, b.live, b.review]);

  if (!b.active || !b.panelOpen || !peer || !user) return null;
  const peerFirst = peer.name.split(' ')[0] ?? peer.name;
  const scaleIdx = FONT_SCALES.findIndex((s) => s >= b.fontScale - 0.001);
  const status = b.iSign ? describeRecognition(b.engine, b.blocker) : null;

  return (
    <aside
      aria-labelledby={headingId}
      className="absolute inset-x-2 bottom-24 z-10 flex max-h-[50dvh] flex-col overflow-hidden rounded-3xl border-2 border-ink-900/70 bg-white text-ink-950 shadow-2xl motion-safe:animate-fade-up dark:border-white/25 dark:bg-black dark:text-white sm:inset-x-auto sm:bottom-28 sm:left-4 sm:top-44 sm:max-h-none sm:w-[min(440px,42vw)]"
    >
      <header className="flex items-center gap-2 border-b border-ink-200 px-4 py-2.5 dark:border-white/15">
        <Hand className="h-5 w-5 text-brand-600 dark:text-brand-300" aria-hidden />
        <h2 id={headingId} className="font-semibold">
          {S.title}
        </h2>
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-700 dark:bg-white/15 dark:text-white/80">{S.beta}</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className="rounded-full p-2 hover:bg-ink-100 disabled:opacity-40 dark:hover:bg-white/10" aria-label={S.smaller} title={S.smaller} disabled={scaleIdx <= 0} onClick={() => b.setFontScale(FONT_SCALES[Math.max(0, scaleIdx - 1)]!)}>
            <AArrowDown className="h-5 w-5" />
          </button>
          <span className="w-10 text-center text-xs tabular-nums" aria-live="polite">
            {Math.round(b.fontScale * 100)}%
          </span>
          <button type="button" className="rounded-full p-2 hover:bg-ink-100 disabled:opacity-40 dark:hover:bg-white/10" aria-label={S.larger} title={S.larger} disabled={scaleIdx >= FONT_SCALES.length - 1} onClick={() => b.setFontScale(FONT_SCALES[Math.min(FONT_SCALES.length - 1, scaleIdx + 1)]!)}>
            <AArrowUp className="h-5 w-5" />
          </button>
          <button type="button" className="rounded-full p-2 hover:bg-ink-100 dark:hover:bg-white/10" aria-label={`Close ${S.title}`} title={`Close ${S.title}`} onClick={() => b.setPanelOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {b.iSign && !b.consent && b.recognitionOn && <ConsentCard />}
      {status && (b.consent || !b.recognitionOn) && (
        <div className="border-b border-ink-200 px-4 py-2 text-sm dark:border-white/15">
          <p className={clsx('font-medium', status.tone === 'error' && 'text-rose-700 dark:text-rose-300')}>
            {status.text}
            {b.engine?.recognizer && status.tone === 'on' && (
              <span className="font-normal text-ink-700 dark:text-white/75">
                {' '}
                · {b.engine.recognizer.displayName}
                {b.engine.recognizer.simulated && <strong className="ml-1 text-amber-700 dark:text-amber-300">({S.simulated})</strong>}
              </span>
            )}
          </p>
          {status.warnings.map((w) => (
            <p key={w} className="mt-1 flex items-start gap-1.5 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {w}
            </p>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation" className="space-y-3">
          {finals.length === 0 && <p className="py-4 text-center text-sm text-ink-700 dark:text-white/75">{b.iSign ? S.emptyLog : S.emptyLogListener(peerFirst)}</p>}
          {finals.map((e) => {
            const mine = e.speakerId === user.id;
            return <Entry key={e.id} e={e} mine={mine} name={mine ? S.you : peer.name} peerFirst={peerFirst} scale={b.fontScale} showOriginal={showOriginal} />;
          })}
        </div>
        <div className="mt-3 space-y-3">
          {tentative.map((e) => {
            const mine = e.speakerId === user.id;
            const doing = e.source === 'speech' ? S.speaking : S.signing;
            return <Tentative key={e.id} label={`${mine ? S.you : peer.name} · ${doing}`} text={mine ? (e.original?.text ?? e.text) : e.text} note={e.pending ? S.translating : e.uncertain ? S.lowConfidence : undefined} scale={b.fontScale} />;
          })}
          {b.live && (
            <div className="rounded-2xl border-2 border-dashed border-brand-500 px-3 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-700 dark:text-white/80">
                {S.live}
                <button type="button" className="ml-auto rounded-full bg-brand-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-600" onClick={b.sendNow}>
                  {S.sendNow}
                </button>
              </div>
              <p dir="auto" className="mt-0.5 font-semibold" style={{ fontSize: `${1.05 * b.fontScale}rem` }}>
                {b.live.gloss}
              </p>
            </div>
          )}
        </div>
        <div ref={logEnd} />
      </div>

      {b.iSign && b.review && <ReviewCard />}
      {b.iSign && <Composer />}
      <footer className="border-t border-ink-200 px-4 py-2 text-[11px] leading-snug text-ink-700 dark:border-white/15 dark:text-white/70">
        {!b.config.translation && <p className="mb-1 font-semibold">{S.noTranslation}</p>}
        {S.disclaimer}
      </footer>
    </aside>
  );
}
