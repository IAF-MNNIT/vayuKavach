import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Findings, mobile numbers and personal details are worded and checked by the same plain JavaScript files as in the
// Android app (plain.js, display.js, store/authCore.js), so both always say the same.
const app = fileURLToPath(new URL('../mobile-app/src', import.meta.url));

// While developing, /api/admin goes to a server on this computer. The browser's own Host header is kept, because the
// server refuses requests that do not come from the portal's own address.
const proxy = { '/api/admin': { target: process.env.ADMIN_API || 'http://127.0.0.1:4001', changeOrigin: false } };

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@app': app } },
  // every file is served from the portal itself and nothing is inlined, so a strict Content-Security-Policy is possible
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, fs: { allow: ['.', app] }, proxy },
  preview: { host: '127.0.0.1', port: 5174, strictPort: true, proxy },
});
