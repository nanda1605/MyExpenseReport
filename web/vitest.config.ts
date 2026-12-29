import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], globals: true,
    // These need a real browser: vitest.layout.config.ts.
    exclude: [...configDefaults.exclude, '**/*.layout.test.tsx'],
  },
});
