import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

/** Short code of the commit being built, or `unknown` outside a git checkout. */
function currentCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig(({ command }) => ({
  // The local dev server shows edits that have no commit yet, so it is only marked "dev".
  define: { __BUILD__: JSON.stringify(command === 'build' ? currentCommit() : 'dev') },
  // GitHub Pages serves the app from this subfolder.
  base: '/BlueKnot/',
  // Three.js alone is larger than Vite's default warning limit.
  build: { chunkSizeWarningLimit: 1500 },
  // The tests check results, not speed, and slow machines need more than the usual 5 seconds.
  test: { include: ['src/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
}));
