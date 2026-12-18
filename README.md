# LinguaBridge

LinguaBridge is a video calling app with live, two-way speech translation. Each participant speaks their own language. The other participant reads the translated subtitles in the language they chose, and can optionally hear an AI voice read them.

```
 Armenian speaker ──"Բարև, ինչպե՞ս ես։"──►  Chinese participant sees  "你好，你好吗？"
 Chinese speaker  ──"你好，我很好。"──────►  Armenian participant sees "Բարև, ես լավ եմ։"
```

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Router |
| Realtime | WebRTC (peer-to-peer media), Socket.IO (signaling, presence, translation stream) |
| Backend | Node.js, Express, Socket.IO, Prisma ORM, PostgreSQL |
| Speech-to-text | Azure AI Speech, streaming with partial and final results |
| Translation | Azure AI Translator (text, v3) |
| Voice (optional) | Azure AI Speech neural TTS |
| Auth | bcrypt password hashes, JWT in an `httpOnly` `SameSite=Lax` cookie |

### Why Azure (verified language support)

Azure's language-support tables were checked against the hard requirement of Armenian and Chinese:

* **Real-time speech-to-text:** `hy-AM` ✅ and `zh-CN` ✅. Most streaming STT vendors do not support Armenian at all.
* **Language identification:** `hy-AM` ✅ and `zh-CN` ✅. This enables the optional auto-detect mode.
* **Translator:** `hy` ✅ and `zh-Hans` ✅.
* **Neural voices:** `hy-AM-AnahitNeural` / `hy-AM-HaykNeural` and `zh-CN-XiaoxiaoNeural` ✅.

In the JavaScript SDK, continuous language ID works for speech-to-text but **not** for the combined speech-translation API. The pipeline is therefore split into two steps, STT followed by text translation. This also lets the listener change their target language mid-call without restarting recognition.

The providers sit behind interfaces ([`server/src/translation/types.ts`](server/src/translation/types.ts)). To switch vendors, implement `SpeechToTextProvider`, `TranslationProvider` or `TextToSpeechProvider` and register it in [`providers.ts`](server/src/translation/providers.ts).

## Architecture

```
┌──────────── Browser A (hy) ────────────┐                ┌──────────── Browser B (zh) ────────────┐
│ getUserMedia (AEC + NS + AGC)          │◄══ WebRTC ════►│ getUserMedia                           │
│   ├─► RTCPeerConnection  (video+audio) │  DTLS-SRTP P2P │   ├─► RTCPeerConnection                │
│   └─► AudioWorklet → 16 kHz PCM16 ─┐   │  (TURN relay)  │   └─► AudioWorklet → PCM ─┐            │
│ subtitles ◄────────────────────┐   │   │                │ subtitles ◄───────────┐   │            │
└────────────────────────────────┼───┼───┘                └───────────────────────┼───┼────────────┘
                                 │   │ Socket.IO (WSS)                            │   │
┌────────────────────────────────┼───▼────────────── Server ──────────────────────┼───▼────────────┐
│  signaling relay · presence · call state machine (ring timeout, 30 s reconnect grace)           │
│  SpeakerPipeline(A): PCM → Azure STT (hy-AM, streaming) ─partial/final─► Translator (hy→zh-Hans) │
│                      └─► caption{id, original, translated, final} → A (own words) + B (translation)│
│                      └─► [B wants voice] → Azure TTS (zh-CN voice) → mp3 → B                     │
│  SpeakerPipeline(B): PCM → Azure STT (zh-CN) → Translator (zh-Hans→hy) → captions → A (+ B)      │
│  REST: auth · users · contacts · calls · ice-servers · health        PostgreSQL (Prisma)         │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Key design points:

* **Translation is independent of the call.** Media goes peer-to-peer over WebRTC. Translation audio is a separate low-bitrate uplink (16 kHz mono PCM, about 32 KB/s). If translation fails or isn't configured, the call keeps working and the UI shows the translation status.
* **Each listener gets their own language.** A speaker's pipeline translates into the *listener's* `subtitleLanguage`, which it reads fresh for every utterance. Both directions run at the same time as two independent pipelines.
* **Streaming, low latency.** Partial hypotheses go to both participants right away. They are translated at most every 350 ms, and only the latest text is translated. Finals are always translated. The end-of-utterance silence timeout is 600 ms.
* **No duplicate subtitles.** Each utterance has a stable `id`. Partials and the final result share that id and replace each other in place. A partial translation that arrives after its final is dropped on both server and client.
* **No echo or feedback.** The browser applies echo cancellation, noise suppression and AGC. While an AI voice translation plays, the uplink is gated so the synthesized voice isn't re-recognized, and the original voice is ducked to 15% volume.
* **Network resilience.** If the ICE connection drops (`disconnected` for more than 3 s, or `failed`), the caller re-offers with `iceRestart`. If the socket drops, the server keeps the call open for 30 s. The client rejoins, resumes translation and refreshes ICE, and the peer sees "reconnecting…".
* **Security.** API keys stay on the server and are never sent to the browser. Helmet sets a strict CSP. Login and registration are rate-limited. Inputs are validated with zod. Avatar uploads are restricted by type and size and get random file names. TURN credentials are only served to signed-in users. WebRTC media is always encrypted with DTLS-SRTP.

## Project layout

```
shared/        languages.ts (add languages here) · protocol.ts (socket payload types)
  signLanguages.ts · signbridge/   Sign Bridge: recognizer interface + recognizers, phrase assembly, events
