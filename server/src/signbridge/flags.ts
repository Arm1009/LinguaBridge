import { env } from '../env.ts';
import type { Features } from '../../../shared/protocol.ts';
import { translator, tts } from '../translation/providers.ts';
import { CONTEXTUAL_TRANSLATORS } from '../translation/llm.ts';
import { isSignBridgeEnabled } from './rollout.ts';

export { isSignBridgeEnabled };

export function signBridgeEnabledFor(user: { id: string; email?: string | null }): boolean {
  return isSignBridgeEnabled(env.signBridge, user);
}

export function featuresFor(user: { id: string; email?: string | null }): Features {
  const llm = CONTEXTUAL_TRANSLATORS.some((t) => t.isConfigured());
  return {
    signBridge: {
      enabled: signBridgeEnabledFor(user),
      recognizer: env.signBridge.recognizer,
      fps: env.signBridge.fps,
      assetBase: env.signBridge.assetBase,
      translation: translator.isConfigured() || llm,
      llm,
      voice: tts.isConfigured(),
    },
  };
}
