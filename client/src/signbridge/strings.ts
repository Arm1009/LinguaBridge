/**
 * Sign Bridge UI text, kept in one place (the app has no i18n framework yet; this is the file to
 * localize). Terminology: "Deaf or hard-of-hearing", "sign language user". Never "deaf-mute".
 */
export const S = {
  title: 'Sign Bridge',
  beta: 'Beta',
  disclaimer:
    'Sign Bridge is an assistive tool. Automatic sign recognition is experimental and makes mistakes. For important conversations (medical, legal, financial) please use a qualified human sign language interpreter.',

  // Settings
  settingsIntro: 'For Deaf and hard-of-hearing people and other sign language users. During calls, the other person\'s speech appears as large live captions, and what you sign or type reaches them as subtitles and, if they wish, a voice.',
  iUseSignLanguage: 'I use sign language',
  iUseSignLanguageHint: 'Your microphone is not transcribed while this is on. You can still type at any time.',
  mySignLanguage: 'My sign language',
  writtenLanguageNote: (lang: string) => `Captions you read and messages you type use ${lang} (set under "Show me translations in").`,
  captionSize: 'Caption text size',
  smaller: 'Smaller caption text',
  larger: 'Larger caption text',
  recognitionAvailable: (desc: string) => `Automatic recognition: ${desc}`,
  recognitionUnavailable: 'No recognition model for this sign language yet. You can type your messages; you will still read live captions.',
  demoMode: 'Demo mode: recognition is simulated by the server configuration. It does not understand real signs.',

  // Call
  panelToggle: 'Sign Bridge panel',
  peerSigns: (name: string, lang: string) => `${name} uses ${lang}`,
  you: 'You',
  shownTo: (name: string) => `${name} sees:`,
  typed: 'typed',
  signed: 'signed',
  spoken: 'spoken',
  lowConfidence: 'low confidence',
  translating: 'translating…',
  signing: 'signing…',
  speaking: 'speaking…',
  emptyLog: 'The conversation will appear here: what you sign or type, and live captions of what the other person says.',
  emptyLogListener: (name: string) => `${name} communicates in sign language. Their phrases appear here and as subtitles; just speak normally.`,
  noTranslation: 'Translation is not configured on the server: messages are shown untranslated.',

  // Recognition status
  consentTitle: 'Turn on sign recognition?',
  consentBody:
    'Your camera image is analyzed only on this device. The video is never sent to a server for recognition: only the recognized words leave your device. You can pause it at any time.',
  consentAccept: 'Turn on recognition',
  consentDecline: 'Not now (I will type)',
  recognizing: 'Recognizing signs on this device',
  recognitionLoading: 'Starting sign recognition…',
  recognitionPaused: 'Sign recognition paused',
  recognitionOff: 'Sign recognition off',
  pause: 'Pause recognition',
  resume: 'Resume recognition',
  turnOn: 'Turn on recognition',
  cameraOff: 'Camera is off: recognition is paused. Turn the camera on, or type.',
  noCamera: 'No camera available: type your messages instead.',
  cameraLost: 'The camera stopped. Check that no other app is using it, then turn the camera off and on again.',
  cameraMuted: 'The camera is not sending images right now.',
  lowLight: 'It is too dark for reliable recognition. Add light in front of you.',
  reducedLoad: 'Your device is busy: recognition was reduced to keep the call smooth.',
  overloaded: 'This device is too slow for live recognition. Typing will work better.',
  assetsMissing: 'Recognition model files are missing on the server (run "npm run signbridge:assets" in client/).',
  initFailed: 'Sign recognition could not start in this browser.',
  unsupported: 'No recognition model for this sign language yet. Type your messages; captions still work.',
  simulated: 'simulated',

  // Live phrase / review
  live: 'Recognizing',
  sendNow: 'Send now',
  reviewTitle: 'Not sure this was recognized correctly',
  reviewBody: 'Check it before it is sent. Uncertain signs are marked (?).',
  sendAnyway: 'Send as is',
  edit: 'Correct',
  discard: 'Discard',
  correctionLabel: 'What did you mean?',
  sendCorrection: 'Send correction',
  cancel: 'Cancel',

  // Composer
  typeLabel: 'Type a message',
  typePlaceholder: 'Type instead of signing…',
  send: 'Send',
} as const;
