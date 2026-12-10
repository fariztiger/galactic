import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { extensions: ['.ts', '.tsx', '.mjs', '.js', '.json'] },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    globals: false,
    testTimeout: 20000,
  },
});
