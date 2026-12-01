import { expect, test } from '@playwright/test';

// The installed app must open with no server running. This runs against the
// production build (served on port 4173, see playwright.config.ts).
const PROD = 'http://localhost:4173';

test('production build works offline after the first visit', async ({ page, context }) => {
  await page.goto(PROD);
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  // Wait until the service worker is installed and controls the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve));
    }
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await context.setOffline(false);
});
