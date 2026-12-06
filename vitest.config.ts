import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Own cache folder, so tests never share node_modules/.vite with a running `npm run dev`.
  cacheDir: 'node_modules/.vitest',
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
