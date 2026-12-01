import { defineConfig } from '@playwright/test';

// End-to-end tests run in Microsoft Edge (installed on every Windows PC),
// so no extra browser download is needed.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    // Its own port, so the tests can run while the app itself is open on 5173.
    baseURL: 'http://localhost:5174',
    channel: 'msedge',
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      // Development server: used by almost every test.
      command: 'npm run dev -- --port 5174 --strictPort',
      url: 'http://localhost:5174',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // Production build: used by the offline (installed app) test.
      command: 'npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port 4173 --strictPort --bypass-lock',
      url: 'http://localhost:4173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
