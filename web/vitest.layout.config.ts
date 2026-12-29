// Tests of sizes on screen, which jsdom cannot measure: run in Chrome, at the width of a small phone.
// It uses the Chrome that is installed, as GitHub's runners have, so no browser is downloaded.
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    include: ['src/**/*.layout.test.tsx'],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright({ launchOptions: { channel: 'chrome' } }),
      instances: [{ browser: 'chromium', viewport: { width: 320, height: 640 } }],
    },
  },
});
