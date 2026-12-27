import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(import.meta.dirname, 'client'),
  resolve: { alias: { '#shared': path.resolve(import.meta.dirname, 'shared/index.ts') } },
  plugins: [react(), tailwindcss(), {
    name: 'local-host-only',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.headers.host !== '127.0.0.1:5173') {
          res.statusCode = 403;
          res.end('Unexpected local host');
          return;
        }
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'no-referrer');
        next();
      });
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
    fs: { allow: ['client', 'shared', 'node_modules'].map(dir => path.resolve(import.meta.dirname, dir)), deny: ['**/.git/**', '**/.env*', '**/data/**', '**/*.pem'] },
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
