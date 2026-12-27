import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { compareHashes } from '#shared';
import { localPath, safeName, safeXml, imageFile, inside } from '../../security/filesystem.js';
import { acceptScan, scanDlls } from '../../security/fingerprints.js';
import { removeModFolder } from '../../services/modFolders.js';
import { history } from '../../security/history.js';
import { checkPortable } from '../../services/portable.js';
import { download, Reviews, sourceTrust } from '../../security/downloads.js';
import { installMpCompatFixes, isRuntimeModFile } from '../../services/mpCompatRepo.js';

let dataDir: string, localModsPath: string;
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-guard-'));
  localModsPath = path.join(dataDir, 'mods');
  fs.mkdirSync(localModsPath);
});
afterEach(() => { fs.rmSync(dataDir, { recursive:true, force:true }); });

it('rejects misleading paths, reserved names, junctions and invalid preview bytes', () => {
  for (const name of ['..','.', 'CON.txt', 'x:stream','a/b','foo.', 'foo ', 'COM1']) expect(safeName(name)).toBe(false);
  expect(inside(localModsPath, localModsPath + '-other')).toBe(false);
  const link = path.join(dataDir, 'link');
  fs.symlinkSync(localModsPath, link, 'junction');
  expect(() => localPath(path.join(link, 'new'))).toThrow();
  const file = path.join(dataDir, 'fake.png');
  fs.writeFileSync(file, '<svg/>');
  expect(() => imageFile(dataDir, file)).toThrow();
  expect(() => safeXml('<!DOCTYPE root><root/>')).toThrow();
  expect(() => checkPortable({notes:'<apiKey>private-value</apiKey>'})).toThrow();
  for (const file of ['About/a.cmd','About/a.dll','Assemblies/con.dll','1.7/abc.ps1'])
    expect(isRuntimeModFile(file)).toBe(false);
});

it('tracks changes without silently replacing a baseline or exporting names', async () => {
  const dll = path.join(localModsPath, 'library.dll');
  fs.writeFileSync(dll, 'first');
  const roots = {localModsPath, workshopPath:''};
  const first = await scanDlls(dataDir, roots, true);
  expect(first.baseline).toBe(false);
  acceptScan(dataDir, first, first.digest);
  expect((await scanDlls(dataDir, roots, false)).changes).toEqual([]);
  fs.writeFileSync(dll, 'second');
  const second = await scanDlls(dataDir, roots, false);
  expect(second.changes[0].status).toBe('changed');
  expect(() => acceptScan(dataDir, second, first.digest)).toThrow();
  fs.unlinkSync(dll);
  expect((await scanDlls(dataDir, roots, true)).changes[0].status).toBe('removed');
  expect(compareHashes(['a','a'], ['a','b'])).toEqual({missing:['b'], extra:['a']});
});

it('retains the original folder during a removal', () => {
  fs.mkdirSync(path.join(localModsPath, 'MPCompat_Fix'));
  fs.writeFileSync(path.join(localModsPath,'MPCompat_Fix','original'), 'kept');
  expect(removeModFolder({localModsPath} as never,'local','MPCompat_Fix',dataDir).ok).toBe(true);
  const root = path.join(dataDir,'removed-mods');
  expect(fs.readFileSync(path.join(root, fs.readdirSync(root)[0], 'MPCompat_Fix','original'),'utf8')).toBe('kept');
});

it('blocks repository access before downloading and bounds response streams', async () => {
  const audit = history(dataDir);
  expect(sourceTrust(dataDir, 'Other/Repo', 'main')).toBe('unverified');
  audit.save({ ...audit.load(), sources:{ 'other/repo':'blocked' } });
  const fetchFn = vi.fn();
  const result = await installMpCompatFixes({review: () => 'preview', dataDir, localModsPath, folders:['MPCompat_Fix'], repoInput:'Other/Repo', fetchFn});
  expect(result.ok).toBe(false);
  expect(fetchFn).not.toHaveBeenCalled();
  await expect(download('https://example.invalid', async () => new Response('123'), 2)).rejects.toThrow();
});

it('binds one-time approval to exact commit, bytes and destination before swapping', async () => {
  const reviews = new Reviews();
  let bytes = 'original';
  const commit = 'a'.repeat(40);
  const fetchFn: typeof fetch = async input => {
    const url = String(input);
    if (url.includes('/commits/')) return Response.json({sha:commit});
    expect(url).toContain(commit);
    if (url.includes('/git/trees/')) return Response.json({sha:'b'.repeat(40), tree:
      ['MPCompat_Fix/About/About.xml','MPCompat_Fix/Assemblies/Fix.dll'].map(path => ({path,mode:'100644',type:'blob'}))});
    return new Response(url.endsWith('.dll') ? bytes : '<ModMetaData><packageId>sample.fix</packageId></ModMetaData>');
  };
  let id = '';
  const opts = {dataDir, localModsPath, folders:['MPCompat_Fix'], fetchFn};
  const preview = await installMpCompatFixes({...opts,review:row => { id = reviews.issue([row]); return 'preview'; }});
  expect(preview.ok).toBe(true);
  expect(id).toBeTruthy();
  expect(fs.readdirSync(localModsPath)).toEqual([]);
  bytes = 'different';
  const changed = await installMpCompatFixes({...opts,review:reviews.consume(id)});
  expect(changed.ok).toBe(false);
  expect(() => reviews.consume(id)).toThrow();
  expect(fs.readdirSync(localModsPath)).toEqual([]);
  await installMpCompatFixes({...opts,review:row => { id = reviews.issue([row]); return 'preview'; }});
  expect((await installMpCompatFixes({...opts,review:reviews.consume(id)})).ok).toBe(true);
  expect(fs.readFileSync(path.join(localModsPath,'MPCompat_Fix','Assemblies','Fix.dll'),'utf8')).toBe(bytes);
});

it('expires old activity and preserves blocked repositories during log rotation', () => {
  const audit = history(dataDir);
  audit.save({ retention: 7, events: [{at:new Date(0).toISOString(), event:'expired'}], sources:{'sample/repo':'blocked'} });
  audit.log('Request refused');
  audit.log('Request refused');
  const data = audit.load();
  expect(data.events).toHaveLength(1);
  expect(data.sources['sample/repo']).toBe('blocked');
  expect(fs.readFileSync(path.join(dataDir, 'security.json'),'utf8')).not.toContain('expired');
});

it('rejects expired reviews', () => {
  const reviews = new Reviews();
  vi.useFakeTimers();
  try {
    const id = reviews.issue([]);
    vi.advanceTimersByTime(300001);
    expect(() => reviews.consume(id)).toThrow('Review');
  } finally { vi.useRealTimers(); }
});
