import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import { env } from '../../env.ts';
import { MAX_AUTO_DETECT_LANGUAGES } from '../../../../shared/languages.ts';
import type { SpeechToTextProvider, SttCallbacks, SttStream, SttStreamOptions } from '../types.ts';

const AUDIO_FORMAT = sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1);

function speechConfig(continuousLid: boolean): sdk.SpeechConfig {
  const { speechKey, speechRegion } = env.azure;
  // Continuous language identification requires the v2 "universal" endpoint.
  const cfg = continuousLid
    ? sdk.SpeechConfig.fromEndpoint(new URL(`wss://${speechRegion}.stt.speech.microsoft.com/speech/universal/v2`), speechKey!)
    : sdk.SpeechConfig.fromSubscription(speechKey!, speechRegion!);
  cfg.outputFormat = sdk.OutputFormat.Simple;
  cfg.setProfanity(sdk.ProfanityOption.Raw);
  // End utterances after ~600 ms of silence: snappier finals → lower subtitle latency.
  cfg.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, '600');
  if (continuousLid) cfg.setProperty(sdk.PropertyId.SpeechServiceConnection_LanguageIdMode, 'Continuous');
  return cfg;
}

function detectedLocale(result: sdk.SpeechRecognitionResult, lid: boolean): string | null {
  if (!lid) return null;
  try {
    return sdk.AutoDetectSourceLanguageResult.fromResult(result).language || null;
  } catch {
    return null;
  }
}

class AzureSttStream implements SttStream {
  private push = sdk.AudioInputStream.createPushStream(AUDIO_FORMAT);
  private recognizer: sdk.SpeechRecognizer;
  private closed = false;

  constructor(opts: SttStreamOptions, cb: SttCallbacks) {
    const lid = !!opts.candidateLocales?.length;
    const cfg = speechConfig(lid);
    const audio = sdk.AudioConfig.fromStreamInput(this.push);
    if (lid) {
      const auto = sdk.AutoDetectSourceLanguageConfig.fromLanguages(opts.candidateLocales!.slice(0, MAX_AUTO_DETECT_LANGUAGES));
      this.recognizer = sdk.SpeechRecognizer.FromConfig(cfg, auto, audio);
    } else {
      cfg.speechRecognitionLanguage = opts.locale ?? 'en-US';
      this.recognizer = new sdk.SpeechRecognizer(cfg, audio);
    }

    this.recognizer.recognizing = (_s, e) => {
      if (e.result.text) cb.onPartial(e.result.text, detectedLocale(e.result, lid));
    };
    this.recognizer.recognized = (_s, e) => {
      if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text.trim()) {
        cb.onFinal(e.result.text, detectedLocale(e.result, lid));
      }
    };
    this.recognizer.canceled = (_s, e) => {
      if (this.closed || e.reason !== sdk.CancellationReason.Error) return;
      const code = e.errorCode;
      const retryable = code !== sdk.CancellationErrorCode.AuthenticationFailure && code !== sdk.CancellationErrorCode.BadRequestParameters && code !== sdk.CancellationErrorCode.Forbidden;
      cb.onError(`Speech recognition error (${sdk.CancellationErrorCode[code]}): ${e.errorDetails}`, retryable);
    };
    this.recognizer.startContinuousRecognitionAsync(
      () => cb.onReady(),
      (err) => cb.onError(`Could not start speech recognition: ${err}`, true),
    );
  }

  write(pcm: Buffer) {
    if (this.closed) return;
    // Copy into a standalone ArrayBuffer (Buffers may be views into a shared pool).
    this.push.write(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer);
  }

  close(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.closed = true;
    this.push.close();
    return new Promise((resolve) => {
      const done = () => {
        try {
          this.recognizer.close();
        } catch {
          /* already closed */
        }
        resolve();
      };
      this.recognizer.stopContinuousRecognitionAsync(done, done);
    });
  }
}

export const azureSpeechToText: SpeechToTextProvider = {
  name: 'Azure AI Speech',
  isConfigured: () => !!(env.azure.speechKey && env.azure.speechRegion),
  createStream: (opts, cb) => new AzureSttStream(opts, cb),
};
