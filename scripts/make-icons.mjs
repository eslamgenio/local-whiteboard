// Renders public/favicon.svg to the PNG app icons the install prompt needs.
// Run with: npm run icons   (uses Microsoft Edge through Playwright)

import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const svg = await readFile('public/favicon.svg', 'utf8');
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();

for (const size of [192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
  await page.screenshot({ path: `public/icon-${size}.png`, omitBackground: true });
  console.log(`wrote public/icon-${size}.png`);
}

await browser.close();
