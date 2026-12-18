# Sign Bridge (beta)

Sign Bridge lets a sign language user (Deaf, hard-of-hearing, or anyone who signs) and a person who speaks talk during a LinguaBridge video call.

```
 A signs ──► A's browser: camera → hand/pose keypoints → sign recognizer → glosses "HELLO fs-ANNA"
                                     (text only leaves the device)
         ──► server: glosses → sentence in B's language (LLM, else machine translation)
         ──► B sees subtitles over A's video (+ optional synthesized voice)

 B speaks ─► existing speech pipeline (Azure STT → translation)
         ──► A reads large live captions with history in the Sign Bridge panel
 A types ──► same path as signed phrases (always available)
```

> **Sign Bridge is an assistive tool, not an interpreter.** Automatic sign recognition is experimental and makes mistakes. For important conversations (medical, legal, financial) use a qualified human sign language interpreter. The UI says this too.

## What works today, and what does not

| Part | Status |
|---|---|
| B → A: speech to large live captions with history, adjustable size, high contrast | **Works.** Reuses the existing speech pipeline; needs the Azure keys. |
| A → B: typed messages, sent and translated like signed phrases | **Works.** Translation via Claude/Gemini if configured, else Azure Translator. |
| A → B: on-device recognition pipeline (camera → MediaPipe in a Web Worker → recognizer → phrase assembly → review of uncertain phrases → translation → subtitles + voice) | **Works end to end**, but only as good as the recognizer behind it (next row). |
| Recognition of real signs | **Very limited.** The only real recognizer is a rule-based classifier for **14 static ASL fingerspelling letters** (A B C D F H I L O S U V W Y) and the sign I-LOVE-YOU. It has been tested on synthetic hand landmarks, not yet with real signers. There is **no trained vocabulary of whole signs** (the 50–200 common signs goal): that needs a trained model, see [Open questions](#open-questions-models-and-data). |
| Demo recognizer | `SIGN_BRIDGE_RECOGNIZER=mock` plays a fixed script ("HELLO HOW YOU", "THANK-YOU", …), one word per raised-and-held hand, to test the flow on two devices. It does **not** understand signs, and the UI labels it "simulated". |
| Other sign languages (BSL, РЖЯ, Armenian SL, LSF, DGS, …) | Selectable. No recognition model yet: users type, and read live captions. |
| Avatar / sign video output for B → A | Not started (stage 2). |

## Enabling it

1. **Database.** Two columns were added to `User` (`signMode`, `signLanguage`). Apply the migration:
   ```bash
   npm run db:migrate          # dev;  Docker runs `prisma migrate deploy` on start
   ```
2. **Environment** (`.env`, see `.env.example`):

   | Variable | Default | Meaning |
   |---|---|---|
   | `SIGN_BRIDGE_ENABLED` | `false` | Feature flag. Off: nothing Sign Bridge-related is shown, accepted by the server, or loaded in the browser, and the CSP stays unchanged. Calls work exactly as before. |
   | `SIGN_BRIDGE_USERS` | *(empty = everyone)* | Gradual rollout: comma-separated user ids or emails. Others never see the feature, and the server refuses sign mode for them. |
   | `SIGN_BRIDGE_RECOGNIZER` | `auto` | `auto` = best real recognizer for the user's sign language (none = typing only). `mock` = scripted demo. Or a recognizer id. |
   | `SIGN_BRIDGE_FPS` | `15` | Frames per second analyzed (5–30). Lowered automatically on slow devices. |
   | `SIGN_BRIDGE_ASSET_BASE` | `/mediapipe` | Where the browser loads the MediaPipe WASM and models. Self-hosted by default. If you point it to another origin, that origin is added to the CSP. |
   | `SIGN_BRIDGE_LLM_BUDGET_MS` | `1200` | How long a phrase may wait for the LLM to polish it. After that, the machine translation (computed in parallel) is used, so the listener gets the phrase within about 2 s. |

3. **MediaPipe files** (~28 MB: WASM runtime, hand and pose models). `npm run dev` and `npm run build` fetch them automatically into `client/public/mediapipe/` when `SIGN_BRIDGE_ENABLED` is on. To fetch them by hand: `npm run signbridge:assets -w client`. The Docker build does it too; pass `--build-arg SIGN_BRIDGE_ASSETS=false` to leave them out. The folder is git-ignored. If the files are missing, the call works and the UI says "Recognition model files are missing on the server".
4. Restart. The server log shows `sign bridge: enabled (recognizer: auto)`.
5. Users turn it on in **Settings → Sign Bridge** ("I use sign language" + their sign language), or during a call in the call settings panel. B needs nothing: when A signs, B's UI adapts automatically.

## How it works

### On the signer's device (client)

| File | Role |
|---|---|
| `client/src/signbridge/engine.ts` | Grabs frames from the call's own camera track (no second camera stream) with `createImageBitmap`, resized and transferred to the worker. One frame in flight at a time (backpressure). Watches for camera loss and mute, a hidden tab, low light, and device load. |
| `client/src/signbridge/landmarks.worker.ts` | Module Web Worker: MediaPipe Tasks Vision `HandLandmarker` (+ `PoseLandmarker` if the recognizer needs it), GPU delegate with CPU fallback, then the recognizer. The main thread only does capture and UI. |
| `shared/signbridge/governor.ts` | Adapts the load: if processing takes longer than the frame interval, it steps down the FPS, then the resolution, then turns pose off. It warns the user ("Your device is busy…", "too slow… typing will work better") and steps back up when there is headroom. |
| `shared/signbridge/phrase.ts` | `PhraseAssembler`: collects signs into a phrase. The phrase ends on a pause with hands down (0.9 s), on idle (2.5 s), on the END gesture (two open hands held), at 20 tokens, or when the user presses "Send now". Phrase confidence = the lowest sign confidence. Signs below 0.3 are dropped; a phrase with any sign below 0.6 is *uncertain*. |
| `client/src/signbridge/SignBridgeContext.tsx` | Sends partials while signing and finals at the end of a phrase. **Uncertain phrases are held on the signer's device** for review: *Send as is*, *Correct* (prefilled, editable), or *Discard*. |
| `client/src/signbridge/components/*` | Panel (caption log, review card, text input), status pill with pause/resume, settings card, mode toggle. |

### On the server

| File | Role |
|---|---|
| `server/src/signbridge/session.ts` | One `SignSession` per signer in a call. Partials are relayed at once; a quick draft translation follows (throttled to one every 350 ms). Finals are processed in order: compose, then emit `sign.final`, then a normal `caption` for both sides, plus synthesized voice for the listener if they enabled voice translation. |
| `server/src/signbridge/composer.ts` | Glosses → one natural sentence in the listener's language by the LLM (Claude or Gemini, whichever is configured), within the time budget. Fallback: gloss → plain words → Azure Translator. If nothing is configured, the text is passed through and marked untranslated; nothing is ever invented. |
| `server/src/realtime/socket.ts` | `bridge` event handler: only during an active call, only from a user allowed and in sign mode, rate-limited (40 events / 5 s), validated. While someone signs, their microphone is not transcribed. Speech captions are mirrored as `speech.*` events while the bridge is active. |
| `server/src/signbridge/flags.ts`, `GET /api/features` | Per-user feature flag. |

### Events

Sign Bridge uses the existing Socket.IO connection with one event name, `bridge` (`shared/signbridge/events.ts`):

```ts
// server → both participants
{
  type: 'sign.partial' | 'sign.final' | 'speech.partial' | 'speech.final',
  id: string,              // a partial and its final share the id and replace each other in place
  speakerId: string,
  lang: string,            // app language (en, ru, …) or sign language (ase, rsl, …) for raw glosses
  text: string,
  confidence: number | null, // 0..1; null for speech (the cloud recognizer reports none)
  timestamp: number,       // server time, ms
  source: 'recognized' | 'typed' | 'speech',
  original: { lang, text } | null,  // before translation
  uncertain?: boolean,     // sent although the recognizer was unsure
  pending?: boolean,       // partial whose translation has not arrived yet
}
// client → server (signer only): { type: 'sign.partial' | 'sign.final', id, lang, text, confidence, source, uncertain? }
```

A `sign.partial` with empty text withdraws a tentative phrase. The existing `caption` and `voice` events are unchanged, so B's subtitles over the video and the transcript work for signed phrases with no extra code on B's side.

### Privacy

* Recognition runs **only on the signer's device**. Video frames go from the camera to a Web Worker in the same browser tab and are discarded. Only recognized words (text) are sent to the server. Keypoints are not sent either.
* Before the first use, the user sees an explicit consent screen ("Your camera image is analyzed only on this device…"). They can decline and type instead.
* While recognition runs, a "Recognizing signs on this device" indicator is always visible, with a pause button. Recognition also stops when the camera is turned off, the tab is hidden, or the panel's toggle is used.
* The MediaPipe runtime and models are served from your own server, so no third party learns that someone is using sign recognition.

### Accessibility

* The caption log is an ARIA live region (`role="log"`, polite) that announces only final phrases, not every partial.
* Everything is reachable by keyboard and has visible focus.
* Caption size goes from 100% to 250% (A−/A+, saved per device). High-contrast colors follow the light/dark theme.
* Animations are disabled when the system asks for reduced motion.
* Wording: "Deaf and hard-of-hearing", "sign language user". Never "deaf-mute".

## Supported sign languages

Users can choose any of these (`shared/signLanguages.ts`). The glosses' written language is used for word-by-word fallbacks.

| Code | Language | Recognition today |
|---|---|---|
| `ase` | American Sign Language (ASL) | 14 fingerspelling letters + I-LOVE-YOU (experimental, rule-based) |
| `bfi` | British Sign Language (BSL) | none: typing + captions |
| `rsl` | Russian Sign Language (РЖЯ) | none: typing + captions |
| `aen` | Armenian Sign Language | none: typing + captions |
| `fsl` | French Sign Language (LSF) | none: typing + captions |
| `gsg` | German Sign Language (DGS) | none: typing + captions |
| `ssp` | Spanish Sign Language (LSE) | none: typing + captions |
| `tsm` | Turkish Sign Language (TİD) | none: typing + captions |
| `csl` | Chinese Sign Language (CSL) | none: typing + captions |
| `jsl` | Japanese Sign Language (JSL) | none: typing + captions |
| `kvk` | Korean Sign Language (KSL) | none: typing + captions |

To add a sign language, add one entry to `shared/signLanguages.ts` (ISO 639-3 code, name, gloss language). The server validation and the UI pick it up.

Sign languages are full languages with their own grammar; they are not signed versions of the spoken language. ASL and BSL are mutually unintelligible.

## Plugging in your own model

Every recognizer implements one interface (`shared/signbridge/recognizer.ts`):

```ts
interface SignRecognizer {
  id; displayName; signLanguage; vocabulary; simulated;
  requires: { hands: boolean; pose: boolean };
  load(): Promise<void>;
  push(frame: LandmarkFrame): SignPrediction[] | Promise<SignPrediction[]>;  // one frame of keypoints in
  reset(): void; dispose(): void;
}
// SignPrediction = { label, kind: 'sign' | 'letter' | 'control', confidence: 0..1, t, alternatives? }
```

It receives MediaPipe keypoints, never pixels. That keeps the on-device and no-video guarantees for any model you add.

**Isolated-sign classifiers** (the usual research model: a window of N frames → one of K signs) need no new code: wrap the model in `SequenceModelRecognizer` (`shared/signbridge/recognizers/sequence.ts`). It keeps a sliding window and calls your model every `stride` frames. It emits a sign once enough consecutive windows agree above `threshold`, ignores a "background" label, and maps labels such as `FINISH` to "end of phrase".

1. **Train on the same features the app produces.** `frameFeatures()` gives 126 values per frame for `'hands'`: left- and right-hand slots, 21 points × xyz, centred on the wrist and scaled by palm length, zeros when a hand is missing. For `'hands+pose'` it adds 21 values (nose, shoulders, elbows and wrists, centred between the shoulders). Re-use this function in your training pipeline (it is plain TypeScript; port it to Python 1:1), or the model will see different numbers in the app than in training.
2. **Export** the model to ONNX (`onnxruntime-web`) or TensorFlow.js. Put the weights under `client/public/models/` (or a CDN, and add it to the CSP).
3. **Register it** in `client/src/signbridge/customRecognizers.ts`. The file contains a complete ONNX example. Use a dynamic `import()` for the runtime so it is only loaded inside the worker, when the recognizer is picked.
4. Set `simulated: false` and write an **honest `description`** (vocabulary size, what it was trained on, known weaknesses). It is shown to users.
5. `SIGN_BRIDGE_RECOGNIZER=auto` picks the most recently registered real (non-simulated) recognizer for the user's sign language, so your model takes over from the built-in letters. To force a specific one, set its id.

Continuous recognition models (sentences, not isolated signs) can implement `SignRecognizer` directly and emit several predictions per `push`.

## Testing

```bash
npm test                  # unit + integration tests (node:test, no browser): phrase assembly, event format and
                          # validation, recognizers on synthetic hands, load governor, feature flag, composer,
                          # and the full flow device → server with the recognizer, assembler, review and SignSession
npm run test:e2e          # with the server running; Sign Bridge checks run when the flag is on, otherwise it
                          # checks that sign mode is refused and the call is unaffected
```

Manual two-device checklist: [sign-bridge-manual-test.md](sign-bridge-manual-test.md).

## Latency

The target is under 2 s from the end of a phrase to B seeing and hearing it:

* Phrase end: END gesture (immediate), "Send now" (immediate), or pause (0.9 s after the hands go down).
* Server: LLM ≤ `SIGN_BRIDGE_LLM_BUDGET_MS` (1.2 s); the machine-translation fallback runs in parallel.
* Voice synthesis: typically 0.2–0.5 s.
* While A is still signing, B already sees partial glosses and a draft translation (≈0.35 s throttle + Azure Translator latency).

These are design targets. They have not yet been measured on real devices.

## Open questions: models and data

These are not solved. The app does not pretend otherwise.

1. **A real sign vocabulary (50–200 signs) needs a trained model.** Candidate public datasets (check each license, consent terms and intended use before training; most are research-only):
   * *Google – Isolated Sign Language Recognition* (Kaggle, 2023): 250 ASL signs, recorded by Deaf signers, published as MediaPipe Holistic landmarks. It is the closest match to this app's input format and the most direct path to a 250-sign ASL recognizer.
   * *Google – ASL Fingerspelling Recognition* (Kaggle, 2023): MediaPipe landmarks of fingerspelled phrases. It would replace the hand-written letter rules.
   * *ASL Citizen* (2023): about 2,700 ASL signs recorded by Deaf and hard-of-hearing signers.
   * *WLASL*: 2,000 ASL words collected from web videos. Larger but noisier; check the license.
   * *Slovo*: Russian Sign Language (РЖЯ), about 1,000 signs.
   * *BOBSL*: British Sign Language, from BBC broadcasts (research license).
   * *RWTH-PHOENIX-Weather 2014*, *Public DGS Corpus*: German Sign Language (DGS), continuous signing.
   * **Armenian Sign Language and most others: no suitable public dataset is known.** Building one needs a partnership with the national Deaf association and paid Deaf signers.
2. **Deaf community involvement.** Glosses, the END gesture, the review flow and the wording should be validated with Deaf users and interpreters. A model trained on a few signers fails on others: check how well it generalizes across signers, ages and skin tones before release.
3. **Calibration of the rule-based letters** on real webcam data. The thresholds were tuned on synthetic hands only.
4. **Non-manual signals.** Facial expressions and mouthing carry grammar (questions, negation). The recognizer does not see them. The LLM prompt says so, but meaning can still be lost.
5. **Stage 2 (speech → sign):** a signing avatar or sign video clips for B → A. Not started; captions are the reliable baseline.
6. **Measured latency and accuracy:** not yet measured on real devices.

## Troubleshooting

| Message | Cause / fix |
|---|---|
| "Recognition model files are missing on the server" | Run `npm run signbridge:assets -w client`, or check `SIGN_BRIDGE_ASSET_BASE`. |
| "Sign recognition could not start in this browser" | WebAssembly, module workers or `OffscreenCanvas` unavailable, or the CSP blocks `'wasm-unsafe-eval'` (it is added automatically only when the flag is on). Current Chrome, Edge and Firefox and Safari 16.4+ provide all of these, but none has been tested with real users yet. |
| "It is too dark for reliable recognition" | Average brightness of the frame is too low. Add light in front of the signer. |
| "Your device is busy" / "too slow" | The load governor lowered FPS and resolution. Close other apps, or type. |
| "Camera is off" / "The camera stopped" | Turn the camera back on. If another app took it, close that app. |
| No Sign Bridge UI at all | The flag is off, or the user is not in `SIGN_BRIDGE_USERS`. Check `GET /api/features`. |
