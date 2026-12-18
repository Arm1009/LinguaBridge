import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import { env } from '../../env.ts';
import type { TextToSpeechProvider } from '../types.ts';

/**
 * One synthesizer per voice is kept warm (its WebSocket is reused), and requests
 * per voice are serialized because a synthesizer handles one request at a time.
 */
const pool = new Map<string, { synth: sdk.SpeechSynthesizer; queue: Promise<unknown> }>();

function getSynth(voice: string) {
  let entry = pool.get(voice);
  if (!entry) {
    const cfg = sdk.SpeechConfig.fromSubscription(env.azure.speechKey!, env.azure.speechRegion!);
    cfg.speechSynthesisVoiceName = voice;
    cfg.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Audio24Khz48KBitRateMonoMp3;
    // null audio config → keep audio in memory, never play on the server.
    entry = { synth: new sdk.SpeechSynthesizer(cfg, null as unknown as sdk.AudioConfig), queue: Promise.resolve() };
    pool.set(voice, entry);
  }
  return entry;
}

function speak(voice: string, text: string): Promise<Buffer> {
  const entry = getSynth(voice);
  return new Promise((resolve, reject) => {
    entry.synth.speakTextAsync(
      text,
      (result) => {
        if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          resolve(Buffer.from(result.audioData));
        } else {
          // Drop a broken synthesizer so the next call starts fresh.
          pool.delete(voice);
          try {
            entry.synth.close();
          } catch {
            /* ignore */
          }
          reject(new Error(`Speech synthesis failed: ${result.errorDetails ?? sdk.ResultReason[result.reason]}`));
        }
      },
      (err) => {
        pool.delete(voice);
        reject(new Error(`Speech synthesis failed: ${err}`));
      },
    );
  });
}

export const azureTextToSpeech: TextToSpeechProvider = {
  name: 'Azure AI Speech (neural TTS)',
  isConfigured: () => !!(env.azure.speechKey && env.azure.speechRegion),
  synthesize(text, voice) {
    const entry = getSynth(voice);
    const job = entry.queue.then(() => speak(voice, text));
    entry.queue = job.catch(() => undefined);
    return job;
  },
};
