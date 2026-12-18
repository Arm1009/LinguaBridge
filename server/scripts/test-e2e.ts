/**
 * End-to-end test against a running server (default http://localhost:4000):
 * two users (Armenian speaker + Chinese speaker) register, become contacts, see
 * each other's presence, place and answer a call, relay WebRTC signaling, start
 * translation pipelines, hang up and see the call in their history.
 * Sign Bridge: when the server has it enabled, a signer's typed and recognized phrases reach the
 * peer as `bridge` events + captions; when disabled, sign mode is refused and the call is unaffected.
 *
 *   npm run test:e2e            (server must be running: npm run dev)
 *   E2E_URL=https://… npm run test:e2e
 */
import { io, type Socket } from 'socket.io-client';
import assert from 'node:assert/strict';

const BASE = process.env.E2E_URL ?? 'http://localhost:4000';
const stamp = Date.now().toString(36);
let passed = 0;

function step(name: string) {
  passed++;
  console.log(`  ✔ ${name}`);
}

async function http(method: string, path: string, body?: unknown, cookie?: string) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data: data as any, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

function connect(cookie: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { extraHeaders: { Cookie: cookie }, transports: ['websocket'], forceNew: true });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function next<T = any>(s: Socket, ev: string, timeout = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for "${ev}"`)), timeout);
    s.once(ev, (d: T) => {
      clearTimeout(t);
      resolve(d);
    });
  });
}

const emitAck = (s: Socket, ev: string, payload: unknown) => new Promise<any>((r) => s.emit(ev, payload, r));

/** Next event `ev` that matches `pred` (others are skipped). */
function nextWhere<T = any>(s: Socket, ev: string, pred: (d: T) => boolean, timeout = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const on = (d: T) => {
      if (!pred(d)) return;
      clearTimeout(t);
      s.off(ev, on);
      resolve(d);
    };
    const t = setTimeout(() => {
      s.off(ev, on);
      reject(new Error(`timeout waiting for matching "${ev}"`));
    }, timeout);
    s.on(ev, on);
  });
}

async function main() {
  console.log(`E2E against ${BASE}\n`);

  const health = await http('GET', '/api/health');
  assert.equal(health.status, 200, 'health endpoint should be OK (is the DB up?)');
  step(`health OK (translation ready: ${health.data.translation.ready})`);

  // ── Auth ──
  const pw = 'correct-horse-battery';
  const a = await http('POST', '/api/auth/register', { name: 'Anahit Test', email: `anahit-${stamp}@example.test`, password: pw, nativeLanguage: 'hy', subtitleLanguage: 'hy' });
  const b = await http('POST', '/api/auth/register', { name: 'Wei Test', email: `wei-${stamp}@example.test`, password: pw, nativeLanguage: 'zh', subtitleLanguage: 'zh' });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.equal(b.status, 201);
  assert.ok(a.cookie && b.cookie, 'auth cookie set');
  assert.equal(a.data.user.passwordHash, undefined, 'password hash must never be returned');
  step('register two users (hy + zh)');

  const dup = await http('POST', '/api/auth/register', { name: 'Dup', email: `anahit-${stamp}@example.test`, password: pw, nativeLanguage: 'hy', subtitleLanguage: 'hy' });
  assert.equal(dup.status, 409);
  const bad = await http('POST', '/api/auth/login', { email: `anahit-${stamp}@example.test`, password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const badLang = await http('POST', '/api/auth/register', { name: 'X', email: `x-${stamp}@example.test`, password: pw, nativeLanguage: 'xx', subtitleLanguage: 'en' });
  assert.equal(badLang.status, 400);
  step('reject duplicate email, wrong password, unsupported language');

  const login = await http('POST', '/api/auth/login', { email: `anahit-${stamp}@example.test`, password: pw });
  assert.equal(login.status, 200);
  const A = login.cookie!;
  const B = b.cookie!;
  const me = await http('GET', '/api/auth/me', undefined, A);
  assert.equal(me.data.user.nativeLanguage, 'hy');
  assert.equal((await http('GET', '/api/auth/me')).status, 401);
  step('login + session cookie + unauthenticated access rejected');

  const idA = me.data.user.id as string;
  const idB = b.data.user.id as string;

  // ── Profile ──
  const upd = await http('PATCH', '/api/users/me', { bio: 'Բարև', subtitleLanguage: 'hy', voiceTranslation: true }, A);
  assert.equal(upd.data.user.bio, 'Բարև');
  step('update profile & preferences');

  // ── Contacts & presence ──
  const search = await http('GET', `/api/users/search?q=Wei%20Test`, undefined, A);
  assert.ok(search.data.users.some((u: any) => u.id === idB), 'search finds user B');
  assert.equal((await http('POST', '/api/contacts', { userId: idB }, A)).status, 201);
  const contactsB = await http('GET', '/api/contacts', undefined, B);
  assert.ok(contactsB.data.contacts.some((c: any) => c.id === idA), 'contacts are mutual');
  step('search people + add mutual contact');

  const sa = await connect(A);
  const presenceP = next(sa, 'presence');
  const sb = await connect(B);
  const pres = await presenceP;
  assert.deepEqual(pres, { userId: idB, online: true });
  const contactsA = await http('GET', '/api/contacts', undefined, A);
  assert.equal(contactsA.data.contacts.find((c: any) => c.id === idB).online, true);
  step('realtime presence (online)');

  const unauth = io(BASE, { transports: ['websocket'], forceNew: true });
  const err = await next<Error>(unauth, 'connect_error');
  assert.equal(err.message, 'unauthorized');
  unauth.close();
  step('socket rejects unauthenticated connections');

  // ── Call: decline path ──
  const settingsA = { spokenLanguage: 'hy', subtitleLanguage: 'hy', voiceTranslation: false };
  const settingsB = { spokenLanguage: 'zh', subtitleLanguage: 'zh', voiceTranslation: false };
  let incoming = next(sb, 'call:incoming');
  const inv1 = await emitAck(sa, 'call:invite', { calleeId: idB, settings: settingsA });
  assert.ok(inv1.callId, JSON.stringify(inv1));
  assert.equal((await incoming).from.id, idA);
  const ended1 = next(sa, 'call:ended');
  sb.emit('call:decline', { callId: inv1.callId });
  assert.equal((await ended1).reason, 'declined');
  step('call invite → decline');

  // ── Call: full path ──
  incoming = next(sb, 'call:incoming');
  const inv = await emitAck(sa, 'call:invite', { calleeId: idB, settings: settingsA });
  const callId = inv.callId as string;
  await incoming;
  const busy = await emitAck(sb, 'call:invite', { calleeId: idA, settings: settingsB });
  assert.match(busy.error, /already in a call/);
  const acceptedP = next(sa, 'call:accepted');
  const acc = await emitAck(sb, 'call:accept', { callId, settings: settingsB });
  assert.equal(acc.ok, true);
  assert.equal(acc.peerSettings.spokenLanguage, 'hy');
  assert.equal((await acceptedP).peerSettings.spokenLanguage, 'zh');
  step('call invite → accept, both sides receive peer language settings');

  const sigP = next(sb, 'rtc:signal');
  sa.emit('rtc:signal', { callId, data: { type: 'offer', sdp: 'v=0-test' } });
  assert.deepEqual((await sigP).data, { type: 'offer', sdp: 'v=0-test' });
  const sigP2 = next(sa, 'rtc:signal');
  sb.emit('rtc:signal', { callId, data: { type: 'answer', sdp: 'v=0-answer' } });
  assert.equal((await sigP2).data.type, 'answer');
  step('WebRTC signaling relayed both directions');

  const peerSet = next(sa, 'call:peer-settings');
  sb.emit('call:settings', { callId, settings: { ...settingsB, subtitleLanguage: 'en' } });
  assert.equal((await peerSet).settings.subtitleLanguage, 'en');
  step('in-call language change propagates to peer');

  // Translation pipeline start: with keys → starting/listening; without → unavailable (never faked).
  const statusP = next(sb, 'translation:status');
  sa.emit('stt:start', { callId });
  const st = await statusP;
  assert.equal(st.userId, idA);
  assert.ok(['starting', 'listening', 'unavailable'].includes(st.state), st.state);
  if (st.state === 'unavailable') console.log(`    (translation not configured: "${st.message}")`);
  sa.emit('stt:audio', callId, Buffer.alloc(3200)); // 100 ms of silence must be accepted without error
  step(`translation pipeline status delivered to peer (${st.state})`);

  // Reconnect grace: A's socket drops, B is told; A rejoins within grace.
  const reconnecting = next(sb, 'call:peer-reconnecting');
  sa.disconnect();
  await reconnecting;
  const sa2 = await connect(A);
  const reconnected = next(sb, 'call:peer-reconnected');
  const rejoin = await emitAck(sa2, 'call:rejoin', { callId });
  assert.equal(rejoin.ok, true);
  assert.equal(rejoin.role, 'caller');
  await reconnected;
  step('network drop → peer notified → rejoin within grace period');

  // ── Sign Bridge ──
  const features = await http('GET', '/api/features', undefined, A);
  assert.equal(features.status, 200);
  assert.equal((await http('GET', '/api/features')).status, 401);
  const signOn = features.data.signBridge.enabled === true;
  const peerSign = next(sb, 'call:peer-settings');
  sa2.emit('call:settings', { callId, settings: { ...settingsA, signMode: true, signLanguage: 'ase' } });
  const signSeen = (await peerSign).settings;
  const typed = { type: 'sign.final', id: `e2e-typed-${stamp}`, lang: 'hy', text: 'Բարև', confidence: 1, source: 'typed' };
  if (!signOn) {
    assert.equal(signSeen.signMode, false, 'sign mode is not granted while the feature is off');
    const leak = next(sb, 'bridge', 700).then(() => true, () => false);
    sa2.emit('bridge', typed);
    assert.equal(await leak, false, 'bridge events are ignored while the feature is off');
    step('Sign Bridge off for this user: sign mode refused, bridge events ignored');
  } else {
    assert.equal(signSeen.signMode, true);
    assert.equal(signSeen.signLanguage, 'ase');

    // Typed fallback: hy → B's subtitle language (en).
    let t0 = Date.now();
    let finalP = nextWhere(sb, 'bridge', (e) => e.type === 'sign.final', 10_000);
    let captionP = nextWhere(sb, 'caption', (c) => c.speakerId === idA && c.final, 10_000);
    sa2.emit('bridge', typed);
    const tf = await finalP;
    const typedMs = Date.now() - t0;
    assert.equal(tf.speakerId, idA);
    assert.equal(tf.id, `${idA}:sign:${typed.id}`);
    assert.equal(tf.source, 'typed');
    assert.ok(tf.text, 'final text present');
    assert.ok(typeof tf.timestamp === 'number' && tf.confidence === 1);
    const tc = await captionP;
    assert.equal(tc.original, 'Բարև');
    step(`typed message → peer gets sign.final + caption (${typedMs} ms, lang ${tf.lang})`);

    // Recognized phrase: partial shows at once, final follows.
    const rid = `e2e-signed-${stamp}`;
    const partialP = nextWhere(sb, 'bridge', (e) => e.type === 'sign.partial' && e.id === `${idA}:sign:${rid}` && e.text);
    sa2.emit('bridge', { type: 'sign.partial', id: rid, lang: 'ase', text: 'HELLO', confidence: 0.8, source: 'recognized' });
    const part = await partialP;
    assert.equal(part.pending, true);
    t0 = Date.now();
    finalP = nextWhere(sb, 'bridge', (e) => e.type === 'sign.final' && e.id === `${idA}:sign:${rid}`, 10_000);
    captionP = nextWhere(sb, 'caption', (c) => c.id === `${idA}:sign:${rid}` && c.final, 10_000);
    sa2.emit('bridge', { type: 'sign.final', id: rid, lang: 'ase', text: 'HELLO fs-ANNA', confidence: 0.8, source: 'recognized' });
    const rf = await finalP;
    const signedMs = Date.now() - t0;
    await captionP;
    assert.equal(rf.source, 'recognized');
    assert.ok(rf.text);
    if (signedMs > 2000) console.log(`    (slow: ${signedMs} ms; check SIGN_BRIDGE_LLM_BUDGET_MS and translation latency)`);
    step(`recognized glosses → sign.partial (pending) → sign.final "${rf.text}" (${signedMs} ms)`);

    const bad = next(sb, 'bridge', 600).then(() => true, () => false);
    sa2.emit('bridge', { type: 'sign.final', id: 'bad id!', lang: 'ase', text: 'X', confidence: 2, source: 'recognized' });
    assert.equal(await bad, false, 'invalid events are dropped');
    step('invalid bridge events are dropped');

    const peerOff = next(sb, 'call:peer-settings');
    sa2.emit('call:settings', { callId, settings: settingsA });
    assert.equal((await peerOff).settings.signMode, false);
    const after = next(sb, 'bridge', 600).then(() => true, () => false);
    sa2.emit('bridge', { ...typed, id: `e2e-after-${stamp}` });
    assert.equal(await after, false, 'no bridge events once sign mode is off');
    step('sign mode off → bridge events no longer accepted');
  }

  await new Promise((r) => setTimeout(r, 1100));
  const endedB = next(sb, 'call:ended');
  sa2.emit('call:end', { callId });
  assert.equal((await endedB).reason, 'hangup');
  step('hang up');

  await new Promise((r) => setTimeout(r, 300));
  const hist = await http('GET', '/api/calls', undefined, B);
  const rec = hist.data.calls.find((c: any) => c.id === callId);
  assert.equal(rec.status, 'COMPLETED');
  assert.equal(rec.direction, 'incoming');
  assert.ok(rec.durationSec >= 1);
  assert.equal(hist.data.calls.find((c: any) => c.id === inv1.callId).status, 'DECLINED');
  step('call history records COMPLETED (with duration) and DECLINED calls');

  const offlineP = next(sa2, 'presence');
  sb.disconnect();
  assert.deepEqual(await offlineP, { userId: idB, online: false });
  step('realtime presence (offline)');

  const offline = await emitAck(sa2, 'call:invite', { calleeId: idB, settings: settingsA });
  assert.match(offline.error, /offline/);
  step('calling an offline user is rejected');

  sa2.disconnect();
  console.log(`\nAll ${passed} checks passed.`);
  process.exit(0);
}

main().catch((e) => {
  console.error('\n✖ E2E failed:', e);
  process.exit(1);
});
