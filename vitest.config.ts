import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '#shared': path.resolve(import.meta.dirname, 'shared/index.ts') } },
  test: {
    include: ['{server/src,client/src,shared}/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 15_000,
  },
});
