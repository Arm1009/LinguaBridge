function optional(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

const isProd = process.env.NODE_ENV === 'production';

const jwtSecret = optional('JWT_SECRET');
if (!jwtSecret || (isProd && (jwtSecret.length < 32 || jwtSecret.startsWith('change-me')))) {
  if (isProd) throw new Error('JWT_SECRET must be set to a long random value in production');
  console.warn('[env] JWT_SECRET missing or weak — using an insecure development secret');
}

export const env = {
  isProd,
  port: Number(optional('PORT') ?? 4000),
  jwtSecret: jwtSecret ?? 'dev-insecure-secret-do-not-use-in-production',
  clientOrigin: optional('CLIENT_ORIGIN') ?? 'http://localhost:5173',
  azure: {
    speechKey: optional('AZURE_SPEECH_KEY'),
    speechRegion: optional('AZURE_SPEECH_REGION'),
    translatorKey: optional('AZURE_TRANSLATOR_KEY'),
    translatorRegion: optional('AZURE_TRANSLATOR_REGION'),
    translatorEndpoint: optional('AZURE_TRANSLATOR_ENDPOINT') ?? 'https://api.cognitive.microsofttranslator.com',
  },
  anthropic: {
    /** Optional: when set, final sentences are translated by Claude (Azure stays the fallback). */
    apiKey: optional('ANTHROPIC_API_KEY'),
  },
  gemini: {
    /** Optional (free tier at aistudio.google.com): used for final sentences when no Anthropic key is set. */
    apiKey: optional('GEMINI_API_KEY'),
    // Fast and accurate for live captions (~1 s per sentence); larger "flash" models think too long for live use.
    model: optional('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite',
  },
  turn: {
    urls: (optional('TURN_URLS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    username: optional('TURN_USERNAME'),
    credential: optional('TURN_CREDENTIAL'),
  },
  signBridge: {
    /** Feature flag. Off by default: without it nothing Sign Bridge-related is shown or accepted. */
    enabled: /^(1|true|yes|on)$/i.test(optional('SIGN_BRIDGE_ENABLED') ?? ''),
    /** Optional gradual rollout: comma-separated user ids or emails. Empty = everyone (when enabled). */
    users: (optional('SIGN_BRIDGE_USERS') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    /** 'auto' | 'mock' | recognizer id. 'mock' runs the simulated demo recognizer. */
    recognizer: optional('SIGN_BRIDGE_RECOGNIZER') ?? 'auto',
    fps: Math.min(30, Math.max(5, Number(optional('SIGN_BRIDGE_FPS') ?? 15) || 15)),
    /** Where the browser loads MediaPipe WASM and models from. Same origin by default. */
    assetBase: (optional('SIGN_BRIDGE_ASSET_BASE') ?? '/mediapipe').replace(/\/$/, ''),
    /** How long the final sentence may wait for the LLM before the faster machine-translation draft is used.
     *  Kept short so the listener hears the phrase within ~2 s of it ending. */
    llmBudgetMs: Math.max(300, Number(optional('SIGN_BRIDGE_LLM_BUDGET_MS') ?? 1200) || 1200),
  },
};
