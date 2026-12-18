import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './env.ts';
import { prisma } from './lib/db.ts';
import { errorHandler } from './lib/http.ts';
import { AuthedRequest, requireAuth } from './lib/auth.ts';
import { authRouter } from './routes/auth.ts';
import { usersRouter, UPLOAD_DIR } from './routes/users.ts';
import { contactsRouter } from './routes/contacts.ts';
import { callsRouter } from './routes/calls.ts';
import { cleanupStaleCalls, createRealtime } from './realtime/socket.ts';
import { translationCapabilities } from './translation/providers.ts';
import { featuresFor } from './signbridge/flags.ts';

// Sign Bridge runs MediaPipe (WebAssembly) in the browser. CSP blocks compiling WebAssembly unless
// 'wasm-unsafe-eval' is allowed; it is added only while the feature is enabled. An external asset
// host (SIGN_BRIDGE_ASSET_BASE=https://…) must be allowed for scripts and fetches as well.
const signAssetOrigin = /^https?:\/\//.test(env.signBridge.assetBase) ? new URL(env.signBridge.assetBase).origin : null;
const signScriptSrc = env.signBridge.enabled ? ["'wasm-unsafe-eval'", ...(signAssetOrigin ? [signAssetOrigin] : [])] : [];
const signConnectSrc = env.signBridge.enabled && signAssetOrigin ? [signAssetOrigin] : [];

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...signScriptSrc],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:', ...signConnectSrc],
        workerSrc: ["'self'", 'blob:'],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));

app.get('/api/health', async (_req, res) => {
  const db = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  res.status(db ? 200 : 503).json({ ok: db, db, translation: translationCapabilities() });
});

/** ICE servers for RTCPeerConnection. TURN credentials only go to signed-in users. */
app.get('/api/ice-servers', requireAuth, (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  if (env.turn.urls.length) iceServers.push({ urls: env.turn.urls, username: env.turn.username, credential: env.turn.credential });
  res.json({ iceServers });
});

/** Feature flags for the signed-in user (Sign Bridge rollout). */
app.get('/api/features', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: (req as AuthedRequest).userId }, select: { id: true, email: true } });
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    res.json(featuresFor(user));
  } catch (e) {
    next(e);
  }
});

app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/contacts', contactsRouter);
app.use('/api/calls', callsRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Production: serve the built SPA from the same origin (cookies + WebSocket just work).
const clientDist = path.resolve(import.meta.dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use(errorHandler);

const server = http.createServer(app);
createRealtime(server);

await cleanupStaleCalls().catch((e) => console.error('[startup] database not reachable:', e.message));

server.listen(env.port, () => {
  const t = translationCapabilities();
  console.log(`LinguaBridge server listening on http://localhost:${env.port}`);
  console.log(`  speech-to-text: ${t.speechToText.configured ? 'ready' : 'NOT CONFIGURED'} (${t.speechToText.provider})`);
  console.log(`  translation:    ${t.translation.configured ? 'ready' : 'NOT CONFIGURED'} (${t.translation.provider})`);
  console.log(`  voice (TTS):    ${t.voice.configured ? 'ready' : 'NOT CONFIGURED'} (${t.voice.provider})`);
  console.log(`  sign bridge:    ${env.signBridge.enabled ? `enabled${env.signBridge.users.length ? ` for ${env.signBridge.users.length} user(s)` : ''} (recognizer: ${env.signBridge.recognizer})` : 'disabled (SIGN_BRIDGE_ENABLED)'}`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close();
    void prisma.$disconnect().finally(() => process.exit(0));
  });
}
