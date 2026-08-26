/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Vitest config kept in its own file to avoid `defineConfig` from
 * `vitest/config` pulling the older Vite types into `vite.config.ts`.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    passWithNoTests: true,
  },
});
