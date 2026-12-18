/** Sign Bridge rollout rule. Pure, so it is unit-tested without loading the server's env or providers. */
export interface SignBridgeFlagConfig {
  enabled: boolean;
  /** Lower-cased user ids or emails. Empty = everyone. */
  users: string[];
}

export function isSignBridgeEnabled(cfg: SignBridgeFlagConfig, user: { id: string; email?: string | null }): boolean {
  if (!cfg.enabled) return false;
  if (cfg.users.length === 0) return true;
  return cfg.users.includes(user.id.toLowerCase()) || (!!user.email && cfg.users.includes(user.email.toLowerCase()));
}
