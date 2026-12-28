import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InstallReview } from '#shared';
import { Reviews } from '../security/downloads.js';
import { installMpCompatFixes, MPCOMPAT_META_FILE } from '../services/mpCompatRepo.js';

const folders = ['MPCompat_One', 'MPCompat_Two'];
const original = 'a'.repeat(40);
const latest = 'b'.repeat(40);
let tempRoot: string | undefined;

afterEach(() => {
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
  tempRoot = undefined;
});

function about(packageId: string) {
  return `<ModMetaData><name>Test mod</name><packageId>${packageId}</packageId></ModMetaData>`;
}

function fixture(scope: 'local' | 'multiplayer') {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-resync-'));
  const dataDir = path.join(tempRoot, 'data');
  const localModsPath = path.join(tempRoot, 'mods');
  let head = original;
  const getHead = vi.fn(() => head);
  const fetchFn: typeof fetch = async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.includes('/commits/')) {
      const commit = getHead();
      return commit ? Response.json({ sha: commit }) : new Response('Offline', { status: 503 });
    }
    if (url.pathname.includes('/git/trees/')) {
      return Response.json({
        tree: folders.flatMap(folderName => [
          { path: folderName, type: 'tree', mode: '040000', sha: url.pathname.split('/').at(-1) },
          { path: `${folderName}/about/about.xml`, type: 'blob', mode: '100644' },
          { path: `${folderName}/Defs/Data.xml`, type: 'blob', mode: '100644' },
        ]),
      });
    }
    if (url.hostname === 'raw.githubusercontent.com') {
      const [, , , commit, folderName] = url.pathname.split('/');
      return new Response(url.pathname.endsWith('/about.xml')
        ? about(`test.${folderName}`)
        : `<Defs>${commit}</Defs>`);
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  return {
    opts: { dataDir, localModsPath, scope, folders, repoInput: 'Example/Repo', fetchFn },
    getHead,
    setHead: (commit: string) => { head = commit; },
  };
}

describe('forced GitHub mod resync', () => {
  it.each(['local', 'multiplayer'] as const)('refreshes %s once and applies the reviewed revision with backups', async scope => {
    const { opts, getHead, setHead } = fixture(scope);
    expect((await installMpCompatFixes({ ...opts, review: () => 'apply' })).ok).toBe(true);
    getHead.mockClear();
    setHead(latest);
    const manifest: InstallReview[] = [];
    expect((await installMpCompatFixes({
      ...opts,
      forceRefresh: true,
      review: row => { manifest.push(row); return 'preview'; },
    })).ok).toBe(true);
    expect(getHead).toHaveBeenCalledTimes(1);
    expect(manifest.map(row => [row.commit, row.replacing])).toEqual([[latest, true], [latest, true]]);
    expect(fs.readFileSync(path.join(opts.localModsPath, folders[0], 'Defs', 'Data.xml'), 'utf8'))
      .toContain(original);

    const reviews = new Reviews();
    const result = await installMpCompatFixes({ ...opts, review: reviews.consume(reviews.issue(manifest)) });
    expect(getHead).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.results.map(row => row.action)).toEqual(['updated', 'updated']);
    for (const row of result.results) {
      expect(fs.readFileSync(path.join(opts.localModsPath, row.folderName, 'Defs', 'Data.xml'), 'utf8')).toContain(latest);
      expect(fs.readFileSync(path.join(opts.dataDir, 'mpcompat-backups', row.backupName!, 'Defs', 'Data.xml'), 'utf8'))
        .toContain(original);
      const meta = fs.readFileSync(path.join(opts.localModsPath, row.folderName, MPCOMPAT_META_FILE), 'utf8');
      expect(JSON.parse(meta).commitSha).toBe(latest);
    }
  });

  it('fails every item in an unavailable repository without retrying its stale cache', async () => {
    const { opts, getHead, setHead } = fixture('local');
    expect((await installMpCompatFixes({ ...opts, review: () => 'apply' })).ok).toBe(true);
    getHead.mockClear();
    setHead('');
    const review = vi.fn(() => 'preview' as const);
    const result = await installMpCompatFixes({ ...opts, forceRefresh: true, review });
    expect(result.ok).toBe(false);
    expect(result.results).toHaveLength(2);
    expect(result.results.every(row => row.action === 'failed')).toBe(true);
    expect(getHead).toHaveBeenCalledTimes(1);
    expect(review).not.toHaveBeenCalled();
  });

  it('restores edited runtime files even when the branch revision is unchanged', async () => {
    const { opts } = fixture('local');
    const folderName = folders[0];
    const selected = { ...opts, folders: [folderName] };
    expect((await installMpCompatFixes({ ...selected, review: () => 'apply' })).ok).toBe(true);
    const runtimeFile = path.join(opts.localModsPath, folderName, 'Defs', 'Data.xml');
    fs.writeFileSync(runtimeFile, '<Defs>local edit</Defs>');
    const manifest: InstallReview[] = [];
    expect((await installMpCompatFixes({
      ...selected, forceRefresh: true,
      review: row => { manifest.push(row); return 'preview'; },
    })).ok).toBe(true);
    expect(manifest).toMatchObject([{ commit: original, replacing: true }]);
    const reviews = new Reviews();
    const result = await installMpCompatFixes({ ...selected, review: reviews.consume(reviews.issue(manifest)) });
    expect(result.results[0].action).toBe('updated');
    expect(fs.readFileSync(runtimeFile, 'utf8')).toContain(original);
    expect(fs.readFileSync(path.join(opts.dataDir, 'mpcompat-backups', result.results[0].backupName!, 'Defs', 'Data.xml'), 'utf8'))
      .toContain('local edit');
  });

  it('rejects duplicate destinations and a local mod with an unrelated package ID', async () => {
    const { opts, getHead } = fixture('local');
    const folderName = folders[0];
    const review = vi.fn(() => 'preview' as const);
    const collision = await installMpCompatFixes({
      ...opts, forceRefresh: true, review,
      items: [{ folderName, repo: 'Example/Repo' }, { folderName, repo: 'Another/Repo' }],
    });
    expect(collision.results.map(row => row.error)).toEqual([
      'Multiple selected sources install into the same local folder.',
      'Multiple selected sources install into the same local folder.',
    ]);
    expect(getHead).not.toHaveBeenCalled();

    const aboutDir = path.join(opts.localModsPath, folderName, 'About');
    fs.mkdirSync(aboutDir, { recursive: true });
    const metadata = path.join(aboutDir, 'About.xml');
    fs.writeFileSync(metadata, about('test.unrelated'));
    const unrelated = await installMpCompatFixes({ ...opts, folders: [folderName], forceRefresh: true, review });
    expect(unrelated.results[0].error).toBe('The local folder belongs to a different mod package.');
    expect(review).not.toHaveBeenCalled();
    expect(fs.readFileSync(metadata, 'utf8')).toBe(about('test.unrelated'));
  });
});
