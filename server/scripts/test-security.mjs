// Run after a production build. Use a fresh browser profile and a throwaway library.
import { chromium, firefox } from 'playwright-core';
import express from 'express';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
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
  fs.writeFileSync(path.join(settings.rimWorldPath, 'Version.txt'), '1.7.5041 rev1065');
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
  let releaseLauncher;
  const launcherGate = new Promise(resolve => { releaseLauncher = resolve; });
  const launcherRequests = [];
  app.post('/api/actions/launch-dedicated-server', async (req, res) => {
    launcherRequests.push(req.body);
    if (launcherRequests.length === 1) {
      await launcherGate;
      res.status(404).json({ error: 'Test dedicated server launcher is missing' });
      return;
    }
    res.json({ ok: true });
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
  const diagnosticsFooter = tab.getByRole('contentinfo', { name: 'Load order diagnostics' });
  const issueFilter = tab.locator('select:has(option[value="inactive_dependency"])');
  for (const severity of ['errors', 'warnings']) {
    const counter = diagnosticsFooter.getByRole('button', { name: new RegExp(`^\\d+ ${severity}$`) });
    await counter.click();
    await issueFilter.waitFor();
    if (await issueFilter.inputValue() !== severity) throw Error(`Wrong diagnostics filter for ${severity}.`);
    await tab.keyboard.press('Escape');
    await issueFilter.waitFor({ state: 'hidden' });
  }
  console.log('Diagnostics footer filters passed.');
  // Hold real clicks open until the UI acknowledges them. No fixed sleeps or
  // dependence on how quickly the small fixture scans on this machine.
  async function checkActivity(page, path, button, label, failure) {
    // Let the initial report finish before intercepting its manual refresh.
    await button.waitFor();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const endpoint = url.origin + '/api/' + path;
    await page.route(endpoint, async route => {
      await gate;
      if (failure) await route.fulfill({ status: 500, json: { error: failure } });
      else await route.continue();
    }, { times: 1 });
    const popup = page.getByRole('status').filter({ hasText: label });
    try {
      await button.click();
      await popup.locator('svg').waitFor();
      if (path === 'refresh' && !failure && await page.getByText('Test scan failed').isVisible())
        throw Error('Retry still shows the previous scan error.');
      if (!await button.isDisabled()) throw Error('Action allowed a duplicate click: ' + label);
    } finally {
      release();
    }
    await popup.waitFor({ state: 'hidden' });
    if (failure) await page.getByRole('alert').filter({ hasText: failure }).waitFor();
  }
  const rescan = tab.getByRole('button', { name: 'Rescan mods and databases' });
  await checkActivity(tab, 'refresh', rescan, 'Rescanning mods and databases', 'Test scan failed');
  await checkActivity(tab, 'refresh', rescan, 'Rescanning mods and databases');
  await tab.getByText(/Rescanned \d+ mods from disk/).waitFor();
  console.log('Rescan progress, error recovery and retry passed.');
  await tab.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await tab.getByText('Dependency graph', { exact: true }).click();
  await checkActivity(tab, 'dependency-graph',
    tab.getByRole('button', { name: 'Refresh dependency graph' }), 'Rebuilding dependency graph');
  await tab.keyboard.press('Escape');
  await tab.click(settingsButton);
  await tab.locator('summary').filter({ hasText: 'Security' }).first().click();
  await checkActivity(tab, 'security/scan', tab.getByText('Full scan', { exact: true }), 'Scanning installed DLLs');
  await tab.getByText(/1 DLLs?/).first().waitFor();
  console.log('Launch, fragment removal, refresh and scan passed.');
  const second = await profile.newPage();
  await second.goto(url.origin);
  await second.waitForSelector(settingsButton);
  console.log('Second tab passed.');

  const importXml = second.getByRole('button', { name: 'Import XML', exact: true });
  const importName = second.getByPlaceholder('Name for imported list');
  const xmlPlaceholder = '<ModsConfigData>...</ModsConfigData>';
  const importText = second.getByPlaceholder(xmlPlaceholder);
  const droppedXml = '<ModsConfigData><activeMods><li>drop.fixture</li></activeMods></ModsConfigData>';
  async function dropXml(...names) {
    const handled = await second.evaluate(({ xml, names }) => {
      const dataTransfer = new DataTransfer();
      for (const name of names) dataTransfer.items.add(new File([xml], name, { type: 'text/xml' }));
      return ['dragover', 'drop'].every(type => !document.body.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })));
    }, { xml: droppedXml, names });
    if (!handled) throw Error('Window XML drop did not prevent the default browser action.');
  }
  async function checkXmlDraft(xml, name) {
    await importText.waitFor();
    await second.waitForFunction(({ placeholder, text }) =>
      [...document.querySelectorAll('textarea')].some(element =>
        element.placeholder === placeholder && element.value === text),
    { placeholder: xmlPlaceholder, text: xml });
    if (await importName.inputValue() !== name) throw Error('Unexpected XML import list name.');
    if (store.getModLists().length) throw Error('Loading an XML draft wrote a mod list before Import.');
  }
  await dropXml('Workspace.xml');
  await checkXmlDraft(droppedXml, 'Workspace');
  await second.keyboard.press('Escape');
  await importXml.waitFor({ state: 'hidden' });
  await second.getByRole('button', { name: 'Lists & saves' }).click();
  await second.getByText('Mod lists', { exact: true }).click();
  await importXml.waitFor();
  if (await importText.isVisible()) throw Error('XML import panel was already open before the drop.');
  await dropXml('Dropped list.XML');
  await checkXmlDraft(droppedXml, 'Dropped list');
  await dropXml('A.xml', 'B.xml');
  await second.getByText('Choose one XML mod list at a time.').waitFor();
  await checkXmlDraft(droppedXml, 'Dropped list');

  await importName.fill('Pasted list');
  await importText.fill(droppedXml.replace('drop.fixture', 'paste.fixture'));
  await importXml.click();
  await importXml.click();
  await checkXmlDraft(droppedXml.replace('drop.fixture', 'paste.fixture'), 'Pasted list');
  await importName.fill('');
  const picker = second.getByRole('button', { name: 'Import file', exact: true });
  const xmlInput = second.locator('input[type="file"]');
  if (await xmlInput.count() !== 1 || await xmlInput.getAttribute('accept') !== '.xml')
    throw Error('XML import did not expose a single XML file input.');
  const pickedXml =
    '<ModsConfigData><activeMods><li>already.subscribed</li><li>new.item</li><li>local.only</li></activeMods>' +
    '<!-- RimWebSort:workshop 111 already.subscribed --><!-- RimWebSort:workshop 222 new.item -->' +
    '<!-- RimWebSort:workshop local local.only --></ModsConfigData>';
  const [fileChooser] = await Promise.all([second.waitForEvent('filechooser'), picker.click()]);
  await fileChooser.setFiles({ name: 'Picked list.xml', mimeType: 'text/xml', buffer: Buffer.from(pickedXml) });
  await checkXmlDraft(pickedXml, 'Picked list');
  await xmlInput.setInputFiles({ name: 'About.xml', mimeType: 'text/xml', buffer: Buffer.from('<ModMetaData/>') });
  await second.getByText('Choose a valid ModsConfig.xml or RimSort XML mod list.').waitFor();
  await checkXmlDraft(pickedXml, 'Picked list');

  await importName.fill('Shared list');
  await xmlInput.setInputFiles({ name: 'Replacement.xml', mimeType: 'text/xml', buffer: Buffer.from(pickedXml + '\n') });
  await checkXmlDraft(pickedXml + '\n', 'Shared list');
  await checkActivity(second, 'modlists/import-xml',
    second.getByRole('button', { name: 'Import', exact: true }), 'Importing mod list');
  const savedLists = store.getModLists();
  if (savedLists.length !== 1 || savedLists[0].name !== 'Shared list')
    throw Error('Explicit Import did not save exactly the reviewed XML list.');
  console.log('XML file picker, window drop and explicit import passed.');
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
  const spare = path.join(settings.localModsPath, 'Spare', 'About', 'About.xml');
  fs.mkdirSync(path.dirname(spare), { recursive: true });
  fs.writeFileSync(spare, '<ModMetaData><name>Spare mod</name><packageId>sample.spare</packageId></ModMetaData>');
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
    const table = second.getByRole('table', { name: 'Local mods' });
    const selectAll = table.getByRole('checkbox', { name: 'Select all visible mods' });
    const search = second.getByLabel('Search GitHub mods');
    await table.getByText('Spare mod', { exact: true }).waitFor();
    await table.getByLabel('Select Spare mod').check();
    await second.getByRole('button', { name: 'Delete local files (1)' }).waitFor();
    if (!await second.getByRole('button', { name: 'Force resync (0)' }).isDisabled())
      throw Error('A local-only mod could be resynced from GitHub.');
    await search.fill('sample.local');
    await selectAll.check();
    await second.getByRole('button', { name: 'Delete local files (1)' }).waitFor();
    const original = fs.readFileSync(installed, 'utf8');
    fs.appendFileSync(installed, '\r\n');
    await second.getByRole('button', { name: 'Force resync (1)' }).click();
    await second.getByText('Review force resync').waitFor();
    if (fs.readFileSync(installed, 'utf8') === original) throw Error('Resync wrote before approval.');
    await second.getByRole('button', { name: 'Resync reviewed files' }).click();
    await second.getByText('Resynced · 1 of 1').waitFor();
    if (fs.readFileSync(installed, 'utf8') !== original || !fs.existsSync(spare))
      throw Error('Force resync did not restore exactly the selected files.');
    await search.fill('');
    await table.getByText('Spare mod', { exact: true }).waitFor();
    console.log('Filtered local selection and reviewed force resync passed.');
    await second.getByRole('tab', { name: 'Multiplayer' }).click();
    const launchServer = second.getByRole('button', { name: 'Launch server', exact: true });
    try {
      await launchServer.click();
      const opening = second.getByRole('button', { name: 'Opening launcher…' });
      await opening.waitFor();
      if (!await opening.isDisabled()) throw Error('Server launcher allowed a duplicate click.');
    } finally {
      releaseLauncher();
    }
    await second.getByRole('alert').filter({ hasText: 'Test dedicated server launcher is missing' }).waitFor();
    await launchServer.click();
    await second.getByRole('status').filter({ hasText: 'Dedicated server launcher opened' }).waitFor();
    if (JSON.stringify(launcherRequests) !== '[{},{}]')
      throw Error('Server launcher requests included unexpected data or were duplicated.');
    console.log('Dedicated server launcher progress, error and retry passed with a mock.');
    await second.getByRole('button', { name: 'Sources (0/1)' }).click();
    await second.getByText('Example/Compat@main').waitFor();
    await second.getByRole('tab', { name: 'Local Mods' }).click();
    await second.getByRole('button', { name: 'Sources (1/1)' }).click();
    await second.getByLabel('Remove Example/Mods').click();
    await second.getByRole('button', { name: 'Sources (0/0)' }).click();
    await second.getByText('Add a GitHub repository').waitFor();
    if (store.getSettings().localModRepos.length || store.getSettings().mpCompatRepos[0].repo !== 'Example/Compat'
        || !fs.existsSync(installed)) throw Error('Removing the source changed unrelated data.');
    console.log('Local source, review, install and MPCompat separation passed.');
    await selectAll.check();
    const remove = second.getByRole('button', { name: 'Delete local files (2)' });
    await remove.click();
    await second.getByText('Delete local files?', { exact: true }).waitFor();
    await second.getByRole('button', { name: 'Cancel', exact: true }).click();
    if (!fs.existsSync(installed) || !fs.existsSync(spare)) throw Error('Cancellation removed a local copy.');
    await remove.click();
    const removed = second.waitForResponse(r => r.url() === url.origin + '/api/multiplayer/compat-fixes/remove');
    await second.getByRole('button', { name: 'Move to backup (2)' }).click();
    const { backupRoot } = await (await removed).json();
    await second.getByText('Moved to backup · 2 of 2').waitFor();
    await table.waitFor({ state: 'hidden' });
    if (fs.existsSync(installed) || fs.existsSync(spare) ||
        fs.readFileSync(path.join(backupRoot, 'Mods', 'About', 'About.xml'), 'utf8') !== original ||
        !fs.existsSync(path.join(backupRoot, 'Spare', 'About', 'About.xml')))
      throw Error('Reviewed local folders were not preserved in the recovery directory.');
    console.log('Bulk removal, cancellation and recovery checks passed.');
    // Both tables use the same selection logic, with independent GitHub sources.
    const fixes = ['Animals', 'Research', 'Wildlife'];
    // One multiplayer fix is identified by the catalog alone, without a naming convention.
    const fixFolder = name => name === 'Animals' ? 'AnimalBridge' : 'MPCompat_' + name;
    github.set(`https://raw.githubusercontent.com/Example/Compat/${commit}/AnimalBridge/compat.json`, '{}');
    const target = path.join(settings.workshopPath, '123456789');
    const definition = path.join(target, 'Defs', 'Wildlife.xml');
    fs.mkdirSync(path.join(target, 'About'), { recursive: true });
    fs.mkdirSync(path.dirname(definition), { recursive: true });
    fs.writeFileSync(path.join(target, 'About', 'About.xml'),
      '<ModMetaData><name>Test wildlife</name><packageId>sample.target</packageId><modVersion>2.0</modVersion></ModMetaData>');
    fs.writeFileSync(definition, '<Defs/>');
    const hash = createHash('sha256').update('<Defs/>').digest('hex');
    const evidence = { patchVersion: '1.0', rimworld: '1.7.5041 rev1065', offline: 'passed', live: 'pending',
      patchFiles: [{ path: 'Patches/Test.xml', sha256: hash }],
      targets: [{ packageId: 'sample.target', version: '2.0', files: [{ path: 'Defs/Wildlife.xml', sha256: hash }] }] };
    github.set(`https://raw.githubusercontent.com/Example/Compat/${commit}/MPCompat_Wildlife/compat.json`,
      JSON.stringify({ testedAgainst: evidence }));
    github.set('https://api.github.com/repos/Example/Compat/commits/main', JSON.stringify({ sha: commit }));
    github.set(`https://api.github.com/repos/Example/Compat/git/trees/${commit}?recursive=1`,
      JSON.stringify({ tree: fixes.flatMap(name => [
        { path: fixFolder(name), type: 'tree', sha: commit },
        { path: fixFolder(name) + '/About/About.xml', type: 'blob', mode: '100644', sha: commit },
        ...(name !== 'Research' ? [{ path: fixFolder(name) + '/compat.json', type: 'blob', mode: '100644', sha: commit }] : []),
      ]) }));
    for (const name of fixes) {
      github.set(`https://raw.githubusercontent.com/Example/Compat/${commit}/${fixFolder(name)}/About/About.xml`,
        `<ModMetaData><name>${name} bridge</name><packageId>sample.${name.toLowerCase()}</packageId><modVersion>1.0</modVersion></ModMetaData>`);
    }
    await second.getByRole('tab', { name: 'Multiplayer' }).click();
    await second.getByRole('button', { name: 'Sources (0/1)' }).click();
    await second.getByRole('switch', { name: 'Enable Example/Compat' }).click();
    const compat = second.getByRole('table', { name: 'Compatibility fixes' });
    await compat.getByLabel('Select Animals bridge').check();
    await compat.getByLabel('Select Research bridge').check();
    if (!await compat.getByLabel('Select all visible mods').evaluate(el => el.indeterminate))
      throw Error('Partial selection was not shown.');
    await second.getByRole('button', { name: 'Install (2)' }).click();
    await second.getByRole('button', { name: 'Install reviewed files' }).click();
    await compat.getByLabel('Toggle Research bridge').waitFor();
    await compat.getByText('Verified', { exact: true }).waitFor();
    await compat.getByRole('button', { name: /Wildlife bridge/ }).click();
    await compat.getByText('Live multiplayer · Pending').waitFor();
    await second.getByRole('button', { name: 'Needs review (2)' }).click();
    if (await compat.getByText('Wildlife bridge').count()) throw Error('Verified fix included for review.');
    // The following force resync refreshes the library with the same version but changed target bytes.
    fs.writeFileSync(definition, '<Defs> </Defs>');
    await second.getByRole('button', { name: 'Installed (2)', exact: true }).click();
    await compat.getByLabel('Select all visible mods').check();
    await second.getByRole('button', { name: 'Enable (2)', exact: true }).click();
    await second.getByRole('button', { name: 'Disable (2)', exact: true }).click();
    await second.getByRole('button', { name: 'Force resync (2)' }).click();
    await second.getByRole('button', { name: 'Resync reviewed files' }).click();
    await second.getByText('Resynced · 2 of 2').waitFor();
    await second.getByRole('button', { name: 'Needs review (3)' }).click();
    await compat.getByText('Untested update', { exact: true }).waitFor();
    const downloaded = second.waitForEvent('download');
    await second.getByRole('button', { name: 'Revalidation report' }).click();
    const report = JSON.parse(fs.readFileSync(await (await downloaded).path(), 'utf8'));
    if (!report.fixes.some(row => row.packageId === 'sample.wildlife' && row.status === 'untested_update')
        || JSON.stringify(report).includes(root)) throw Error('Incorrect compatibility review report.');
    console.log('Build verification, rescan, review filter and JSON report passed.');
    if (fs.existsSync(path.join(settings.localModsPath, 'MPCompat_Wildlife')))
      throw Error('An unselected compatibility fix was installed.');
    console.log('Multiplayer table multi-install and force resync passed.');
    await second.getByRole('tab', { name: 'Local Mods' }).click();
    await second.getByText('No matching local mods.', { exact: true }).waitFor();
    if (await table.isVisible()) throw Error('Installed compatibility fixes leaked into Local Mods.');
    await second.getByRole('tab', { name: 'Multiplayer' }).click();
    await compat.getByLabel('Toggle Animals bridge').waitFor();
    await compat.getByLabel('Toggle Research bridge').waitFor();
    console.log('Installed multiplayer fixes stay in the Multiplayer workspace.');
    const configBefore = fs.readFileSync(settings.configPath);
    const core = path.join(settings.rimWorldPath, 'Data/Core/About/About.xml');
    fs.mkdirSync(path.dirname(core), { recursive: true });
    fs.writeFileSync(core, '<ModMetaData><name>Core</name><packageId>ludeon.rimworld</packageId></ModMetaData>');
    const listMods = [
      { source: 'official', name: 'Core', packageId: 'ludeon.rimworld' },
      { source: 'local', name: 'Test local mod', packageId: 'sample.local', repo: 'Example/Mods',
        branch: 'main', folderName: 'Mods', commit },
    ];
    github.set('https://raw.githubusercontent.com/Example/Mods/' + commit + '/rimwebsort.json',
      JSON.stringify({ format: 'rimwebsort-sync-v1', name: 'Campaign', gameVersion: '1.7', mods: listMods }));
    const button = name => second.getByRole('button', { name, exact: true });
    await button('Lists & saves').click();
    await second.getByText('Mod lists', { exact: true }).click();
    await button('Synced lists').click();
    await button('New subscription').click();
    await second.getByLabel('GitHub repository', { exact: true }).fill('Example/Mods');
    await button('Save subscription').click();
    await button('Review changes').click();
    await second.getByRole('progressbar', { name: /progress/ }).waitFor();
    await button('Pin this revision').click();
    await button('Revision pinned').waitFor();
    if (fs.existsSync(installed)) throw Error('List review installed a mod.');
    await button('Sync').click();
    await second.getByText('Draft updated', { exact: true }).waitFor();
    await button('Subscriptions').click();
    await second.getByLabel('List name', { exact: true }).fill('Round trip');
    const exportedList = second.waitForEvent('download');
    await button('Export JSON').click();
    const list = JSON.parse(fs.readFileSync(await (await exportedList).path(), 'utf8'));
    if (list.mods.map(m => m.packageId).join() !== 'ludeon.rimworld,sample.local' || list.mods[1].commit !== commit)
      throw Error('Draft did not preserve the reviewed order and revision.');
    await button('Forget').click();
    await button('Forget link').click();
    await button('Review changes').waitFor({ state: 'hidden' });
    if (!fs.existsSync(installed) || !fs.readFileSync(settings.configPath).equals(configBefore))
      throw Error('Sync or forget removed a mod or changed the game configuration.');
    console.log('Synced list review, pin, install, draft-only export and forget passed.');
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
