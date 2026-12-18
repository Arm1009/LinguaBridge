import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { z } from 'zod';
import type { CallStatus } from '@prisma/client';
import { prisma } from '../lib/db.ts';
import { AUTH_COOKIE, verifyToken } from '../lib/auth.ts';
import { env } from '../env.ts';
import { toPublicUser } from '../lib/serialize.ts';
import { addSocket, isOnline, removeSocket } from './presence.ts';
import { SpeakerPipeline } from '../translation/pipeline.ts';
import { translator, tts } from '../translation/providers.ts';
import { activeLlm } from '../translation/llm.ts';
import { createSignComposer } from '../signbridge/composer.ts';
import { SignSession } from '../signbridge/session.ts';
import { signBridgeEnabledFor } from '../signbridge/flags.ts';
import { isLanguageCode, VOICE_GENDERS } from '../../../shared/languages.ts';
import { DEFAULT_SIGN_LANGUAGE, isSignLanguageCode } from '../../../shared/signLanguages.ts';
import { BRIDGE_EVENT, parseClientSignEvent, speechEventFromCaption } from '../../../shared/signbridge/events.ts';
import type { CallEndReason, CallSettings, PublicUser, SignalData } from '../../../shared/protocol.ts';

const RING_TIMEOUT_MS = 45_000;
const RECONNECT_GRACE_MS = 30_000;

interface Participant {
  userId: string;
  user: PublicUser;
  socketId: string | null;
  settings: CallSettings;
  pipeline: SpeakerPipeline | null;
  graceTimer: NodeJS.Timeout | null;
  /** Sign Bridge is enabled for this user (feature flag + rollout list). */
  signAllowed: boolean;
  sign: SignSession | null;
}

interface LiveCall {
  id: string;
  state: 'ringing' | 'active';
  caller: Participant;
  callee: Participant;
  answeredAt: Date | null;
  ringTimer: NodeJS.Timeout | null;
}

const calls = new Map<string, LiveCall>();
const userCall = new Map<string, string>(); // userId → callId (one call at a time)

const settingsSchema = z.object({
  spokenLanguage: z.string().refine((v) => v === 'auto' || isLanguageCode(v), 'Unsupported language'),
  subtitleLanguage: z.string().refine(isLanguageCode, 'Unsupported language'),
  voiceTranslation: z.boolean(),
  // Default keeps clients that loaded the page before this setting existed working.
  voiceGender: z.enum(VOICE_GENDERS as ['female', 'male']).default('female'),
  // Sign Bridge (optional: older clients don't send them).
  signMode: z.boolean().default(false),
  signLanguage: z.string().refine(isSignLanguageCode, 'Unsupported sign language').default(DEFAULT_SIGN_LANGUAGE),
});

/** Sign Bridge events per socket: at most this many within the window (partials come a few per second). */
const BRIDGE_RATE = { max: 40, windowMs: 5_000 };

const signComposer = createSignComposer({ llm: activeLlm, translator, llmBudgetMs: env.signBridge.llmBudgetMs });

/** This participant communicates in a sign language right now (and is allowed to). */
const signing = (p: Participant) => p.signAllowed && !!p.settings.signMode;

/** Sign mode only for users the feature is enabled for, so the peer never sees a sign UI otherwise. */
const allowedSettings = (settings: CallSettings, allowed: boolean): CallSettings => ({ ...settings, signMode: allowed && !!settings.signMode });

type Ack = (res: Record<string, unknown>) => void;
const safeAck = (ack: unknown): Ack => (typeof ack === 'function' ? (ack as Ack) : () => {});

