/**
 * Recognition Web Worker: MediaPipe hand (and, if the recognizer needs it, pose) landmarks +
 * the sign recognizer, off the main thread. Receives downscaled ImageBitmaps, returns only
 * predictions and light statistics. Frames never leave the device.
 */
import { FilesetResolver, HandLandmarker, PoseLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { pickRecognizer, type HandObservation, type LandmarkFrame, type SignRecognizer } from '@shared/signbridge/recognizers';
import './customRecognizers';
import type { WorkerIn, WorkerOut } from './workerProtocol';

const scope = self as unknown as {
  postMessage(message: WorkerOut): void;
  onmessage: ((e: MessageEvent<WorkerIn>) => void) | null;
  close(): void;
};
const post = (m: WorkerOut) => scope.postMessage(m);

let hands: HandLandmarker | null = null;
let pose: PoseLandmarker | null = null;
let recognizer: SignRecognizer | null = null;
let lastTs = 0;
let lightCanvas: OffscreenCanvas | null = null;

/** MediaPipe serves index.html for missing files on SPA hosts, so check the content type too. */
async function assetExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !(res.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

async function init(msg: Extract<WorkerIn, { type: 'init' }>) {
  const info = pickRecognizer(msg.signLanguage, msg.recognizer);
  if (!info) return post({ type: 'unsupported' });
  try {
    recognizer = info.create(msg.signLanguage, msg.recognizerOptions);
    await recognizer.load();
  } catch (err) {
    return post({ type: 'error', code: 'init-failed', message: `Recognizer failed to load: ${(err as Error).message}` });
  }

  const base = msg.assetBase.replace(/\/$/, '');
  const handModel = `${base}/models/hand_landmarker.task`;
  const poseModel = `${base}/models/pose_landmarker_lite.task`;
  const needPose = recognizer.requires.pose;
  if (!(await assetExists(handModel)) || !(await assetExists(`${base}/wasm/vision_wasm_module_internal.wasm`)) || (needPose && !(await assetExists(poseModel)))) {
    return post({ type: 'error', code: 'assets-missing', message: `MediaPipe files not found under ${base}` });
  }

  try {
    // `true`: load the ES-module build of the WASM loader (required inside a module worker).
    const fileset = await FilesetResolver.forVisionTasks(`${base}/wasm`, true);
    let delegate: 'GPU' | 'CPU' = 'GPU';
    try {
      hands = await createHands(fileset, handModel, 'GPU');
    } catch {
      delegate = 'CPU'; // no WebGL2 in workers on this browser/GPU
      hands = await createHands(fileset, handModel, 'CPU');
    }
    if (needPose) {
      pose = await PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: poseModel, delegate }, runningMode: 'VIDEO', numPoses: 1 });
    }
    post({ type: 'ready', delegate, recognizer: { id: info.id, displayName: info.displayName, description: info.description, simulated: info.simulated } });
  } catch (err) {
    post({ type: 'error', code: 'init-failed', message: (err as Error).message ?? String(err) });
  }
}

function createHands(fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, modelAssetPath: string, delegate: 'GPU' | 'CPU') {
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}

function toHands(r: HandLandmarkerResult): HandObservation[] {
  return r.landmarks.map((lm, i) => {
    const cat = r.handedness[i]?.[0];
    const name = cat?.categoryName;
    return {
      handedness: name === 'Left' || name === 'Right' ? name : 'Unknown',
      score: cat?.score ?? 0,
      landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      world: r.worldLandmarks[i]?.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    };
  });
}

/** Mean luminance 0..1 of a 16×12 thumbnail. */
function brightness(bitmap: ImageBitmap): number | null {
  try {
    lightCanvas ??= new OffscreenCanvas(16, 12);
    const ctx = lightCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, 16, 12);
    const d = ctx.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    return sum / (d.length / 4) / 255;
  } catch {
    return null;
  }
}

async function onFrame(msg: Extract<WorkerIn, { type: 'frame' }>) {
  const { bitmap } = msg;
  try {
    // Always answer, so the engine's one-frame-in-flight backpressure never stalls.
    if (!hands || !recognizer) return post({ type: 'result', t: msg.t, hands: 0, predictions: [], processingMs: 0, brightness: null });
    const start = performance.now();
    // VIDEO mode requires strictly increasing timestamps.
    const ts = Math.max(lastTs + 1, Math.round(msg.t));
    lastTs = ts;
    const hr = hands.detectForVideo(bitmap, ts);
    const pr = pose && msg.pose ? pose.detectForVideo(bitmap, ts) : null;
    const frame: LandmarkFrame = {
      t: msg.t,
      hands: toHands(hr),
      pose: pr?.landmarks[0]?.map((p) => ({ x: p.x, y: p.y, z: p.z })) ?? null,
      aspect: bitmap.width / bitmap.height,
    };
    const light = msg.measureLight ? brightness(bitmap) : null;
    const predictions = await recognizer.push(frame);
    post({ type: 'result', t: msg.t, hands: frame.hands.length, predictions, processingMs: performance.now() - start, brightness: light });
  } catch (err) {
    post({ type: 'error', code: 'frame-failed', message: (err as Error).message ?? String(err) });
  } finally {
    bitmap.close();
  }
}

scope.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') void init(msg);
  else if (msg.type === 'frame') void onFrame(msg);
  else if (msg.type === 'reset') recognizer?.reset();
  else if (msg.type === 'close') {
    recognizer?.dispose();
    hands?.close();
    pose?.close();
    scope.close();
  }
};
