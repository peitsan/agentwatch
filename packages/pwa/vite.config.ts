/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Notes for v0.1 alpha:
 *  - We intentionally do NOT register an auto-generated service worker yet.
 *    `vite-plugin-pwa` is wired as a placeholder so adding the `VitePWA()`
 *    plugin in v0.2 only requires uncommenting the import + call.
 *  - PWA is meant to deploy as a static asset bundle on any CDN; `base: '/'`
 *    keeps the path scheme portable.
 */
/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Notes for v0.1 alpha:
 *  - We intentionally do NOT register an auto-generated service worker yet.
 *    `vite-plugin-pwa` is wired as a placeholder so adding the `VitePWA()`
 *    plugin in v0.2 only requires uncommenting the import + call.
 *  - PWA is meant to deploy as a static asset bundle on any CDN; `base: '/'`
 *    keeps the path scheme portable.
 *  - Vitest config lives in `vitest.config.ts` to avoid pinning this file
 *    to the older vite types that ship with vitest.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// import { VitePWA } from 'vite-plugin-pwa'; // v0.2: register workbox-based SW

export default defineConfig({
  plugins: [
    react(),
    // VitePWA({ registerType: 'autoUpdate', manifest: false }), // v0.2
  ],
  base: '/',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: {
    port: 5173,
    strictPort: false,
    host: true,
  },
});
