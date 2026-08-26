/**
 * v0.2 β — vitest config for the adapter SDK. No tests yet (pure type
 * surface); `passWithNoTests` keeps `pnpm -r test` green.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
  },
});