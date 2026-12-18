# Sign Bridge: manual test on two devices

Use two real devices (for example a laptop and a phone, or two laptops), each with a camera. Mark each step ✅ / ❌ and note the browser and device.

## Setup

- [ ] `.env`: `SIGN_BRIDGE_ENABLED=true`, Azure Speech + Translator keys, optionally `ANTHROPIC_API_KEY`.
- [ ] `npm run db:migrate`, then `npm run dev`. The log shows `sign bridge: enabled (recognizer: auto)`, and `client/public/mediapipe/` contains `wasm/` and `models/`.
- [ ] HTTPS reachable from both devices (camera access needs it), for example `cloudflared tunnel --url http://localhost:5173`.
- [ ] User **A** (signer): Settings → Sign Bridge → "I use sign language" on, sign language **ASL**, "Show me translations in" = Russian.
- [ ] User **B** (speaker): spoken language English, subtitles in English, voice translation **on**.
- [ ] A and B are contacts. Open the browser console on both devices and keep it visible: **no new errors** throughout the test.

Run the whole list twice: once with `SIGN_BRIDGE_RECOGNIZER=mock` (demo, reproducible) and once with `auto` (real letters).

## 1. Starting the call

- [ ] A calls B; B answers. Video and audio work both ways as before.
- [ ] B's top bar shows "A uses American Sign Language (ASL)".
- [ ] A sees the consent card before any recognition starts. "Not now (I will type)" leaves recognition off, and typing still works. "Turn on recognition" starts it.
- [ ] While recognition runs, A's top bar shows "Recognizing signs on this device" with a pause button.
- [ ] Browser devtools → Network on A: while signing, no video or image uploads go to the server. Only `bridge` socket messages carrying short text.

## 2. A → B (signing)

**Demo recognizer (`mock`):** raise one hand and hold it about 0.5 s, lower it, and repeat. Each raise produces the next word of the script.

- [ ] A sees the phrase building up ("Recognizing: HELLO HOW …").
- [ ] B sees a tentative subtitle over A's video while A signs (gloss, then a draft translation).
- [ ] When the script reaches END, or A lowers their hands for about 1 s, or presses "Send now", B sees the final sentence in English **within 2 s** and hears it.
- [ ] Measure with a stopwatch, or a screen recording of both screens: _____ s.
- [ ] B's transcript (side panel) contains the phrase, attributed to A, with a time.
- [ ] **Low confidence:** the third demo phrase contains `NAME(?)`. A sees "Not sure this was recognized correctly". B sees only the tentative subtitle: no final line, nothing spoken.
  - [ ] "Correct" opens an editable field prefilled with the phrase. A corrects it and sends; B receives the corrected text.
  - [ ] Repeat with "Send as is": B sees it marked "low confidence".
  - [ ] Repeat with "Discard": B's tentative subtitle disappears.

**Real recognizer (`auto`, ASL letters):** fingerspell H, I (hold each letter about 0.3 s; change shape or drop the hand between letters), then hold up **two open hands** to end the phrase.

- [ ] A sees "fs-HI", or the letters as they come. B gets a sentence such as "Hi". Note how often letters are missed or wrong: ______.
- [ ] Try A, B, C, D, F, I, L, O, S, U, V, W, Y in good light. Note the problem letters: ______. (This is the experimental part; report results honestly.)

## 3. B → A (speech)

- [ ] B speaks a sentence in English. A sees it **in Russian** in the Sign Bridge panel, large, **within 2 s** of B finishing. Measured: _____ s.
- [ ] The partial text updates live while B speaks and is replaced in place by the final; no duplicate lines.
- [ ] The original English is shown under the translation (if "Show original" is on).
- [ ] History scrolls; older lines stay readable.
- [ ] A− / A+ change the caption size (100%–250%). The size persists after a page reload.

## 4. Typing (fallback)

- [ ] A types "Can you hear me?" and presses Enter. B sees it translated and hears it, marked "typed".
- [ ] Typing works with recognition paused, with the camera off, and for a sign language without a model (switch A to BSL in the call settings: the panel says there is no model yet; typing still works).

## 5. Privacy and control

- [ ] The pause button stops recognition immediately (the indicator changes to "paused"). Resume works.
- [ ] Turning A's camera off pauses recognition with "Camera is off". Turning it back on resumes.
- [ ] Switching A's tab to the background stops processing (CPU drops); returning resumes it.
- [ ] A turns "I use sign language" off during the call. A's microphone is transcribed again for B, and B's top bar goes back to the normal status.

## 6. Robustness

- [ ] **Poor lighting:** dim the room. After a few seconds A sees "It is too dark for reliable recognition".
- [ ] **Camera taken / unplugged** (USB camera): A sees "The camera stopped…". The call continues.
- [ ] **Camera permission denied** (reset the site permission, then rejoin): there is a clear message, and typing still works.
- [ ] **Weak device:** on an old phone or with CPU throttling in devtools (6×), A sees "Your device is busy…". The call video stays smooth.
- [ ] **Network drop:** turn Wi-Fi off and on for 5 s on A. The call rejoins and signing still reaches B afterwards.

## 7. Accessibility

- [ ] Keyboard only: open the panel (Hand button), reach the font buttons, the review card buttons, and the text field. Focus is always visible.
- [ ] Screen reader (NVDA/VoiceOver): new final lines are announced once; partial updates are not read out repeatedly.
- [ ] Light and dark theme: caption text has high contrast in both.
- [ ] With "reduce motion" on in the OS: no animations in the panel.
- [ ] Wording check: the UI says "Deaf and hard-of-hearing" / "sign language user", never "deaf-mute". The interpreter disclaimer is visible in the panel and in Settings.

## 8. Feature flag off

- [ ] `SIGN_BRIDGE_ENABLED=false`, restart. There is no Sign Bridge card in Settings, no Hand button, and no panel in calls.
- [ ] A user whose stored `signMode` is true still has a normal call: their microphone is transcribed and B sees normal subtitles.
- [ ] The CSP response header contains no `'wasm-unsafe-eval'`.
- [ ] `npm run test:e2e` passes.

## Result

| Check | Result | Notes |
|---|---|---|
| A → B, phrase end → B sees and hears it (≤ 2 s) | | |
| B → A, end of speech → A sees caption (≤ 2 s) | | |
| Low confidence → review → correct/type | | |
| Flag off → normal calls unaffected | | |
| No new console errors | | |
