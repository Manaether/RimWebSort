import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    root: path.resolve(__dirname),
    include: ['server/src/__tests__/**/*.test.ts'],
    environment: 'node',
  },
});
