import path from 'node:path';
import express from 'express';
import { securityBoundary, localPort, jsonBody, safeError } from './security/http.js';
import { history } from './security/history.js';
import { createInterface } from 'node:readline';
import { launchBrowser } from './services/browser.js';
import { DataStore, PROJECT_ROOT } from './config.js';
import { createApiRouter } from './routes/api.js';

const HOST = '127.0.0.1';
const distClientDir = path.join(PROJECT_ROOT, 'dist', 'client');
const isProd = !process.argv.includes('--dev');
const PORT = localPort(isProd ? process.env.PORT || '4173' : '4174');

const app = express();
app.disable('x-powered-by');
app.disable('trust proxy');
const store = new DataStore();
const audit = history(store.dataDir);
const restart = process.env.RWS_RESTART;
delete process.env.RWS_RESTART;
const security = securityBoundary(PORT, !isProd, audit.log, restart);
app.use(security.boundary);
app.use('/api', (req, res, next) => {
  const action = req.path;
  if (['/actions/delete-mod', '/actions/steam-ugc', '/multiplayer/compat-fixes/install', '/multiplayer/compat-fixes/remove',
    '/settings', '/actions/freeze-mod', '/actions/frozen-switch', '/workshop/download', '/app-update/apply', '/mods-config/save', '/textures/job',
    '/actions/launch-game', '/actions/launch-dedicated-server'].includes(action)
    && req.method !== 'GET') {
    res.once('finish', () => audit.log(action.slice(1) + (res.statusCode < 400 ? ' completed' : ' refused')));
  }
  next();
});
app.use(jsonBody);
let server: ReturnType<typeof app.listen> | undefined;
app.use('/api', createApiRouter(store, {
  onRequestRestart: (launchFinisher) => {
    launchFinisher();
    server?.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  },
}));

app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown endpoint' }); });

if (isProd) {
  app.use(express.static(distClientDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distClientDir, 'index.html'));
  });
}

app.use(safeError);
server = app.listen(PORT, HOST, async () => {
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({ configLoader: 'runner' });
    await vite.listen();
  }
  const copyHint = process.platform === 'win32' ? ' Type copy and press Enter for a private link on your clipboard.' : '';
  console.log('RimWebSort listening on loopback. Press Enter to open a new tab.' + copyHint);
  function launch(copy = false) {
    const url = security.launchUrl();
    const pending = () => security.launchPending(url);
    if (!copy) {
      // Only a successful browser exchange confirms that the launch reached this server.
      setTimeout(() => {
        if (pending()) console.warn('Still waiting for the browser to connect.' + copyHint);
      }, 15000).unref();
    }
    void launchBrowser(url, copy).then(() => {
      if (copy && pending()) console.log('Private one-use link copied. Paste into your browser within two minutes.');
    }).catch(() => {
      if (pending()) console.warn(copy ? 'Could not copy the link. Press Enter to retry opening the browser.'
        : 'Could not open the default browser.' + copyHint);
    });
  }
  if (!restart) launch();
  if (process.stdin.isTTY) {
    const terminal = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
    terminal.on('line', line => {
      const command = line.trim().toLowerCase();
      if (!command) launch();
      else if (command === 'copy' && process.platform === 'win32') launch(true);
      else console.log('Press Enter to open a new tab.' + copyHint);
    });
  }
});
server.on('error', () => {
  console.error('Cannot bind the local RimWebSort port. Check for an existing instance.');
  process.exitCode = 1;
});
