import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Pure web helpers (apps/web/src/**/*.test.ts) import through the web app's "@/" path alias.
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL('./apps/web/src/', import.meta.url)) }],
  },
  test: {
    include: ['tests/**/*.test.ts', 'apps/web/src/**/*.test.ts'],
    exclude: ['dist/**', 'node_modules/**'],
  },
});
