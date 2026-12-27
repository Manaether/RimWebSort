// Run after a production build. Use a fresh browser profile and a throwaway library.
import { chromium, firefox } from 'playwright-core';
import express from 'express';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DataStore } from '../../dist/server/src/config.js';
import { createApiRouter } from '../../dist/server/src/routes/api.js';
import { securityBoundary, jsonBody, safeError } from '../../dist/server/src/security/http.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-browser-'));
const app = express();
const server = app.listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  const store = new DataStore(path.join(root, 'data'));
  function dir(name) {
    const folder = path.join(root, name);
    fs.mkdirSync(folder);
    return folder;
  }
  const settings = {
    ...store.getSettings(), localModsPath: dir('Mods'), workshopPath: dir('Workshop'),
    mpCompatRepos: [{ id: 'fixture-mp', repo: 'Example/Compat', branch: 'main', enabled: false }],
    localModRepos: [],
    rimWorldPath: dir('Game'), configPath: path.join(dir('Config'), 'ModsConfig.xml'),
    savesPath: dir('Saves'), rimSortDataPath: dir('RimSort'), playerLogPath: path.join(root, 'Player.log'),
    useRimSortDbs: false, autoUpdateApp: false,
  };
  fs.writeFileSync(settings.configPath, '<ModsConfigData><version>1.7</version><activeMods/></ModsConfigData>');
  fs.writeFileSync(path.join(settings.localModsPath, 'fixture.dll'), 'fixture');
  store.saveSettings(settings);

  const security = securityBoundary(server.address().port, false, () => {});
  const url = new URL(security.launchUrl());
  url.searchParams.set('test', 'private-query');
  let leakedReferrer = false;
  app.use((req, _res, next) => {
    if (req.headers.referer && req.headers.referer !== url.origin + '/') leakedReferrer = true;
    next();
  });
  app.use(security.boundary, jsonBody);
  // Never send a browser fixture to the Steam account on the test machine.
  const requests = [];
  app.get('/api/workshop/subscribed', (_req, res) => res.json({ ok: true, ids: ['111'] }));
  app.post('/api/actions/steam-ugc', (req, res) => {
    requests.push(req.body);
    res.json({ ok: true, action: 'subscribe', results: req.body.workshopIds.map(workshopId =>
      ({ workshopId, ok: true, failed: false, timedOut: false })) });
  });
  app.use('/api', createApiRouter(store));
  app.use(express.static('dist/client'), safeError);
  browser = process.argv.includes('--firefox')
    ? await firefox.launch({ headless: true })
    : await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-background-networking'] });
  async function context() {
    const profile = await browser.newContext();
    profile.setDefaultTimeout(10000);
    await profile.route('**/*', route =>
      new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    return profile;
  }
  const profile = await context();
  const tab = await profile.newPage();
  const settingsButton = '[aria-label="Settings & paths"]';
  const [result] = await Promise.all([
    tab.waitForResponse(response =>
      response.url() === url.origin + '/api/diagnostics' && response.request().method() === 'POST'),
    tab.goto(url.href),
  ]);
  if (!result.ok()) throw Error(`Browser diagnostics POST returned ${result.status()}.`);
  await tab.waitForSelector(settingsButton);
  if (new URL(tab.url()).hash) throw Error('Launch fragment remained in the address bar.');
  await tab.reload();
  await tab.click(settingsButton);
  await tab.locator('summary').filter({ hasText: 'Security' }).first().click();
  await tab.getByText('Full scan', { exact: true }).click();
  await tab.getByText(/1 DLLs?/).first().waitFor();
  console.log('Launch, fragment removal, refresh and scan passed.');
  const second = await profile.newPage();
  await second.goto(url.origin);
  await second.waitForSelector(settingsButton);
  console.log('Second tab passed.');

  await second.getByRole('button', { name: 'Lists & saves' }).click();
  await second.getByText('Mod lists', { exact: true }).click();
  await second.getByRole('button', { name: 'Import XML' }).click();
  await second.getByPlaceholder('Name for imported list').fill('Shared list');
  await second.getByPlaceholder('<ModsConfigData>...</ModsConfigData>').fill(
    '<ModsConfigData><activeMods><li>already.subscribed</li><li>new.item</li><li>local.only</li></activeMods>' +
    '<!-- RimWebSort:workshop 111 already.subscribed --><!-- RimWebSort:workshop 222 new.item -->' +
    '<!-- RimWebSort:workshop local local.only --></ModsConfigData>');
  await second.getByRole('button', { name: 'Import', exact: true }).click();
  await second.getByRole('button', { name: 'Subscribe missing Workshop mods' }).click();
  await second.getByText('1 already subscribed.', { exact: false }).waitFor();
  await second.getByText('Skipped (1)', { exact: true }).waitFor();
  if (requests.length) throw Error('Preview subscribed without confirmation.');
  await second.getByRole('button', { name: 'Subscribe all (1)' }).click();
  await second.getByText('Steam confirmed 1 subscription.', { exact: false }).waitFor();
  if (requests.length !== 1 || requests[0].action !== 'subscribe' || requests[0].workshopIds.join() !== '222')
    throw Error('Unexpected Workshop subscription selection.');
  await second.keyboard.press('Escape');
  console.log('Imported list review and mocked Workshop subscription passed.');

  // Exercise the real settings, catalog and review routes without contacting GitHub.
  const originalFetch = globalThis.fetch;
  const commit = 'a'.repeat(40);
  const github = new Map([
    ['https://api.github.com/repos/Example/Mods/commits/main', JSON.stringify({ sha: commit })],
    [`https://api.github.com/repos/Example/Mods/git/trees/${commit}?recursive=1`,
      JSON.stringify({ tree: [{ path: 'About/About.xml', type: 'blob', mode: '100644', sha: 'b'.repeat(40) }] })],
    [`https://raw.githubusercontent.com/Example/Mods/${commit}/About/About.xml`,
      '<ModMetaData><name>Test local mod</name><packageId>sample.local</packageId></ModMetaData>'],
  ]);
  globalThis.fetch = async input => {
    const body = github.get(String(input));
    if (!body) throw new Error('Unexpected request in the local mod fixture.');
    return new Response(body);
  };
  try {
    await second.getByRole('tab', { name: 'Local Mods' }).click();
    await second.getByText('Add a GitHub repository').click();
    await second.getByLabel('GitHub repository', { exact: true }).fill('Example/Mods');
    await second.getByRole('button', { name: 'Add', exact: true }).click();
    await second.getByText('Test local mod', { exact: true }).waitFor();
    await second.getByRole('button', { name: 'Install', exact: true }).click();
    await second.getByText('Review GitHub mods').waitFor();
    const installed = path.join(settings.localModsPath, 'Mods', 'About', 'About.xml');
    if (fs.existsSync(installed)) throw Error('Preview wrote mod files.');
    await second.getByRole('button', { name: 'Install reviewed files' }).click();
    await second.getByLabel('Toggle Test local mod').waitFor();
    if (!fs.existsSync(installed)) throw Error('The local mod was not installed.');
    await second.getByRole('tab', { name: 'Multiplayer' }).click();
    await second.getByRole('button', { name: 'Sources (0/1)' }).click();
    await second.getByText('Example/Compat@main').waitFor();
    await second.getByRole('tab', { name: 'Local Mods' }).click();
    await second.getByRole('button', { name: 'Sources (1/1)' }).click();
    await second.getByLabel('Remove Example/Mods').click();
    await second.getByText('Add a GitHub repository').waitFor();
    if (store.getSettings().localModRepos.length || store.getSettings().mpCompatRepos[0].repo !== 'Example/Compat'
        || !fs.existsSync(installed)) throw Error('Removing the source changed unrelated data.');
    console.log('Local source, review, install and MPCompat separation passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
  const isolated = await (await context()).newPage();
  await isolated.goto(url.origin);
  await isolated.getByText(/Open RimWebSort from the launcher/).waitFor();
  if (leakedReferrer) throw Error('A browser request disclosed more than the local root URL.');
  console.log('Separate unauthenticated context stayed locked.');
} catch (error) {
  console.error(error.name, String(error.message).split('Call log')[0].replace(/[a-f0-9]{64}/g, '[redacted]').slice(0, 320));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
}
