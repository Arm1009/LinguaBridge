import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';

interface SocketValue {
  socket: Socket | null;
  connected: boolean;
  /** Live presence overrides received since page load (userId → online). */
  presence: Record<string, boolean>;
}

const SocketContext = createContext<SocketValue>({ socket: null, connected: false, presence: {} });

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!user) return;
    const s = io({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
    });
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('presence', ({ userId, online }: { userId: string; online: boolean }) => setPresence((p) => ({ ...p, [userId]: online })));
    setSocket(s);
    return () => {
      s.removeAllListeners();
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <SocketContext.Provider value={{ socket, connected, presence }}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

/** Resolve a user's online status using live presence when available. */
export function useOnline(userId: string, initial?: boolean) {
  const { presence } = useSocket();
  return presence[userId] ?? !!initial;
}
