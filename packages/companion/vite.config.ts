import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// Vite config for the Tauri shell. The frontend talks to the Rust backend
// through `window.__TAURI__` IPC; the relay + daemon connection is identical
// to packages/pwa so the same store code can be lifted.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5174,
    strictPort: true,
    host: '127.0.0.1',
    // Tauri expects a fixed dev URL
    hmr: { host: 'localhost', port: 5175 },
    watch: {
      // Don't watch the Rust side; `tauri dev` handles that.
      ignored: ['**/src-tauri/**'],
    },
  },
  resolve: {
    alias: {
      // Let the companion reuse PWA primitives without publishing a package.
      '@pwa': resolve(__dirname, '../pwa/src'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    outDir: 'dist',
  },
})