export function createRealtime(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.clientOrigin, credentials: true },
    maxHttpBufferSize: 1e6,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  // ── Auth: same httpOnly JWT cookie as the REST API ─────────────────────
  io.use(async (socket, next) => {
    const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
    const userId = verifyToken(cookies[AUTH_COOKIE]);
    if (!userId) return next(new Error('unauthorized'));
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, avatarUrl: true, nativeLanguage: true } }).catch(() => null);
    if (!user) return next(new Error('unauthorized'));
    socket.data.userId = user.id;
    socket.data.user = toPublicUser(user);
    socket.data.signAllowed = signBridgeEnabledFor(user);
    next();
  });

  const room = (userId: string) => `user:${userId}`;
  const peerOf = (call: LiveCall, userId: string) => (call.caller.userId === userId ? call.callee : call.caller);
  const selfOf = (call: LiveCall, userId: string) => (call.caller.userId === userId ? call.caller : call.callee);
  const toSocket = (p: Participant, ev: string, payload: unknown) => {
    if (p.socketId) io.to(p.socketId).emit(ev, payload);
  };

  async function broadcastPresence(userId: string, online: boolean) {
    const watchers = await prisma.contact.findMany({ where: { contactId: userId }, select: { ownerId: true } });
    for (const w of watchers) io.to(room(w.ownerId)).emit('presence', { userId, online });
  }

  function stopPipeline(p: Participant) {
    void p.pipeline?.stop();
    p.pipeline = null;
  }

  function stopSign(p: Participant) {
    p.sign?.stop();
    p.sign = null;
  }

  /** Sign Bridge is on in this call: at least one participant signs. */
  const bridgeActive = (call: LiveCall) => signing(call.caller) || signing(call.callee);

  function startSign(call: LiveCall, signer: Participant): SignSession {
    const listener = peerOf(call, signer.userId);
    signer.sign = new SignSession(
      {
        speakerId: signer.userId,
        getSpeakerSettings: () => signer.settings,
        getListenerSettings: () => listener.settings,
        emitBridge: (ev) => {
          toSocket(signer, BRIDGE_EVENT, ev);
          toSocket(listener, BRIDGE_EVENT, ev);
        },
        emitCaption: (c) => {
          toSocket(signer, 'caption', c);
          toSocket(listener, 'caption', c);
        },
        emitVoice: (captionId, audio) => toSocket(listener, 'voice', { captionId, audio }),
      },
      { composer: signComposer, tts },
    );
    return signer.sign;
  }

  function startPipeline(call: LiveCall, speaker: Participant) {
    stopPipeline(speaker);
    const listener = peerOf(call, speaker.userId);
    const pipeline = new SpeakerPipeline({
      speakerId: speaker.userId,
      getSpeakerSettings: () => speaker.settings,
      getListenerSettings: () => listener.settings,
      emitCaption: (c) => {
        toSocket(speaker, 'caption', c);
        toSocket(listener, 'caption', c);
        // Sign Bridge: the same utterance as a speech.partial / speech.final event.
        if (bridgeActive(call)) {
          const ev = speechEventFromCaption(c);
          toSocket(speaker, BRIDGE_EVENT, ev);
          toSocket(listener, BRIDGE_EVENT, ev);
        }
      },
      emitVoice: (captionId, audio) => toSocket(listener, 'voice', { captionId, audio }),
      emitStatus: (state, message) => {
        const status = { userId: speaker.userId, state, message };
        toSocket(speaker, 'translation:status', status);
        toSocket(listener, 'translation:status', status);
      },
    });
    speaker.pipeline = pipeline;
    pipeline.start();
  }

  async function endCall(call: LiveCall, reason: CallEndReason) {
    if (!calls.has(call.id)) return;
    calls.delete(call.id);
    for (const p of [call.caller, call.callee]) {
      if (userCall.get(p.userId) === call.id) userCall.delete(p.userId);
      if (p.graceTimer) clearTimeout(p.graceTimer);
      stopPipeline(p);
      stopSign(p);
      io.to(room(p.userId)).emit('call:ended', { callId: call.id, reason });
    }
    if (call.ringTimer) clearTimeout(call.ringTimer);

    const status: CallStatus =
      reason === 'declined' ? 'DECLINED'
      : reason === 'timeout' ? 'MISSED'
      : reason === 'error' ? 'FAILED'
      : call.answeredAt ? 'COMPLETED'
      : 'CANCELED';
    const endedAt = new Date();
    await prisma.call
      .update({
        where: { id: call.id },
        data: { status, endedAt, durationSec: call.answeredAt ? Math.round((endedAt.getTime() - call.answeredAt.getTime()) / 1000) : null },
      })
      .catch((e) => console.error('[calls] failed to persist call end', e));
  }

  io.on('connection', (socket: Socket) => {
    const userId: string = socket.data.userId;
    const me: PublicUser = socket.data.user;
    socket.join(room(userId));
    if (addSocket(userId, socket.id)) void broadcastPresence(userId, true).catch(() => {});

    const myCall = (callId: unknown): LiveCall | null => {
      const call = typeof callId === 'string' ? calls.get(callId) : undefined;
      return call && (call.caller.userId === userId || call.callee.userId === userId) ? call : null;
    };

    // ── Call setup ─────────────────────────────────────────────────────
    socket.on('call:invite', async (payload, ackFn) => {
      const ack = safeAck(ackFn);
      try {
        const { calleeId, settings } = z.object({ calleeId: z.string(), settings: settingsSchema }).parse(payload);
        if (calleeId === userId) return ack({ error: "You can't call yourself" });
        if (userCall.has(userId)) return ack({ error: 'You are already in a call' });
        const callee = await prisma.user.findUnique({
          where: { id: calleeId },
          select: { id: true, email: true, name: true, avatarUrl: true, nativeLanguage: true, subtitleLanguage: true, voiceTranslation: true, voiceGender: true, signMode: true, signLanguage: true },
        });
        if (!callee) return ack({ error: 'User not found' });
        if (!isOnline(calleeId)) return ack({ error: `${callee.name} is offline` });
        if (userCall.has(calleeId)) return ack({ error: `${callee.name} is on another call` });

        const record = await prisma.call.create({
          data: { callerId: userId, calleeId, callerLanguage: settings.spokenLanguage === 'auto' ? null : settings.spokenLanguage },
        });
        const call: LiveCall = {
          id: record.id,
          state: 'ringing',
          answeredAt: null,
          ringTimer: null,
          caller: {
            userId,
            user: me,
            socketId: socket.id,
            settings: allowedSettings(settings, socket.data.signAllowed === true),
            pipeline: null,
            graceTimer: null,
            signAllowed: socket.data.signAllowed === true,
            sign: null,
          },
          callee: {
            userId: calleeId,
            user: toPublicUser(callee),
            socketId: null,
            // Provisional until the callee accepts with their own settings.
            settings: {
              spokenLanguage: callee.nativeLanguage,
              subtitleLanguage: callee.subtitleLanguage,
              voiceTranslation: callee.voiceTranslation,
              voiceGender: callee.voiceGender === 'male' ? 'male' : 'female',
              signMode: callee.signMode && signBridgeEnabledFor(callee),
              signLanguage: isSignLanguageCode(callee.signLanguage) ? callee.signLanguage : DEFAULT_SIGN_LANGUAGE,
            },
            pipeline: null,
            graceTimer: null,
            signAllowed: signBridgeEnabledFor(callee),
            sign: null,
          },
        };
        calls.set(call.id, call);
        userCall.set(userId, call.id);
        userCall.set(calleeId, call.id);
        call.ringTimer = setTimeout(() => void endCall(call, 'timeout'), RING_TIMEOUT_MS);
        io.to(room(calleeId)).emit('call:incoming', { callId: call.id, from: me });
        ack({ callId: call.id, peer: call.callee.user });
      } catch (e) {
        ack({ error: e instanceof z.ZodError ? e.issues[0]?.message : 'Could not start call' });
      }
    });

    socket.on('call:accept', async (payload, ackFn) => {
      const ack = safeAck(ackFn);
      const parsed = z.object({ callId: z.string(), settings: settingsSchema }).safeParse(payload);
      if (!parsed.success) return ack({ error: 'Invalid request' });
      const call = myCall(parsed.data.callId);
      if (!call || call.callee.userId !== userId) return ack({ error: 'Call no longer available' });
      if (call.state !== 'ringing') return ack({ error: 'Call already answered' });
      if (call.ringTimer) clearTimeout(call.ringTimer);
      call.state = 'active';
      call.answeredAt = new Date();
      call.callee.socketId = socket.id;
      call.callee.settings = allowedSettings(parsed.data.settings, call.callee.signAllowed);
      // Other tabs/devices of the callee stop ringing.
      socket.to(room(userId)).emit('call:handled-elsewhere', { callId: call.id });
      toSocket(call.caller, 'call:accepted', { callId: call.id, peerSettings: call.callee.settings });
      ack({ ok: true, peer: call.caller.user, peerSettings: call.caller.settings });
      await prisma.call
        .update({ where: { id: call.id }, data: { status: 'ACTIVE', answeredAt: call.answeredAt, calleeLanguage: parsed.data.settings.spokenLanguage === 'auto' ? null : parsed.data.settings.spokenLanguage } })
        .catch(() => {});
    });

    socket.on('call:decline', ({ callId } = {}) => {
      const call = myCall(callId);
      if (call && call.state === 'ringing' && call.callee.userId === userId) void endCall(call, 'declined');
    });

    socket.on('call:end', ({ callId } = {}) => {
      const call = myCall(callId);
      if (call) void endCall(call, call.state === 'ringing' ? 'canceled' : 'hangup');
    });

    /** Resume a call after a socket reconnect (network blip, tab reload). */
    socket.on('call:rejoin', ({ callId, fresh } = {}, ackFn) => {
      const ack = safeAck(ackFn);
      const call = myCall(callId);
      if (!call || call.state !== 'active') return ack({ error: 'Call has ended' });
      const self = selfOf(call, userId);
      const peer = peerOf(call, userId);
      self.socketId = socket.id;
      if (self.graceTimer) {
        clearTimeout(self.graceTimer);
        self.graceTimer = null;
      }
      // `fresh`: the peer reloaded the page and lost its RTCPeerConnection, so the other side must build a new one.
      toSocket(peer, 'call:peer-reconnected', { callId: call.id, fresh: fresh === true });
      ack({ ok: true, role: call.caller.userId === userId ? 'caller' : 'callee', peer: peer.user, peerSettings: peer.settings });
    });

    // ── WebRTC signaling relay ───────────────────────────────────────────
    socket.on('rtc:signal', ({ callId, data }: { callId?: string; data?: SignalData } = {}) => {
      const call = myCall(callId);
      if (!call || call.state !== 'active' || !data || typeof data !== 'object') return;
      const self = selfOf(call, userId);
      if (self.socketId !== socket.id) return;
      toSocket(peerOf(call, userId), 'rtc:signal', { callId: call.id, data });
    });

    socket.on('call:settings', (payload) => {
      const parsed = z.object({ callId: z.string(), settings: settingsSchema }).safeParse(payload);
      if (!parsed.success) return;
      const call = myCall(parsed.data.callId);
      if (!call) return;
      const self = selfOf(call, userId);
      const spokenChanged = self.settings.spokenLanguage !== parsed.data.settings.spokenLanguage;
      const wasSigning = signing(self);
      self.settings = allowedSettings(parsed.data.settings, self.signAllowed);
      toSocket(peerOf(call, userId), 'call:peer-settings', { callId: call.id, settings: self.settings });
      if (signing(self)) {
        // A signer's microphone is not transcribed; their messages arrive as `bridge` events.
        stopPipeline(self);
      } else {
        if (wasSigning) stopSign(self);
        if (spokenChanged) self.pipeline?.restart();
      }
    });

    // ── Sign Bridge: text from the signer's device (never video) ─────────
    let bridgeWindowStart = 0;
    let bridgeCount = 0;
    socket.on(BRIDGE_EVENT, (payload: unknown) => {
      const id = userCall.get(userId);
      const call = id ? calls.get(id) : undefined;
      if (!call || call.state !== 'active') return;
      const self = selfOf(call, userId);
      if (self.socketId !== socket.id || !signing(self)) return;
      const now = Date.now();
      if (now - bridgeWindowStart > BRIDGE_RATE.windowMs) {
        bridgeWindowStart = now;
        bridgeCount = 0;
      }
      if (++bridgeCount > BRIDGE_RATE.max) return;
      const parsed = parseClientSignEvent(payload);
      if (!parsed.ok) return;
      (self.sign ?? startSign(call, self)).handle(parsed.event);
    });

    // ── Translation audio ingestion ──────────────────────────────────────
    socket.on('stt:start', ({ callId } = {}) => {
      const call = myCall(callId);
      if (!call || call.state !== 'active') return;
      const self = selfOf(call, userId);
      if (self.socketId !== socket.id || signing(self)) return;
      startPipeline(call, self);
    });

    socket.on('stt:audio', (callId: unknown, chunk: unknown) => {
      if (!Buffer.isBuffer(chunk) || chunk.length > 64_000) return;
      const id = userCall.get(userId);
      if (!id || id !== callId) return;
      const call = calls.get(id);
      const self = call && selfOf(call, userId);
      if (self && self.socketId === socket.id) self.pipeline?.pushAudio(chunk);
    });

    socket.on('stt:pause', ({ callId, paused } = {}) => {
      const call = myCall(callId);
      if (call) selfOf(call, userId).pipeline?.setPaused(!!paused);
    });

    socket.on('stt:stop', ({ callId } = {}) => {
      const call = myCall(callId);
      if (call) stopPipeline(selfOf(call, userId));
    });

    // ── Disconnect / reconnection grace ──────────────────────────────────
    socket.on('disconnect', (reason) => {
      console.log(`[socket] ${me.name} (${socket.id}) disconnected: ${reason}`);
      const id = userCall.get(userId);
      const call = id ? calls.get(id) : undefined;
      if (call) {
        const self = selfOf(call, userId);
        if (self.socketId === socket.id) {
          if (call.state === 'ringing') {
            if (call.caller.userId === userId) void endCall(call, 'canceled');
          } else {
            self.socketId = null;
            stopPipeline(self);
            stopSign(self);
            toSocket(peerOf(call, userId), 'call:peer-reconnecting', { callId: call.id });
            self.graceTimer = setTimeout(() => void endCall(call, 'peer-lost'), RECONNECT_GRACE_MS);
          }
        }
      }
      if (removeSocket(userId, socket.id)) {
        void prisma.user.update({ where: { id: userId }, data: { lastSeenAt: new Date() } }).catch(() => {});
        void broadcastPresence(userId, false).catch(() => {});
      }
    });
  });

  return io;
}

/** Mark calls left RINGING/ACTIVE by a previous process (crash/restart) as failed. */
export async function cleanupStaleCalls() {
  await prisma.call.updateMany({ where: { status: { in: ['RINGING', 'ACTIVE'] } }, data: { status: 'FAILED', endedAt: new Date() } });
}
