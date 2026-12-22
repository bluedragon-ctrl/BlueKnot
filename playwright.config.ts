import { defineConfig } from '@playwright/test';

const url = 'http://localhost:4173/BlueKnot/';

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  timeout: 90_000,
  // Uses the installed Chrome, both locally and on GitHub.
  use: {
    baseURL: url,
    channel: 'chrome',
    viewport: { width: 1000, height: 700 },
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'webgpu',
      use: {
        launchOptions: {
          // A software graphics adapter, so results do not depend on the machine's GPU.
          // The last two make Chrome show WebGPU on machines without a GPU (Windows only).
          args: [
            '--enable-unsafe-webgpu',
            '--use-webgpu-adapter=swiftshader',
            '--ignore-gpu-blocklist',
            '--use-angle=swiftshader',
          ],
        },
      },
      metadata: { query: '', backend: 'WebGPU' },
    },
    {
      name: 'webgl',
      metadata: { query: '?renderer=webgl', backend: 'WebGL 2' },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url,
    reuseExistingServer: false,
  },
});