server/        Express + Socket.IO + Prisma
  src/routes/        auth, users (profile/avatar/search), contacts, calls (history/stats)
  src/realtime/      socket.ts (signaling, call state, presence, audio ingest)
  src/translation/   pipeline.ts, providers.ts, azure/{speech,translator,tts}.ts
  src/signbridge/    Sign Bridge: composer (glosses → sentence), per-call session, feature flag
  scripts/           test-e2e.ts, test-translation.ts
  tests/             unit + integration tests (npm test)
client/        React app
  src/context/CallContext.tsx   WebRTC + signaling + translation uplink + captions
  public/pcm-worklet.js         mic → 16 kHz PCM16 AudioWorklet
  src/pages/                    Landing, Auth, Dashboard, Contacts, Call, Settings, History, Profile, Pricing
  src/signbridge/               Sign Bridge UI, recognition engine + Web Worker (MediaPipe)
docs/          sign-bridge.md, sign-bridge-manual-test.md
```

## Running locally

Prerequisites: Node.js 20 or later and Docker (for PostgreSQL).

```bash
cp .env.example .env              # then fill in the values (see below)
npm install
npm run db:up                     # starts PostgreSQL in Docker
npm run db:migrate                # creates the tables
npm run dev                       # server :4000 + client :5173
```

Open http://localhost:5173 and sign up as user A. Then open a private window, or another browser, and sign up as user B. As A, go to **Contacts → Find people**, add B, and press the video button.

To test from another device (a phone, a second laptop), you need HTTPS because browsers only allow camera and microphone access on secure origins. See *Deployment*, or use a tunnel such as `cloudflared tunnel --url http://localhost:5173`.

### Activating live translation (required)

Without these keys, video calls still work and the app clearly says translation is unavailable. It never shows fake translations.

1. In the Azure portal, create a **Speech** resource. Copy **Key 1** to `AZURE_SPEECH_KEY` and its **Location/Region** (for example `westeurope`) to `AZURE_SPEECH_REGION`.
2. Create a **Translator** resource. Copy its key to `AZURE_TRANSLATOR_KEY` and its region to `AZURE_TRANSLATOR_REGION` (use `global` if the resource is global).
   A single multi-service **Azure AI services** resource also works. Put the same key and region in both places.
3. Restart the server. The startup log should show `speech-to-text: ready` and `translation: ready`.
4. Verify Armenian ⇄ Chinese end to end:

```bash
npm run test:translation
```

