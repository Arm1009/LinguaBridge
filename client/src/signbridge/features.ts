import { useEffect, useState } from 'react';
import type { Features } from '@shared/protocol';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export const FEATURES_OFF: Features = {
  signBridge: { enabled: false, recognizer: 'auto', fps: 15, assetBase: '/mediapipe', translation: false, llm: false, voice: false },
};

let cache: { userId: string; promise: Promise<Features> } | null = null;

/** Runtime feature flags for the signed-in user. Everything is off until the server says otherwise. */
export function useFeatures(): Features {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [features, setFeatures] = useState<Features>(FEATURES_OFF);

  useEffect(() => {
    if (!userId) {
      setFeatures(FEATURES_OFF);
      return;
    }
    if (!cache || cache.userId !== userId) {
      const promise = api.get<Features>('/api/features').catch(() => {
        cache = null; // retry on the next mount
        return FEATURES_OFF;
      });
      cache = { userId, promise };
    }
    let alive = true;
    void cache.promise.then((f) => alive && setFeatures(f));
    return () => {
      alive = false;
    };
  }, [userId]);

  return features;
}
