/**
 * Live Armenian ⇄ Chinese translation test through the *production* pipeline.
 *
 * 1. Azure neural TTS synthesizes a phrase as 16 kHz PCM (Armenian voice / Chinese voice).
 * 2. The PCM is streamed in real-time 100 ms chunks into SpeakerPipeline, exactly as a
 *    browser would stream microphone audio during a call.
 * 3. We assert partial + final captions arrive, the translation is in the listener's
 *    script, and report end-of-speech → final-subtitle latency.
 *
 * Requires AZURE_SPEECH_KEY, AZURE_SPEECH_REGION, AZURE_TRANSLATOR_KEY (+ region) in .env.
 *   npm run test:translation
 */
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import { env } from '../src/env.ts';
import { SpeakerPipeline } from '../src/translation/pipeline.ts';
import { translationCapabilities } from '../src/translation/providers.ts';
import { getLanguage } from '../../shared/languages.ts';
import type { Caption, CallSettings } from '../../shared/protocol.ts';

const CASES = [
  { from: 'hy', to: 'zh', text: 'Բարև, ինչպե՞ս ես։ Ես շատ ուրախ եմ քեզ տեսնել։', script: /[一-鿿]/, scriptName: 'Han (Chinese)' },
  { from: 'zh', to: 'hy', text: '你好，我很好。今天天气很好，我们明天见。', script: /[Ա-֏]/, scriptName: 'Armenian' },
  { from: 'en', to: 'hy', text: 'Good morning! Where is the nearest train station?', script: /[Ա-֏]/, scriptName: 'Armenian' },
  { from: 'ru', to: 'zh', text: 'Привет! Сколько стоит этот билет?', script: /[一-鿿]/, scriptName: 'Han (Chinese)' },
];

function synthesizePcm(text: string, voice: string): Promise<Buffer> {
  const cfg = sdk.SpeechConfig.fromSubscription(env.azure.speechKey!, env.azure.speechRegion!);
  cfg.speechSynthesisVoiceName = voice;
  cfg.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Raw16Khz16BitMonoPcm;
  const synth = new sdk.SpeechSynthesizer(cfg, null as unknown as sdk.AudioConfig);
  return new Promise((resolve, reject) =>
    synth.speakTextAsync(
      text,
      (r) => {
        synth.close();
        r.reason === sdk.ResultReason.SynthesizingAudioCompleted ? resolve(Buffer.from(r.audioData)) : reject(new Error(r.errorDetails));
      },
      (e) => {
        synth.close();
        reject(new Error(e));
      },
    ),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runCase(c: (typeof CASES)[number]) {
  const src = getLanguage(c.from)!;
  const dst = getLanguage(c.to)!;
  console.log(`\n▶ ${src.name} → ${dst.name}: "${c.text}"`);
  const pcm = await synthesizePcm(c.text, src.ttsVoices.female);

  const speaker: CallSettings = { spokenLanguage: c.from, subtitleLanguage: c.from, voiceTranslation: false, voiceGender: 'female' };
  const listener: CallSettings = { spokenLanguage: c.to, subtitleLanguage: c.to, voiceTranslation: true, voiceGender: 'female' };
  const captions = new Map<string, Caption>();
  let partials = 0;
  let voiceBytes = 0;
  let audioEndAt = 0;
  let firstFinalAt = 0;
  let ready!: () => void;
  const readyP = new Promise<void>((r) => (ready = r));

  const pipeline = new SpeakerPipeline({
    speakerId: 'speaker',
    getSpeakerSettings: () => speaker,
    getListenerSettings: () => listener,
    emitCaption: (cap) => {
      if (!cap.final) partials++;
      if (cap.final && !firstFinalAt && audioEndAt) firstFinalAt = Date.now();
      captions.set(cap.id, cap);
    },
    emitVoice: (_id, audio) => (voiceBytes += audio.length),
    emitStatus: (state, message) => {
      if (state === 'listening') ready();
      if (state === 'error' || state === 'unavailable') console.log(`  status: ${state} ${message ?? ''}`);
    },
  });
  pipeline.start();
  await Promise.race([readyP, sleep(10_000)]);

  // Stream in real time: 100 ms chunks (3200 bytes), followed by 1.5 s silence to close the utterance.
  const CHUNK = 3200;
  const withSilence = Buffer.concat([Buffer.alloc(CHUNK * 3), pcm, Buffer.alloc(CHUNK * 15)]);
  const speechEndOffset = CHUNK * 3 + pcm.length;
  for (let off = 0; off < withSilence.length; off += CHUNK) {
    pipeline.pushAudio(withSilence.subarray(off, off + CHUNK));
    if (!audioEndAt && off >= speechEndOffset) audioEndAt = Date.now();
    await sleep(100);
  }
  // Wait for final translation (+ voice) to land.
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && (![...captions.values()].some((x) => x.final) || (listener.voiceTranslation && voiceBytes === 0))) await sleep(100);
  await pipeline.stop();

  const finals = [...captions.values()].filter((x) => x.final);
  const original = finals.map((f) => f.original).join(' ');
  const translated = finals.map((f) => f.translated).join(' ');
  console.log(`  recognized (${src.sttLocale}): ${original || '∅'}`);
  console.log(`  translated (${dst.translatorCode}): ${translated || '∅'}`);
  console.log(`  partial updates: ${partials} · voice translation: ${voiceBytes ? `${(voiceBytes / 1024).toFixed(1)} KB mp3` : 'none'}`);
  if (firstFinalAt) console.log(`  latency end-of-speech → final subtitle: ${firstFinalAt - audioEndAt} ms (includes ~600 ms end-of-utterance silence detection)`);

  const problems: string[] = [];
  if (!finals.length) problems.push('no final caption');
  if (!partials) problems.push('no partial (streaming) captions');
  if (!c.script.test(translated)) problems.push(`translation is not in ${c.scriptName} script`);
  if (!voiceBytes) problems.push('no TTS voice audio');
  if (new Set(finals.map((f) => f.id)).size !== finals.length) problems.push('duplicate final caption ids');
  return problems;
}

async function main() {
  const caps = translationCapabilities();
  if (!caps.ready || !caps.voice.configured) {
    console.error('Azure credentials missing. Set AZURE_SPEECH_KEY, AZURE_SPEECH_REGION and AZURE_TRANSLATOR_KEY (and AZURE_TRANSLATOR_REGION) in .env, then rerun.');
    process.exit(2);
  }
  let failed = 0;
  for (const c of CASES) {
    const problems = await runCase(c);
    if (problems.length) {
      failed++;
      console.log(`  ✖ FAIL: ${problems.join('; ')}`);
    } else console.log('  ✔ PASS');
  }
  console.log(failed ? `\n${failed}/${CASES.length} cases failed` : `\nAll ${CASES.length} translation cases passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