This synthesizes real Armenian and Chinese speech and streams it in real time through the same pipeline a call uses. It then checks for partial and final captions in the right script, plus the voice output, and prints the latency.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `JWT_SECRET` | ✅ (prod) | 32+ random characters |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | for translation | Streaming STT and neural voice |
| `AZURE_TRANSLATOR_KEY`, `AZURE_TRANSLATOR_REGION` | for translation | Text translation |
| `AZURE_TRANSLATOR_ENDPOINT` | no | Defaults to the global endpoint |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | recommended in prod | TURN relay for users behind strict NATs or on mobile networks |
| `CLIENT_ORIGIN` | dev | Vite origin used for CORS |
| `PORT` | no | Default `4000` |
| `SIGN_BRIDGE_ENABLED` | no | Turns on Sign Bridge (off by default). The other `SIGN_BRIDGE_*` variables are described in [docs/sign-bridge.md](docs/sign-bridge.md#enabling-it). |

## Tests

```bash
npm test                  # unit + integration tests (no server or keys needed)
npm run test:e2e          # needs the server running; covers auth, contacts, presence, call flows,
                          # signaling relay, reconnection grace, translation status, history
npm run test:translation  # needs Azure keys; real hy⇄zh, en→hy, ru→zh speech translation
npm run typecheck
```

## Sign Bridge (beta): sign language in calls

Sign Bridge connects a sign language user (Deaf, hard-of-hearing, or anyone who signs) with a person who speaks:

* **Speech → captions.** What the speaking person says appears for the signer as large, adjustable live captions with history, translated into the signer's language.
* **Signing or typing → subtitles + voice.** The signer's browser recognizes signs from the camera, on the device. Only the recognized text is sent, never video. The server turns it into a sentence in the listener's language, which they see as subtitles and can hear. Typing is always available as a fallback.
* Uncertain recognitions are shown to the signer for confirmation or correction before they are sent.

Sign recognition is **experimental**. Today it recognizes 14 static ASL fingerspelling letters, plus a simulated demo mode for testing the flow. A trained model for whole signs can be plugged in behind the `SignRecognizer` interface. Sign Bridge is an assistive tool: for medical, legal and other important conversations, use a qualified human sign language interpreter.

To turn it on: set `SIGN_BRIDGE_ENABLED=true`, run `npm run db:migrate`, and restart. The full guide covers configuration, architecture, privacy, the supported sign languages, how to plug in a model, and the open questions about models and datasets: **[docs/sign-bridge.md](docs/sign-bridge.md)**. Manual test plan: [docs/sign-bridge-manual-test.md](docs/sign-bridge-manual-test.md).

## Deployment

```bash
docker compose --profile app up --build -d    # app + PostgreSQL; migrations run on start
```

In production the server serves the built client from the same origin, so the cookie and WebSocket need no CORS. Put it behind a TLS-terminating reverse proxy. For example, a Caddyfile:

```
talk.example.com {
  reverse_proxy localhost:4000
}
```

Production checklist:

* HTTPS is required for camera and microphone access, and for the `Secure` cookie.
* Run a TURN server (coturn, or a managed service such as Twilio or Cloudflare) and set the `TURN_*` variables. Without TURN, roughly 10–20% of real-world calls can't connect.
* Use a strong `JWT_SECRET`. The server refuses to start in production with a weak one.
* Presence and call state are in memory, which is right for a single node. To scale horizontally, add `@socket.io/redis-adapter` and move `presence.ts` and the call map in `socket.ts` to Redis, with sticky sessions.
* Avatars are stored on local disk (`server/uploads`). In a cloud deployment, move them to object storage.

## Adding a language

Add one entry to [`shared/languages.ts`](shared/languages.ts):

```ts
{ code: 'it', name: 'Italian', nativeName: 'Italiano', flag: '🇮🇹', sttLocale: 'it-IT', translatorCode: 'it', ttsVoice: 'it-IT-ElsaNeural' },
```

Check the locale, translator code and voice against Azure's language-support pages first. The UI, validation, auto-detect candidates and pipeline all pick it up automatically. Auto-detect supports at most 10 candidate languages, so beyond 10 languages, narrow the candidate list in `pipeline.ts`.

## Roadmap hooks already in place

* **Voice translation:** implemented and optional per user, toggled in Settings and during the call.
* **Subscriptions:** `User.plan` (FREE / PRO / TEAM) and a pricing page. Billing (for example Stripe Checkout and a webhook that updates `plan`) is the remaining step.
* **Group calls:** the pipeline is per speaker and fans out to listeners. Supporting groups requires an SFU (such as LiveKit or mediasoup) for media, plus translating one speaker into several listener languages.
