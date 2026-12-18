/** In-memory presence registry (single-node). For multi-node, back with Redis + socket.io redis adapter. */
const sockets = new Map<string, Set<string>>();

export function addSocket(userId: string, socketId: string): boolean {
  let set = sockets.get(userId);
  const wasOffline = !set || set.size === 0;
  if (!set) sockets.set(userId, (set = new Set()));
  set.add(socketId);
  return wasOffline;
}

/** Returns true if the user just went offline. */
export function removeSocket(userId: string, socketId: string): boolean {
  const set = sockets.get(userId);
  if (!set) return false;
  set.delete(socketId);
  if (set.size === 0) {
    sockets.delete(userId);
    return true;
  }
  return false;
}

export function isOnline(userId: string): boolean {
  return (sockets.get(userId)?.size ?? 0) > 0;
}
