import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the app from this subfolder.
  base: '/BlueKnot/',
  // Three.js alone is larger than Vite's default warning limit.
  build: { chunkSizeWarningLimit: 1500 },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
