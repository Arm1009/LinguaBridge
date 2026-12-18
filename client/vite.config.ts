import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const API = 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@shared': path.resolve(__dirname, '../shared') },
  },
  server: {
    port: 5173,
    host: true,
    // Allow HTTPS dev tunnels (cloudflared quick tunnels) so others can join a test call.
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': API,
      '/uploads': API,
      '/socket.io': { target: API, ws: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  // Sign Bridge's recognition worker is an ES module worker (MediaPipe loads its WASM via import()).
  worker: { format: 'es' },
});
