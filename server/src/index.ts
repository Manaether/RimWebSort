import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { DataStore, PROJECT_ROOT } from './config.js';
import { createApiRouter } from './routes/api.js';

const HOST = '127.0.0.1';
const distClientDir = path.join(PROJECT_ROOT, 'dist', 'client');
const isProd = !process.argv.includes('--dev');
const PORT = Number(process.env.PORT || (isProd ? 4173 : 4174));

const app = express();
app.use(cors({ origin: /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/ }));
app.use(express.json({ limit: '10mb' }));

const store = new DataStore();
let server: ReturnType<typeof app.listen> | undefined;
app.use('/api', createApiRouter(store, {
  onRequestRestart: (launchFinisher) => {
    launchFinisher();
    server?.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  },
}));

if (isProd) {
  app.use(express.static(distClientDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distClientDir, 'index.html'));
  });
}

server = app.listen(PORT, HOST, () => {
  console.log(`RimWebSort server listening at http://${HOST}:${PORT} (${isProd ? 'production' : 'dev-api'})`);
});
