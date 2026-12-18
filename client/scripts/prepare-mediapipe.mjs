#!/usr/bin/env node
/**
 * Prepares the files Sign Bridge needs in the browser, served from client/public/mediapipe/:
 *   wasm/   MediaPipe Tasks Vision WASM (copied from node_modules/@mediapipe/tasks-vision)
 *   models/ hand_landmarker.task and pose_landmarker_lite.task (downloaded from Google's public model storage)
 *
 * Self-hosting keeps the app working under the strict CSP (no third-party script or fetch origins)
 * and means no camera-related request ever leaves your own domain.
 *
 *   node scripts/prepare-mediapipe.mjs           only if SIGN_BRIDGE_ENABLED is true (env or ../.env)
 *   node scripts/prepare-mediapipe.mjs --force   always (npm run signbridge:assets)
 *
 * Never fails the build: problems are printed as warnings and the feature reports missing files at runtime.
 */
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../public/mediapipe');
const force = process.argv.includes('--force');

const MODELS = [
  ['hand_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
  ['pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
];
const WASM = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];

async function enabledInEnv() {
  if (/^(1|true|yes|on)$/i.test(process.env.SIGN_BRIDGE_ENABLED ?? '')) return true;
  try {
    const env = await readFile(path.resolve(here, '../../.env'), 'utf8');
    const m = /^\s*SIGN_BRIDGE_ENABLED\s*=\s*["']?([^"'\r\n#]*)/m.exec(env);
    return !!m && /^(1|true|yes|on)$/i.test(m[1].trim());
  } catch {
    return false;
  }
}

const size = (p) => stat(p).then((s) => s.size, () => -1);

async function main() {
  if (!force && !(await enabledInEnv())) return;
  await mkdir(path.join(out, 'wasm'), { recursive: true });
  await mkdir(path.join(out, 'models'), { recursive: true });

  // The package's exports map exposes these files directly.
  const require = createRequire(import.meta.url);
  for (const f of WASM) {
    const src = require.resolve(`@mediapipe/tasks-vision/${f}`);
    const dst = path.join(out, 'wasm', f);
    if ((await size(dst)) !== (await size(src))) {
      await copyFile(src, dst);
      console.log(`[sign-bridge] copied ${f}`);
    }
  }

  for (const [name, url] of MODELS) {
    const dst = path.join(out, 'models', name);
    if ((await size(dst)) > 0) continue;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(dst, buf);
      console.log(`[sign-bridge] downloaded ${name} (${(buf.length / 1e6).toFixed(1)} MB)`);
    } catch (err) {
      console.warn(`[sign-bridge] WARNING: could not download ${name} from ${url}: ${err.message}\n  Sign recognition will report missing model files until it is placed in ${path.relative(process.cwd(), dst)}.`);
    }
  }
}

main().catch((err) => console.warn(`[sign-bridge] WARNING: asset preparation failed: ${err.message}`));
