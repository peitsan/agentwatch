/**
 * v0.2 β — see RFC 001 §7.1
 *
 * PWA configuration: vite-plugin-pwa is now enabled. We use
 * `strategies: 'injectManifest'` and supply our own hand-written
 * `public/sw.js` (no workbox) so we keep zero runtime dependencies
 * and full control over `push` / `notificationclick` / `notificationaction`
 * handlers. The plugin injects a precache manifest into `sw.js` at
 * build time.
 *
 * PWA is meant to deploy as a static asset bundle on any CDN; `base: '/'`
 * keeps the path scheme portable.
 *
 * Vitest config lives in `vitest.config.ts` to avoid pinning this file
 * to the older vite types that ship with vitest.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      injectManifest: {
        // 最大缓存大小
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      manifest: {
        name: 'AgentWatch',
        short_name: 'AgentWatch',
        description: 'Remote control companion for coding agents.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#0b0d10',
        background_color: '#0b0d10',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      devOptions: {
        enabled: false,  // dev 不注册 sw，避免 HMR 卡
        type: 'module',
      },
    }),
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
