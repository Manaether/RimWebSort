import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(import.meta.dirname, 'client'),
  resolve: { alias: { '#shared': path.resolve(import.meta.dirname, 'shared/index.ts') } },
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4174',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/client'),
    emptyOutDir: true,
    // Keep the React runtime cacheable across releases that only change app code.
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom/client'] } },
    },
  },
});
